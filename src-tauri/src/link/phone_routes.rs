//! Phone companion routes on the live link (kept out of link.rs for its size): CRT Bot's check-in and pokes
//! (companion/phone.rs) and the phone as a second camera (camera/phone_cam.rs). The link's guard has already
//! admitted the phone (private network + paired or same-account sign-in) before any of these run.
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{Value, json};

use super::Link;

fn refused(code: u16, msg: impl Into<String>) -> Response {
    (StatusCode::from_u16(code).unwrap_or(StatusCode::BAD_REQUEST), Json(json!({ "error": msg.into() }))).into_response()
}

/// GET /v1/companion: what he's doing, his mood, the last time you were at the desk and his recent alerts.
pub(super) async fn companion_get(State(link): State<Link>) -> Json<Value> {
    Json(crate::companion::phone::check_in(&link.app))
}

/// POST /v1/companion {op: poke | wave | hi | handoff | back}.
pub(super) async fn companion_post(State(link): State<Link>, Json(body): Json<Value>) -> Response {
    match crate::companion::phone::from_phone(&link.app, &body) {
        Ok(v) => Json(v).into_response(),
        Err((code, msg)) => refused(code, msg),
    }
}

/// GET /v1/camera: whether the PC wants the phone's camera now, and at what rate and size.
pub(super) async fn camera_ask() -> Json<Value> {
    Json(crate::camera::phone_cam::ask())
}

/// POST /v1/camera/frame: one JPEG picture (raw body). The answer says whether to send the next one.
pub(super) async fn camera_frame(headers: HeaderMap, body: Bytes) -> Response {
    let device = headers.get("x-omnex-device-name").and_then(|v| v.to_str().ok()).unwrap_or("Phone");
    match crate::camera::phone_cam::receive(&body, device) {
        Ok(v) => Json(v).into_response(),
        Err(e) => refused(400, e),
    }
}
