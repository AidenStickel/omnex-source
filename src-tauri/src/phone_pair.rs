//! Phone pairing without the sync server (phone voice update).
//!
//! The live link (link.rs) normally checks the phone's Omnex sign-in with the owner's sync server.
//! When that server is down, the phone can pair directly instead:
//! - The PC shows a 6-digit code (Server → Phone and PCs) that works for `CODE_TTL_MS` and for at
//!   most `MAX_TRIES` wrong guesses; then it is gone and a new one must be shown.
//! - The phone sends the code to `POST /v1/pair` over the live link (private networks only, TLS).
//!   It gets a long random device token back. Only the token's SHA-256 is kept on the PC, in the
//!   device-only setting `PAIRS_SETTING` (device.* settings never sync).
//! - Every later request carries that token; the link accepts it like a signed-in phone.
//! - Remove a phone on the PC at any time: its token stops working at once.
//!
//! The pairing reply also carries the certificate fingerprint, so the phone pins it from then on,
//! and a short "check" (the fingerprint's first 4 bytes) that both screens show.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

pub const PAIRS_SETTING: &str = "device.phonePairs";
pub const CODE_TTL_MS: i64 = 5 * 60_000;
pub const MAX_TRIES: u32 = 5;
pub const MAX_PHONES: usize = 8;

#[derive(Debug, Clone, PartialEq)]
pub struct Code {
    pub code: String,
    pub expires: i64,
    pub tries: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Paired {
    pub id: String,
    pub name: String,
    /// sha256(token), hex.
    pub hash: String,
    pub created_at: i64,
    #[serde(default)]
    pub last_seen: i64,
}

#[derive(Debug, PartialEq)]
pub enum Redeem {
    Ok { token: String, phone: Paired },
    NoCode,
    Expired,
    Wrong { left: u32 },
    TooMany,
}

static CODE: Mutex<Option<Code>> = Mutex::new(None);

fn random_bytes() -> [u8; 32] {
    let a = uuid::Uuid::new_v4();
    let b = uuid::Uuid::new_v4();
    let mut out = [0u8; 32];
    out[..16].copy_from_slice(a.as_bytes());
    out[16..].copy_from_slice(b.as_bytes());
    out
}

pub fn hash(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

/// A new 6-digit code (leading zeros kept).
pub fn new_code(now: i64) -> Code {
    let r = random_bytes();
    let n = u32::from_le_bytes([r[0], r[1], r[2], r[3]]) % 1_000_000;
    Code { code: format!("{n:06}"), expires: now + CODE_TTL_MS, tries: 0 }
}

/// Only digits count; spaces and dashes the person typed are ignored.
pub fn normalize_code(s: &str) -> String {
    s.chars().filter(char::is_ascii_digit).collect()
}

/// Constant-time comparison of two short strings.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Checks a code against the current one. A right code is used up; wrong guesses are counted.
pub fn redeem(slot: &mut Option<Code>, typed: &str, name: &str, now: i64) -> Redeem {
    let Some(c) = slot.as_mut() else { return Redeem::NoCode };
    if now > c.expires {
        *slot = None;
        return Redeem::Expired;
    }
    if !same(&normalize_code(typed), &c.code) {
        c.tries += 1;
        if c.tries >= MAX_TRIES {
            *slot = None;
            return Redeem::TooMany;
        }
        return Redeem::Wrong { left: MAX_TRIES - c.tries };
    }
    *slot = None;
    let token: String = random_bytes().iter().map(|b| format!("{b:02x}")).collect();
    let name: String = name.trim().chars().filter(|c| !c.is_control()).take(60).collect();
    let phone = Paired {
        id: uuid::Uuid::new_v4().simple().to_string()[..12].to_string(),
        name: if name.is_empty() { "Phone".into() } else { name },
        hash: hash(&token),
        created_at: now,
        last_seen: now,
    };
    Redeem::Ok { token, phone }
}

pub fn load(db: &Db) -> Vec<Paired> {
    db.setting_get(PAIRS_SETTING).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn save(db: &Db, list: &[Paired]) -> AppResult<()> {
    db.setting_set(PAIRS_SETTING, &serde_json::to_string(list).unwrap_or_else(|_| "[]".into()))
}

/// Adds a paired phone; the oldest falls off past `MAX_PHONES`.
pub fn add(list: &mut Vec<Paired>, p: Paired) {
    list.push(p);
    while list.len() > MAX_PHONES {
        list.remove(0);
    }
}

/// The paired phone a token belongs to.
#[cfg(test)]
pub fn find<'a>(list: &'a [Paired], token: &str) -> Option<&'a Paired> {
    let h = hash(token);
    list.iter().find(|p| same(&p.hash, &h))
}

/// Whether a bearer token is a paired phone's (and notes when it was last seen, at most once a minute).
pub fn check_token(db: &Db, token: &str) -> bool {
    let mut list = load(db);
    let now = now_ms();
    let Some(i) = list.iter().position(|p| same(&p.hash, &hash(token))) else { return false };
    if now - list[i].last_seen > 60_000 {
        list[i].last_seen = now;
        let _ = save(db, &list);
    }
    true
}

/// The 4-byte check both screens show ("ab:cd:ef:12").
pub fn check_of(fingerprint: &str) -> String {
    fingerprint.split(':').take(4).collect::<Vec<_>>().join(":").to_uppercase()
}

/// `POST /v1/pair` (link.rs calls this before the sign-in check).
pub fn pair_request(app: &AppHandle, body: &Value, fingerprint: &str) -> Result<Value, (u16, String)> {
    let code = body["code"].as_str().unwrap_or("");
    let name = body["name"].as_str().unwrap_or("Phone");
    let out = {
        let mut slot = CODE.lock().unwrap_or_else(|e| e.into_inner());
        redeem(&mut slot, code, name, now_ms())
    };
    let db = app.state::<Db>();
    match out {
        Redeem::Ok { token, phone } => {
            let mut list = load(&db);
            add(&mut list, phone.clone());
            save(&db, &list).map_err(|e| (500, e.to_string()))?;
            let _ = db.audit("mobile.pair", &phone.name);
            Ok(json!({ "token": token, "id": phone.id, "pc": crate::mobile::device_name(), "device": db.device_id(), "fingerprint": fingerprint, "check": check_of(fingerprint) }))
        }
        Redeem::NoCode => Err((401, "No pairing code is showing on the PC. Open Server → Phone and PCs and press Pair a phone.".into())),
        Redeem::Expired => Err((401, "That code has expired. Show a new one on the PC.".into())),
        Redeem::Wrong { left } => {
            let _ = db.audit("mobile.pair.wrong", &left.to_string());
            Err((401, format!("That code isn't right. {left} tries left.")))
        }
        Redeem::TooMany => {
            let _ = db.audit("mobile.pair.locked", "");
            Err((429, "Too many wrong codes. Show a new code on the PC.".into()))
        }
    }
}

// ---------- commands for Server → Phone and PCs ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairInfo {
    pub code: Option<String>,
    pub expires: Option<i64>,
    pub check: Option<String>,
    pub phones: Vec<Value>,
}

