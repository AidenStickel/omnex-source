//! 5.5: keeps every Omnex install on the same version. Each device publishes
//! its version in a synced setting `fleet.device.<id>`; any device can write
//! `fleet.updateRequest` ({version, from, fromName, at, targets}) and every
//! targeted desktop installs that version through its normal signed updater
//! (the frontend does the install; see src/lib/useFleet.ts). Phones show an
//! update prompt, because Android always asks before installing.

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

pub const DEVICE_PREFIX: &str = "fleet.device.";
pub const REQUEST: &str = "fleet.updateRequest";
/// Device-local: the `at` of the last request this computer acted on.
pub const HANDLED: &str = "device.fleetHandled";

pub fn platform() -> &'static str {
    match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "mac",
        "linux" => "linux",
        _ => "other",
    }
}

/// Writes this computer's entry when it changed (or once a day as a heartbeat).
pub fn publish(app: &AppHandle) -> AppResult<()> {
    let db = app.state::<Db>();
    let id = db.device_id();
    let key = format!("{DEVICE_PREFIX}{id}");
    let version = app.package_info().version.to_string();
    let name = crate::mobile::device_name();
    let old: Option<Value> = db.setting_get(&key)?.and_then(|v| serde_json::from_str(&v).ok());
    let fresh = old.as_ref().is_some_and(|o| {
        o["version"] == json!(version) && o["name"] == json!(name) && now_ms() - o["at"].as_i64().unwrap_or(0) < 24 * 3_600_000
    });
    if !fresh {
        db.setting_set(&key, &json!({ "name": name, "platform": platform(), "version": version, "at": now_ms() }).to_string())?;
    }
    Ok(())
}

/// Compares dotted versions numerically ("5.10.0" > "5.4.0"). Same rule as the app and phone.
#[cfg(test)]
pub fn newer(a: &str, b: &str) -> bool {
    let p = |s: &str| s.trim_start_matches('v').split(['.', '+', '-']).take(3).map(|x| x.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    p(a) > p(b)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetStatus {
    me: String,
    version: String,
    devices: Vec<Value>,
    request: Option<Value>,
    handled: i64,
}

/// 5.8.4: every device's published entry (id, {name, version, platform, at}).
pub fn devices(db: &Db) -> Vec<(String, Value)> {
    db.settings_with_prefix(DEVICE_PREFIX)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(k, v)| Some((k.strip_prefix(DEVICE_PREFIX)?.to_string(), serde_json::from_str(&v).ok()?)))
        .collect()
}

/// 5.9: forgets a device in Account health (an old PC, a reset phone, a test copy). Its entry is removed
/// on every device through sync. A device that is still in use adds itself back when it next starts.
#[tauri::command]
pub fn fleet_forget_device(app: AppHandle, id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    if id == db.device_id() {
        return Err(crate::error::AppError::Invalid("This is the device you're using now.".into()));
    }
    if id.is_empty() || id.len() > 100 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(crate::error::AppError::Invalid("Unknown device.".into()));
    }
    db.setting_delete(&format!("{DEVICE_PREFIX}{id}"))?;
    db.audit("fleet.forget_device", &id)?;
    Ok(())
}

#[tauri::command]
pub fn fleet_status(app: AppHandle) -> AppResult<FleetStatus> {
    let _ = publish(&app);
    let db = app.state::<Db>();
    let me = db.device_id();
    let all: std::collections::HashMap<String, String> = db.settings_all()?.into_iter().collect();
    let mut devices: Vec<Value> = all
        .iter()
        .filter_map(|(k, v)| {
            let id = k.strip_prefix(DEVICE_PREFIX)?;
            let mut d: Value = serde_json::from_str(v).ok()?;
            d["id"] = json!(id);
            d["me"] = json!(id == me);
            Some(d)
        })
        .collect();
    devices.sort_by_key(|d| (!d["me"].as_bool().unwrap_or(false), -d["at"].as_i64().unwrap_or(0)));
    Ok(FleetStatus {
        me,
        version: app.package_info().version.to_string(),
        devices,
        request: all.get(REQUEST).and_then(|v| serde_json::from_str(v).ok()),
        handled: db.setting_get(HANDLED)?.and_then(|v| v.parse().ok()).unwrap_or(0),
    })
}

/// Asks the given devices (or every other device when empty) to update to `version`.
#[tauri::command]
pub fn fleet_request_update(app: AppHandle, version: String, targets: Vec<String>) -> AppResult<Value> {
    if version.is_empty() || !version.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return Err(AppError::Invalid("Not a version number.".into()));
    }
    let db = app.state::<Db>();
    let me = db.device_id();
    let targets: Vec<String> = if targets.is_empty() {
        db.settings_all()?.iter().filter_map(|(k, _)| k.strip_prefix(DEVICE_PREFIX)).filter(|id| *id != me).map(String::from).collect()
    } else {
        targets
    };
    let req = json!({ "version": version, "from": me, "fromName": crate::mobile::device_name(), "at": now_ms(), "targets": targets });
    db.setting_set(REQUEST, &req.to_string())?;
    let _ = db.audit("fleet.request", &req.to_string());
    Ok(req)
}

/// Records that this computer acted on the request made at `at` (so it never repeats).
#[tauri::command]
pub fn fleet_mark_handled(db: tauri::State<'_, Db>, at: i64) -> AppResult<()> {
    db.setting_set(HANDLED, &at.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_numerically() {
        assert!(newer("5.10.0", "5.4.0"));
        assert!(newer("v5.5.0", "5.4.0"));
        assert!(!newer("5.4.0", "5.4.0"));
        assert!(!newer("5.2.0", "5.4.0"));
        assert!(newer("6.0", "5.9.9"));
    }

    #[test]
    fn fleet_settings_sync_but_handled_marker_stays_local() {
        assert!(!crate::sync::is_local_setting("fleet.device.abc"));
        assert!(!crate::sync::is_local_setting(REQUEST));
        assert!(crate::sync::is_local_setting(HANDLED));
    }
}
