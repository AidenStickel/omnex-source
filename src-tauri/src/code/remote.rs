//! 5.10 (N150): run and steer Code sessions on the always-on PC (the one hosting sync and the phone
//! link) from this laptop or Mac. The server PC answers the same Code actions on its link
//! (POST /v1/code, see link.rs); this side signs in with the same Omnex account and pins the server's
//! certificate fingerprint, exactly like the phone.
use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
use rustls::{
    client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
    crypto::CryptoProvider,
    pki_types::{CertificateDer, ServerName, UnixTime},
    DigitallySignedStruct, SignatureScheme,
};
use serde_json::{json, Value};
use std::{sync::{Arc, Mutex}, time::Duration};
use tauri::{AppHandle, Manager};

/// Accepts only the server whose certificate has the published SHA-256 fingerprint.
#[derive(Debug)]
struct Pinned {
    fp: String,
    provider: Arc<CryptoProvider>,
}

impl ServerCertVerifier for Pinned {
    fn verify_server_cert(&self, end_entity: &CertificateDer<'_>, _i: &[CertificateDer<'_>], _n: &ServerName<'_>, _o: &[u8], _now: UnixTime) -> Result<ServerCertVerified, rustls::Error> {
        if crate::link::fingerprint(end_entity.as_ref()).eq_ignore_ascii_case(&self.fp) {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(rustls::Error::General("The server PC's certificate changed. Open Omnex on it once so the new one is published.".into()))
        }
    }
    fn verify_tls12_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, d, &self.provider.signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, d, &self.provider.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

fn client(fp: &str) -> AppResult<reqwest::Client> {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let cfg = rustls::ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .map_err(|e| AppError::Invalid(e.to_string()))?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(Pinned { fp: fp.to_string(), provider }))
        .with_no_client_auth();
    reqwest::Client::builder().use_preconfigured_tls(cfg).timeout(Duration::from_secs(30)).build().map_err(|e| AppError::Invalid(e.to_string()))
}

/// The server PC as it published itself (synced setting), or None.
pub fn server(db: &Db) -> Option<Value> {
    db.setting_get(crate::link::HOST_INFO_SETTING).ok().flatten().and_then(|v| serde_json::from_str::<Value>(&v).ok())
}

/// Last address that answered, so the next call goes straight there.
static LAST: Mutex<Option<String>> = Mutex::new(None);

/// Sends one Code action to the server PC and returns its answer.
pub async fn call(app: &AppHandle, action: &Value) -> AppResult<Value> {
    let info = server(&app.state::<Db>()).ok_or_else(|| AppError::Invalid("No server PC yet. On the always-on PC, turn on Server → Phone & PCs → Live link.".into()))?;
    if info["device"].as_str() == Some(app.state::<Db>().device_id().as_str()) {
        return Err(AppError::Invalid("This computer is the server PC.".into()));
    }
    let fp = info["fingerprint"].as_str().unwrap_or("").to_string();
    let port = info["port"].as_u64().unwrap_or(crate::link::DEFAULT_PORT as u64);
    let token = crate::cloud::access_token(app).await?;
    let http = client(&fp)?;
    let mut addrs: Vec<String> = info["addresses"].as_array().map(|a| a.iter().filter_map(|x| x["ip"].as_str().map(str::to_string)).collect()).unwrap_or_default();
    if let Some(l) = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        addrs.retain(|a| a != &l);
        addrs.insert(0, l);
    }
    let mut last_err = String::from("The server PC didn't answer. Check that it's on and Tailscale is connected.");
    for ip in addrs {
        let host = if ip.contains(':') { format!("[{ip}]") } else { ip.clone() };
        let res = http.post(format!("https://{host}:{port}/v1/code")).bearer_auth(&token).json(action).send().await;
        match res {
            Ok(r) => {
                *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(ip);
                let ok = r.status().is_success();
                let body: Value = r.json().await.unwrap_or(json!({"error": "The server PC sent an unreadable answer."}));
                if ok {
                    return Ok(body);
                }
                return Err(AppError::Invalid(body["error"].as_str().unwrap_or("The server PC refused that.").to_string()));
            }
            Err(e) => last_err = format!("Couldn't reach the server PC at {ip}: {e}"),
        }
    }
    Err(AppError::Invalid(last_err))
}

/// Tauri command: a Code action on the server PC.
#[tauri::command]
pub async fn code_remote(app: AppHandle, action: Value) -> AppResult<Value> {
    call(&app, &action).await
}

/// Where sessions can run: this PC, and the server PC when one is set up.
#[tauri::command]
pub fn code_hosts(app: AppHandle) -> Value {
    let db = app.state::<Db>();
    let me = db.device_id();
    match server(&db) {
        Some(info) if info["device"].as_str() != Some(me.as_str()) => json!({"server": {"name": info["name"], "device": info["device"]}, "isServer": false}),
        Some(_) => json!({"server": null, "isServer": true}),
        None => json!({"server": null, "isServer": false}),
    }
}