fn info(db: &Db, fingerprint: Option<&str>) -> PairInfo {
    let now = now_ms();
    let c = CODE.lock().unwrap_or_else(|e| e.into_inner()).clone().filter(|c| c.expires > now);
    PairInfo {
        code: c.as_ref().map(|c| c.code.clone()),
        expires: c.map(|c| c.expires),
        check: fingerprint.map(check_of),
        phones: load(db).into_iter().map(|p| json!({ "id": p.id, "name": p.name, "createdAt": p.created_at, "lastSeen": p.last_seen })).collect(),
    }
}

/// The paired phones and the code showing now (if any).
#[tauri::command]
pub async fn phone_pair_status(app: AppHandle) -> AppResult<PairInfo> {
    let fp = crate::link::sync_state(&app).await.ok().and_then(|v| v["fingerprint"].as_str().map(String::from));
    Ok(info(&app.state::<Db>(), fp.as_deref()))
}

/// Shows a new pairing code (the live link must be on).
#[tauri::command]
pub async fn phone_pair_start(app: AppHandle) -> AppResult<PairInfo> {
    let st = crate::link::sync_state(&app).await?;
    if st["running"] != json!(true) {
        return Err(AppError::Invalid("Turn on the live link first (Phone host, then Live link).".into()));
    }
    *CODE.lock().unwrap_or_else(|e| e.into_inner()) = Some(new_code(now_ms()));
    let db = app.state::<Db>();
    let _ = db.audit("mobile.pair.code", "");
    Ok(info(&db, st["fingerprint"].as_str()))
}

