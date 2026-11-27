//! Automation scheduler (release 4.4). This release defines the task state
//! machine from handbook step 6.01 and reports status only. No task is ever
//! submitted: the legacy Claude Auto-Resume worker stays OFF and separate.

use serde::Serialize;

#[allow(dead_code)] // transitions are implemented in release 4.4
#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum TaskState {
    Queued,
    Ready,
    Submitting,
    Running,
    Completed,
    WaitingLimit,
    Paused,
    Blocked,
    Failed,
    Cancelled,
    UnknownSubmission,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerStatus {
    pub enabled: bool,
    pub dry_run: bool,
    pub queued: u32,
    pub legacy_control: Option<String>,
    pub note: String,
}

/// Reads the legacy watcher's control file (never writes it).
pub fn status() -> SchedulerStatus {
    let legacy_control = std::fs::read_to_string(r"N:\Claude-Auto-Resume\control.txt")
        .ok()
        .map(|s| s.trim().chars().take(16).collect());
    SchedulerStatus {
        enabled: false,
        dry_run: true,
        queued: 0,
        legacy_control,
        note: "Automation arrives in release 4.4. Omnex never submits prompts in this release.".into(),
    }
}
