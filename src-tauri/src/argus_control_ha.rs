//! Argus Control: Home Assistant (owner's answer 5; untested: the owner has no hub yet). The owner enters the
//! hub's address and a long-lived access token on the Companion page. Both are kept together in the OS
//! credential store (`integration:homeassistant`), so the token is only ever sent to the address it was saved
//! with, and the window never gets it back. Only lights, switches, fans, input booleans, scenes and media
//! players can be listed or used, with a short list of their services. Locks, covers (garage doors), alarms
//! and scripts are left out on purpose.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::error::{AppError, AppResult};

const ENTRY: &str = "integration:homeassistant";

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

#[derive(Serialize, Deserialize, Clone)]
struct Saved {
    url: String,
    token: String,
}

/// "http://homeassistant.local:8123/" → "http://homeassistant.local:8123"; anything but a plain http(s) address fails.
pub fn clean_url(url: &str) -> Result<String, String> {
    let u = url.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(u).map_err(|_| "Enter the hub's address, like http://homeassistant.local:8123.")?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() || parsed.query().is_some() || !parsed.username().is_empty() {
        return Err("Enter the hub's address, like http://homeassistant.local:8123.".into());
    }
    if parsed.path() != "/" && !parsed.path().is_empty() {
        return Err("Enter only the hub's address, without a path.".into());
    }
    Ok(u.to_string())
}

/// The services Omnex may call, per domain.
pub fn service_ok(domain: &str, service: &str) -> bool {
    const ONOFF: &[&str] = &["turn_on", "turn_off", "toggle"];
    const MEDIA: &[&str] = &[
        "turn_on", "turn_off", "media_play", "media_pause", "media_play_pause", "media_stop", "media_next_track", "media_previous_track", "volume_set", "volume_up", "volume_down", "volume_mute",
    ];
    match domain {
        "light" | "switch" | "fan" | "input_boolean" => ONOFF.contains(&service),
        "scene" => service == "turn_on",
        "media_player" => MEDIA.contains(&service),
        _ => false,
    }
}

pub fn domain_ok(domain: &str) -> bool {
    matches!(domain, "light" | "switch" | "fan" | "input_boolean" | "scene" | "media_player")
}