/// Hides the code before it runs out.
#[tauri::command]
pub fn phone_pair_cancel(app: AppHandle) -> AppResult<PairInfo> {
    *CODE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    Ok(info(&app.state::<Db>(), None))
}

/// Removes a paired phone: its token stops working at once.
#[tauri::command]
pub fn phone_pair_remove(app: AppHandle, id: String) -> AppResult<PairInfo> {
    let db = app.state::<Db>();
    let mut list = load(&db);
    list.retain(|p| p.id != id);
    save(&db, &list)?;
    let _ = db.audit("mobile.pair.remove", &id);
    Ok(info(&db, None))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_six_digits_and_expire() {
        for _ in 0..50 {
            let c = new_code(1_000);
            assert_eq!(c.code.len(), 6);
            assert!(c.code.chars().all(|ch| ch.is_ascii_digit()));
            assert_eq!(c.expires, 1_000 + CODE_TTL_MS);
        }
        let mut slot = Some(Code { code: "123456".into(), expires: 10, tries: 0 });
        assert_eq!(redeem(&mut slot, "123456", "P", 11), Redeem::Expired);
        assert!(slot.is_none(), "an expired code is gone");
        assert_eq!(redeem(&mut slot, "123456", "P", 5), Redeem::NoCode);
    }

    #[test]
    fn a_right_code_gives_a_token_once() {
        let mut slot = Some(Code { code: "012345".into(), expires: 100, tries: 0 });
        let Redeem::Ok { token, phone } = redeem(&mut slot, " 012-345 ", "Pixel 9\u{7}", 50) else { panic!("should pair") };
        assert_eq!(token.len(), 64);
        assert_eq!(phone.name, "Pixel 9", "control characters are dropped");
        assert_eq!(phone.hash, hash(&token));
        assert_ne!(phone.hash, token, "only the hash is kept");
        assert_eq!(redeem(&mut slot, "012345", "x", 51), Redeem::NoCode, "a code works once");
    }

    #[test]
    fn wrong_codes_are_counted_and_lock_out() {
        let mut slot = Some(Code { code: "999999".into(), expires: 100, tries: 0 });
        for left in (1..MAX_TRIES).rev() {
            assert_eq!(redeem(&mut slot, "000000", "x", 1), Redeem::Wrong { left });
        }
        assert_eq!(redeem(&mut slot, "000000", "x", 1), Redeem::TooMany);
        assert_eq!(redeem(&mut slot, "999999", "x", 1), Redeem::NoCode, "even the right code fails after a lockout");
    }

    #[test]
    fn tokens_are_found_by_hash_and_removed_phones_stop_working() {
        let db = Db::open_in_memory().unwrap();
        assert!(PAIRS_SETTING.starts_with("device."), "paired phones belong to this PC and never sync");
        let mut slot = Some(Code { code: "111111".into(), expires: i64::MAX, tries: 0 });
        let Redeem::Ok { token, phone } = redeem(&mut slot, "111111", "Phone", 1) else { panic!() };
        let mut list = load(&db);
        add(&mut list, phone.clone());
        save(&db, &list).unwrap();
        assert!(check_token(&db, &token));
        assert!(!check_token(&db, "not-the-token"));
        assert_eq!(find(&load(&db), &token).map(|p| p.id.clone()), Some(phone.id.clone()));
        let mut list = load(&db);
        list.retain(|p| p.id != phone.id);
        save(&db, &list).unwrap();
        assert!(!check_token(&db, &token), "revoked at once");
    }

    #[test]
    fn at_most_eight_phones_are_kept() {
        let mut list = Vec::new();
        for i in 0..12 {
            add(&mut list, Paired { id: i.to_string(), name: "p".into(), hash: i.to_string(), created_at: i, last_seen: i });
        }
        assert_eq!(list.len(), MAX_PHONES);
        assert_eq!(list[0].id, "4", "the oldest go first");
    }

    #[test]
    fn the_check_is_the_first_four_fingerprint_bytes() {
        assert_eq!(check_of("ab:cd:ef:12:34:56"), "AB:CD:EF:12");
    }
}
