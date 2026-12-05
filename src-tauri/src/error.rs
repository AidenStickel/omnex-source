//! One error type for every command. Serialized as a plain message so React
//! never receives internals such as file paths of secrets or raw driver errors.

use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("Credential store error: {0}")]
    Vault(String),
    #[error("{0}")]
    Invalid(String),
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("{0}")]
    Io(#[from] std::io::Error),
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&crate::security::redact(&self.to_string()))
    }
}

pub type AppResult<T> = Result<T, AppError>;

/// 5.12 (CORE-09): runs blocking work (file copies, big reads, long queries) on the blocking pool, so
/// async commands keep the window responsive.
pub async fn blocking<T: Send + 'static>(f: impl FnOnce() -> AppResult<T> + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| AppError::Invalid(e.to_string()))?
}
