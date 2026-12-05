//! 5.11 Server page: everything about the self-hosted sync server in one place. Docker (engine,
//! containers, images, volumes, the Omnex compose stack, Docker Hub sign-in), Tailscale (sign-in in an
//! Omnex window, devices, exit node, Serve, Funnel on 8443 only), backups of the server, and tracking
//! (CPU, memory, disk and uptime over time; incidents go to the Inbox). Everything drives the official
//! command-line tools, so the Docker Desktop and Tailscale windows never have to open.
//!
//! The sync account and server address stay in cloud.rs, the phone link in link.rs / mobile.rs and
//! the watchdog's one-click repairs in watchdog.rs; the Server page shows them together.

pub mod backups;
pub mod cmd;
pub mod docker;
pub mod install;
pub mod overview;
pub mod tailscale;
pub mod tracking;
pub mod weblogin;

/// Tells the windows that server state changed (the Server page reloads what it shows).
pub const CHANGED: &str = "omnex://server-changed";

pub fn changed(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let _ = app.emit(CHANGED, ());
}

/// Starts the background parts (tracking). Called once at startup.
pub fn start(app: tauri::AppHandle) {
    tracking::start(app);
}