/// `light.desk_lamp` style ids only.
pub fn entity_ok(id: &str) -> bool {
    let Some((d, n)) = id.split_once('.') else { return false };
    !d.is_empty() && !n.is_empty() && id.len() <= 120 && d.chars().all(|c| c.is_ascii_lowercase() || c == '_') && n.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

/// The request body: the entity plus only the allowed extras, in range.
pub fn service_body(entity: &str, data: Option<&Value>) -> Value {
    let mut m = Map::new();
    m.insert("entity_id".into(), json!(entity));
    if let Some(d) = data.and_then(Value::as_object) {
        if let Some(b) = d.get("brightness_pct").and_then(Value::as_f64) {
            m.insert("brightness_pct".into(), json!(b.clamp(0.0, 100.0).round() as i64));
        }
        if let Some(rgb) = d.get("rgb_color").and_then(Value::as_array).filter(|a| a.len() == 3) {
            let c: Vec<i64> = rgb.iter().map(|x| x.as_i64().unwrap_or(0).clamp(0, 255)).collect();
            m.insert("rgb_color".into(), json!(c));
        }
        if let Some(v) = d.get("volume_level").and_then(Value::as_f64) {
            m.insert("volume_level".into(), json!((v.clamp(0.0, 1.0) * 100.0).round() / 100.0));
        }
        if let Some(mute) = d.get("is_volume_muted").and_then(Value::as_bool) {
            m.insert("is_volume_muted".into(), json!(mute));
        }
    }
    Value::Object(m)
}

/// Home Assistant's states, trimmed to the allowed domains and the fields the window needs.
pub fn trim_states(v: &Value) -> Vec<Value> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|s| {
                    let id = s["entity_id"].as_str()?;
                    let domain = id.split('.').next()?;
                    if !domain_ok(domain) || !entity_ok(id) {
                        return None;
                    }
                    let name = s["attributes"]["friendly_name"].as_str().unwrap_or(id);
                    Some(json!({ "id": id, "domain": domain, "name": name, "state": s["state"].as_str().unwrap_or("") }))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn saved() -> AppResult<Option<Saved>> {
    match crate::security::misc_entry(ENTRY)?.get_password() {
        Ok(s) => Ok(serde_json::from_str(&s).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Vault(e.to_string())),
    }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_secs(8)).build().unwrap_or_default()
}

async fn call(s: &Saved, method: &str, path: &str, body: Option<Value>) -> AppResult<Value> {
    let url = format!("{}{path}", s.url);
    let c = client();
    let mut r = if method == "GET" { c.get(&url) } else { c.post(&url) };
    r = r.bearer_auth(&s.token);
    if let Some(b) = body {
        r = r.json(&b);
    }
    let res = r.send().await.map_err(|_| err("Home Assistant isn't answering at the saved address."))?;
    match res.status().as_u16() {
        200..=299 => Ok(res.json().await.unwrap_or(Value::Null)),
        401 | 403 => Err(err("Home Assistant refused the token. Make a new long-lived token in your profile there.")),
        404 => Err(err("Home Assistant doesn't know that device or service.")),
        _ => Err(err("Home Assistant said no.")),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HaStatus {
    pub url: String,
    pub saved: bool,
}

/// Saves (and checks) the hub's address and token; an empty token forgets both.
#[tauri::command]
pub async fn argus_ha_connect(url: String, token: String) -> AppResult<HaStatus> {
    let entry = crate::security::misc_entry(ENTRY)?;
    let token = token.trim().to_string();
    if token.is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(HaStatus { url: String::new(), saved: false }),
            Err(_) => Err(err("Could not forget the Home Assistant token.")),
        };
    }
    if token.len() > 4096 || token.chars().any(char::is_whitespace) {
        return Err(err("That token doesn't look right."));
    }
    let s = Saved { url: clean_url(&url).map_err(err)?, token };
    call(&s, "GET", "/api/", None).await?;
    entry.set_password(&serde_json::to_string(&s).unwrap_or_default()).map_err(|_| err("Could not save the Home Assistant token."))?;
    Ok(HaStatus { url: s.url, saved: true })
}

/// The saved address (never the token).
#[tauri::command]
pub fn argus_ha_status() -> AppResult<HaStatus> {
    Ok(match saved()? {
        Some(s) => HaStatus { url: s.url, saved: true },
        None => HaStatus { url: String::new(), saved: false },
    })
}

/// The devices Omnex may use.
#[tauri::command]
pub async fn argus_ha_states() -> AppResult<Vec<Value>> {
    let s = saved()?.ok_or_else(|| err("Connect Home Assistant first (Companion page → Control)."))?;
    Ok(trim_states(&call(&s, "GET", "/api/states", None).await?))
}

/// Calls one allowed service on one device.
#[tauri::command]
pub async fn argus_ha_service(domain: String, service: String, entity: String, data: Option<Value>) -> AppResult<()> {
    if !entity_ok(&entity) || !entity.starts_with(&format!("{domain}.")) || !service_ok(&domain, &service) {
        return Err(err("Omnex can't do that with this device."));
    }
    let s = saved()?.ok_or_else(|| err("Connect Home Assistant first (Companion page → Control)."))?;
    call(&s, "POST", &format!("/api/services/{domain}/{service}"), Some(service_body(&entity, data.as_ref()))).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hub_addresses_are_plain() {
        assert_eq!(clean_url("http://homeassistant.local:8123/").unwrap(), "http://homeassistant.local:8123");
        assert_eq!(clean_url(" https://192.168.1.20:8123 ").unwrap(), "https://192.168.1.20:8123");
        assert!(clean_url("ftp://x").is_err());
        assert!(clean_url("http://x/api/evil").is_err());
        assert!(clean_url("http://u:p@x:8123").is_err());
        assert!(clean_url("homeassistant").is_err());
    }

    #[test]
    fn only_safe_devices_and_services() {
        assert!(service_ok("light", "turn_on") && service_ok("media_player", "volume_set") && service_ok("scene", "turn_on"));
        assert!(!service_ok("lock", "unlock") && !service_ok("cover", "open_cover") && !service_ok("script", "turn_on") && !service_ok("scene", "turn_off"));
        assert!(entity_ok("light.desk_lamp") && !entity_ok("light.Desk") && !entity_ok("light") && !entity_ok("../x.y"));
    }

    #[test]
    fn service_bodies_keep_only_allowed_values_in_range() {
        let b = service_body("light.desk", Some(&json!({ "brightness_pct": 150, "rgb_color": [300, 0, -5], "evil": 1 })));
        assert_eq!(b, json!({ "entity_id": "light.desk", "brightness_pct": 100, "rgb_color": [255, 0, 0] }));
        assert_eq!(service_body("media_player.tv", Some(&json!({ "volume_level": 0.456 })))["volume_level"], 0.46);
    }

    #[test]
    fn states_are_trimmed_to_safe_domains() {
        let v = json!([
            { "entity_id": "light.desk_lamp", "state": "on", "attributes": { "friendly_name": "Desk lamp" } },
            { "entity_id": "lock.front_door", "state": "locked", "attributes": {} },
            { "entity_id": "media_player.living_room_tv", "state": "off", "attributes": { "friendly_name": "Living room TV" } }
        ]);
        let t = trim_states(&v);
        assert_eq!(t.len(), 2);
        assert_eq!(t[0], json!({ "id": "light.desk_lamp", "domain": "light", "name": "Desk lamp", "state": "on" }));
        assert_eq!(t[1]["name"], "Living room TV");
    }
}
