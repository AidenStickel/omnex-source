//! The encrypted brain file (owner's answer 4): a password the owner chooses, Argon2id to make the key and
//! XChaCha20-Poly1305 to seal it. Both crates were already in Omnex (sync.rs uses the same pair for the
//! synced secrets), so no new crypto crate was added.
//!
//! The header (format, version, key settings, salt, nonce) is bound to the ciphertext as associated data,
//! so a changed header fails exactly like a changed body or a wrong password. Key settings below the
//! floor are refused, so a crafted file can't ask for a weak key; ones above the ceiling are refused, so a
//! crafted file can't ask for gigabytes of memory.

use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chacha20poly1305::aead::rand_core::RngCore;
use chacha20poly1305::aead::{Aead, AeadCore, KeyInit, OsRng, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const FORMAT: &str = "omnex-brain";
pub const VERSION: u32 = 1;
/// Argon2id memory (KiB), passes and lanes: the argon2 crate's defaults (OWASP's minimum), used as a floor.
pub const M_KIB: u32 = 19_456;
pub const T: u32 = 2;
pub const P: u32 = 1;
const M_MAX: u32 = 1_048_576;
const T_MAX: u32 = 10;
pub const MIN_PASSWORD: usize = 8;
/// A brain file is small; anything bigger isn't one.
pub const MAX_FILE: usize = 64 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Envelope {
    pub format: String,
    pub version: u32,
    pub kdf: String,
    pub m_kib: u32,
    pub t: u32,
    pub p: u32,
    pub salt: String,
    pub nonce: String,
    pub data: String,
}

fn bad(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

fn aad(e: &Envelope) -> String {
    format!("{}|{}|{}|{}|{}|{}|{}|{}", e.format, e.version, e.kdf, e.m_kib, e.t, e.p, e.salt, e.nonce)
}

fn key(password: &str, salt: &[u8], m: u32, t: u32, p: u32) -> AppResult<[u8; 32]> {
    let params = Params::new(m, t, p, Some(32)).map_err(|e| AppError::Invalid(e.to_string()))?;
    let mut k = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(password.as_bytes(), salt, &mut k).map_err(|e| AppError::Invalid(e.to_string()))?;
    Ok(k)
}

pub fn check_password(password: &str) -> AppResult<()> {
    if password.chars().count() < MIN_PASSWORD {
        return Err(bad("Use a password of at least 8 characters."));
    }
    Ok(())
}

/// Seals `plain` with the owner's password.
pub fn seal(plain: &[u8], password: &str) -> AppResult<Vec<u8>> {
    check_password(password)?;
    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
    let mut env = Envelope { format: FORMAT.into(), version: VERSION, kdf: "argon2id".into(), m_kib: M_KIB, t: T, p: P, salt: B64.encode(salt), nonce: B64.encode(nonce), data: String::new() };
    let k = key(password, &salt, M_KIB, T, P)?;
    let header = aad(&env);
    let ct = XChaCha20Poly1305::new((&k).into()).encrypt(&nonce, Payload { msg: plain, aad: header.as_bytes() }).map_err(|_| bad("Encryption failed."))?;
    env.data = B64.encode(ct);
    serde_json::to_vec_pretty(&env).map_err(|e| AppError::Invalid(e.to_string()))
}

/// Opens a brain file. A wrong password and a changed file give the same answer.
pub fn open(file: &[u8], password: &str) -> AppResult<Vec<u8>> {
    if file.len() > MAX_FILE {
        return Err(bad("This file is too big to be an Omnex brain file."));
    }
    let env: Envelope = serde_json::from_slice(file).map_err(|_| bad("This isn't an Omnex brain file."))?;
    if env.format != FORMAT || env.kdf != "argon2id" {
        return Err(bad("This isn't an Omnex brain file."));
    }
    if env.version > VERSION {
        return Err(bad("This brain file was made by a newer Omnex. Update Omnex, then import it."));
    }
    if env.m_kib < M_KIB || env.t < T || env.p < 1 || env.m_kib > M_MAX || env.t > T_MAX || env.p > 8 {
        return Err(bad("This brain file's key settings aren't allowed."));
    }
    let salt = B64.decode(&env.salt).map_err(|_| bad("This brain file is damaged."))?;
    let nonce = B64.decode(&env.nonce).map_err(|_| bad("This brain file is damaged."))?;
    let ct = B64.decode(&env.data).map_err(|_| bad("This brain file is damaged."))?;
    if nonce.len() != 24 || salt.len() < 16 {
        return Err(bad("This brain file is damaged."));
    }
    let k = key(password, &salt, env.m_kib, env.t, env.p)?;
    let header = aad(&env);
    XChaCha20Poly1305::new((&k).into())
        .decrypt(XNonce::from_slice(&nonce), Payload { msg: &ct, aad: header.as_bytes() })
        .map_err(|_| bad("The password is wrong, or the file was changed after it was saved."))
}
