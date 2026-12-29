//! Voice extras: the hearing benchmark (Voice page → Analytics → Benchmarks). Every installed hearing model
//! hears the same past commands: the owner's own recordings when "Keep recordings" saved them, otherwise this
//! PC's built-in voice saying them. Runs only when the owner asks (or the autopilot the owner turned on).
//! Thinking and voice benchmarks run in the window (voice_understand and the Models "benchmark" request).

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::Slot;
use super::service::{BUSY, board_now, tester};
use crate::error::{AppError, AppResult};

/// Most past commands one benchmark uses.
pub const MAX_CASES: usize = 15;

#[derive(Deserialize, Debug, Clone)]
pub struct BenchCase {
    pub text: String,
    #[serde(default)]
    pub clip: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BenchRow {
    pub model: String,
    pub name: String,
    pub passed: u32,
    pub total: u32,
    pub ms: u32,
    pub current: bool,
    pub error: Option<String>,
    pub skipped: bool,
}

/// The cases to run (at most MAX_CASES, blank ones dropped), each with its recording when it can be read.
pub fn cases_with_clips(cases: Vec<BenchCase>, read: &dyn Fn(&str) -> Option<Vec<u8>>) -> Vec<(String, Option<Vec<u8>>)> {
    cases
        .into_iter()
        .filter(|c| !c.text.trim().is_empty())
        .take(MAX_CASES)
        .map(|c| {
            let wav = c.clip.as_deref().and_then(read);
            (c.text.trim().chars().take(200).collect(), wav)
        })
        .collect()
}

#[tauri::command]
pub async fn voice_bench_hearing(app: AppHandle, cases: Vec<BenchCase>) -> AppResult<Vec<BenchRow>> {
    let dir = crate::voice3::extras::commands_dir(&app).ok();
    let read = |n: &str| dir.as_ref().and_then(|d| crate::voice3::extras::clip_file(d, n).ok()).and_then(|p| std::fs::read(p).ok());
    let cases = cases_with_clips(cases, &read);
    if cases.is_empty() {
        return Err(AppError::Invalid("There are no past commands to test with yet.".into()));
    }
    let (_, b, _) = board_now(&app, false).await;
    let Some(view) = b.slots.iter().find(|v| v.slot == Some(Slot::Hearing)) else { return Ok(vec![]) };
    let t = tester(&app, &b, Slot::Hearing);
    let _busy = BUSY.lock().await;
    let mut out = Vec::new();
    for rec in view.recs.iter().filter(|r| r.model.installed) {
        let r = t.bench_hearing(&rec.model, &cases).await;
        out.push(BenchRow { model: rec.model.id.clone(), name: rec.model.name.clone(), passed: r.passed, total: r.total, ms: r.ms, current: rec.current, error: r.error, skipped: r.skipped });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cases_use_recordings_when_they_exist_and_stop_at_the_limit() {
        let mut list: Vec<BenchCase> = (0..20).map(|i| BenchCase { text: format!("open app {i}"), clip: (i == 1).then(|| "20261225-1".to_string()) }).collect();
        list.insert(0, BenchCase { text: "  ".into(), clip: None });
        let read = |n: &str| (n == "20261225-1").then(|| vec![1u8, 2, 3]);
        let c = cases_with_clips(list, &read);
        assert_eq!(c.len(), MAX_CASES);
        assert_eq!(c[0], ("open app 0".to_string(), None));
        assert_eq!(c[1], ("open app 1".to_string(), Some(vec![1, 2, 3])));
    }
}
