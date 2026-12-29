//! Argus: the JARVIS-like assistant (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md).
// Windows-only paths (SendInput, UI Automation) leave some helpers unused on macOS and Linux.
#![cfg_attr(not(windows), allow(dead_code, unused_imports))]

pub mod brain2; // Brain part 2: one command for the brain's senses and hands (argus_do)
pub mod watch; // Brain part 2: watch and learn (the owner's clicks and keys, by name; never passwords)
pub mod point; // Brain part 2: pointing + voice (what's that, close this, put that there)
pub mod aware2; // Brain part 2: clipboard, selected text, recent files, the light screen summary
pub mod files2; // Brain part 2: files with undo (Recycle Bin only)
pub mod web2; // Brain part 2: websites in the owner's signed-in Chrome (the extension bridge)
pub mod vision; // Brain part 2: looking at the screen with the local vision model
pub mod hands; // Hands: operating apps on screen (answer 6)
pub mod hands_games; // Hands: the owner's game libraries (answer 12)
pub mod hands_input; // Hands: SendInput mouse and keys
pub mod hands_play; // Hands: launching games, in-game keys, FPS (answer 12)
pub mod hands_uia; // Hands: UI Automation reading of the window in front
pub mod aware; // Awareness: day log sampling, screen signals, internet, devices, drives (answers 5, 8, 14)
pub mod aware_sense; // Awareness: the cheap local signals, parsed
pub mod daylog; // Day log: private, this PC only (answer 14)
