//! Argus: the JARVIS-like assistant (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md).
// Windows-only paths (SendInput, UI Automation) leave some helpers unused on macOS and Linux.
#![cfg_attr(not(windows), allow(dead_code, unused_imports))]

pub mod hands; // Hands: operating apps on screen (answer 6)
pub mod hands_games; // Hands: the owner's game libraries (answer 12)
pub mod hands_input; // Hands: SendInput mouse and keys
pub mod hands_play; // Hands: launching games, in-game keys, FPS (answer 12)
pub mod hands_uia; // Hands: UI Automation reading of the window in front
