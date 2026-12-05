//! The legacy Claude Auto-Resume watcher's control file, shown on the Automation page and in
//! diagnostics. 5.12 (USE-39): the release 4.4 placeholder (task state enum and the
//! `scheduler_status` command, which nothing called) was removed; automation lives in automation.rs.

/// Reads the legacy watcher's control file (never writes it).
pub fn legacy_control() -> Option<String> {
    std::fs::read_to_string(r"N:\Claude-Auto-Resume\control.txt")
        .ok()
        .map(|s| s.trim().chars().take(16).collect())
}
