//! Credential vault (Windows Credential Manager via `keyring`) and log
//! redaction. Raw secrets are written here and read only by provider adapters
//! in the backend. React receives status, never the key.

use serde::Serialize;

use crate::error::{AppError, AppResult};

const SERVICE: &str = "Omnex";

/// Set when a secret changes so cloud sync re-uploads the encrypted bundle.
pub static VAULT_DIRTY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// 4.7.0: key changes made on this computer since the last vault sync:
/// (provider, time ms, deleted). Lets a deletion reach other computers.
pub static CHANGES: std::sync::Mutex<Vec<(String, i64, bool)>> = std::sync::Mutex::new(Vec::new());

fn mark_dirty() {
    VAULT_DIRTY.store(true, std::sync::atomic::Ordering::SeqCst);
}

fn record_change(provider_id: &str, deleted: bool) {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    CHANGES.lock().unwrap_or_else(|e| e.into_inner()).push((provider_id.to_string(), now, deleted));
    mark_dirty();
}

/// Removes a key because another computer deleted it (no re-upload).
pub fn delete_synced(provider_id: &str) -> AppResult<()> {
    check_provider(provider_id)?;
    match entry(provider_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Vault(e.to_string())),
    }
}

/// Any Omnex secret that is not a provider key (sign-in session, sync key).
pub fn misc_entry(name: &str) -> AppResult<keyring::Entry> {
    keyring::Entry::new(SERVICE, name).map_err(|e| AppError::Vault(e.to_string()))
}

/// Provider IDs allowed to hold a credential. Anything else is rejected so the
/// frontend cannot write arbitrary Credential Manager entries.
pub const CREDENTIAL_PROVIDERS: &[&str] = &["openai", "anthropic", "gemini", "openrouter", "mistral", "deepseek", "groq", "xai", "slack", "omniroute", "elevenlabs"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    pub provider_id: String,
    pub stored: bool,
    /// Last four characters only, for recognition.
    pub hint: Option<String>,
}

fn check_provider(provider_id: &str) -> AppResult<()> {
    if CREDENTIAL_PROVIDERS.contains(&provider_id) {
        Ok(())
    } else {
        Err(AppError::Invalid("Unknown provider.".into()))
    }
}

fn entry(provider_id: &str) -> AppResult<keyring::Entry> {
    keyring::Entry::new(SERVICE, &format!("provider:{provider_id}")).map_err(|e| AppError::Vault(e.to_string()))
}

/// The value persisted in SQLite instead of the secret.
pub fn credential_ref(provider_id: &str) -> String {
    format!("wincred:{SERVICE}/provider:{provider_id}")
}

pub fn store(provider_id: &str, secret: &str) -> AppResult<()> {
    check_provider(provider_id)?;
    let secret = secret.trim();
    if secret.len() < 8 || secret.len() > 4096 || secret.chars().any(char::is_whitespace) {
        return Err(AppError::Invalid("That does not look like an API key.".into()));
    }
    entry(provider_id)?.set_password(secret).map_err(|e| AppError::Vault(e.to_string()))?;
    record_change(provider_id, false);
    Ok(())
}

/// Writes a secret restored from the encrypted cloud bundle (no re-upload).
pub fn store_synced(provider_id: &str, secret: &str) -> AppResult<()> {
    check_provider(provider_id)?;
    entry(provider_id)?.set_password(secret).map_err(|e| AppError::Vault(e.to_string()))
}

pub fn delete(provider_id: &str) -> AppResult<()> {
    check_provider(provider_id)?;
    match entry(provider_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {
            record_change(provider_id, true);
            Ok(())
        }
        Err(e) => Err(AppError::Vault(e.to_string())),
    }
}

/// Backend-only. Adapters call this; no command returns its value.
pub fn read(provider_id: &str) -> AppResult<Option<String>> {
    check_provider(provider_id)?;
    match entry(provider_id)?.get_password() {
        Ok(s) => Ok(Some(s)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Vault(e.to_string())),
    }
}

pub fn status(provider_id: &str) -> AppResult<CredentialStatus> {
    check_provider(provider_id)?;
    let (stored, hint) = match entry(provider_id)?.get_password() {
        Ok(s) => {
            let tail: String = s.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
            (true, Some(format!("…{tail}")))
        }
        Err(keyring::Error::NoEntry) => (false, None),
        Err(e) => return Err(AppError::Vault(e.to_string())),
    };
    Ok(CredentialStatus { provider_id: provider_id.into(), stored, hint })
}

/// Round-trips a probe entry to prove Credential Manager works.
pub fn probe() -> AppResult<()> {
    let e = keyring::Entry::new(SERVICE, "diagnostics-probe").map_err(|e| AppError::Vault(e.to_string()))?;
    e.set_password("probe").map_err(|e| AppError::Vault(e.to_string()))?;
    let ok = e.get_password().map_err(|e| AppError::Vault(e.to_string()))? == "probe";
    let _ = e.delete_credential();
    if ok { Ok(()) } else { Err(AppError::Vault("Probe value mismatch.".into())) }
}

/// Masks things that look like API keys or bearer tokens before logging.
pub fn redact(text: &str) -> String {
    text.split_inclusive(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == ',')
        .map(|tok| {
            let core = tok.trim_end_matches(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == ',');
            let looks_secret = core.len() >= 20
                && (core.starts_with("sk-")
                    || core.starts_with("sk_")
                    || core.starts_with("AIza")
                    || core.starts_with("xai-")
                    || core.starts_with("Bearer")
                    || (core.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                        && core.chars().any(|c| c.is_ascii_digit())
                        && core.chars().any(|c| c.is_ascii_uppercase())
                        && core.len() >= 32));
            if looks_secret { tok.replacen(core, "[REDACTED]", 1) } else { tok.to_string() }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_keys() {
        let s = redact("key sk-ant-abcdefghijklmnopqrstuvwxyz123 failed");
        assert!(!s.contains("abcdefghij"));
        assert!(s.contains("[REDACTED]"));
        assert_eq!(redact("hello world"), "hello world");
    }

    #[test]
    fn rejects_unknown_provider() {
        assert!(store("not-a-provider", "sk-1234567890").is_err());
    }
}
