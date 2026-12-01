//! 5.8 (N103, N109): sessions and habits (when you use each AI, prompts per day) and automation run
//! analytics (runs, success rate, duration, tokens, failures by cause), from data Omnex already keeps.
use crate::{error::AppResult, storage::{now_ms, Db}};
use rusqlite::params;
use serde::Serialize;
use tauri::State;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Habits {
    /// (hour bucket start in ms, ai, tokens) for the last 28 days; the app turns these into a
    /// weekday × hour grid in your time zone.
    pub hours: Vec<(i64, String, f64)>,
    /// (hour bucket, prompts) from Claude Code's prompt hook, last 14 days.
    pub prompts: Vec<(i64, f64)>,
    /// Tokens per AI over the last 7 days.
    pub by_ai: Vec<(String, f64)>,
}

#[tauri::command]
pub fn habits(db: State<'_, Db>) -> AppResult<Habits> {
    let now = now_ms();
    db.with_conn(|c| {
        let hours = c
            .prepare("SELECT bucket, ai, SUM(sum) FROM metric_hour WHERE metric='tokens.total' AND bucket>=?1 GROUP BY bucket, ai ORDER BY bucket")?
            .query_map([now - 28 * 86_400_000], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        let prompts = c
            .prepare("SELECT bucket, SUM(sum) FROM metric_hour WHERE metric='hooks.UserPromptSubmit' AND bucket>=?1 GROUP BY bucket ORDER BY bucket")?
            .query_map([now - 14 * 86_400_000], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        let by_ai = c
            .prepare("SELECT ai, SUM(sum) FROM metric_hour WHERE metric='tokens.total' AND bucket>=?1 GROUP BY ai ORDER BY 2 DESC")?
            .query_map([now - 7 * 86_400_000], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Habits { hours, prompts, by_ai })
    })
}

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunStats {
    pub runs: i64,
    pub completed: i64,
    pub failed: i64,
    /// Average run time (ms) of finished attempts.
    pub avg_ms: f64,
    pub tokens: i64,
    /// (cause, count), most common first.
    pub failures: Vec<(String, i64)>,
    /// (provider, runs, completed)
    pub by_ai: Vec<(String, i64, i64)>,
}

/// The first few words of an error, so similar failures group together.
pub fn cause(error: &str) -> String {
    let e = error.to_lowercase();
    for (k, label) in [("limit", "Usage limit"), ("rate", "Rate limited"), ("timeout", "Timed out"), ("offline", "Offline"), ("budget", "Budget"), ("privacy", "Privacy firewall"), ("sign", "Signed out"), ("network", "Network"), ("connect", "Network")] {
        if e.contains(k) {
            return label.to_string();
        }
    }
    error.split(['.', ':']).next().unwrap_or("Other").chars().take(48).collect::<String>().trim().to_string()
}

/// Automation runs over the last `days` days.
#[tauri::command]
pub fn automation_stats(db: State<'_, Db>, days: Option<i64>) -> AppResult<RunStats> {
    let since = now_ms() - days.unwrap_or(30).clamp(1, 365) * 86_400_000;
    db.with_conn(|c| {
        let (runs, completed, failed, avg_ms, tokens): (i64, i64, i64, f64, i64) = c.query_row(
            "SELECT COUNT(*), SUM(state='completed'), SUM(state='failed'), COALESCE(AVG(CASE WHEN finished_at IS NOT NULL THEN finished_at-started_at END),0), COALESCE(SUM(COALESCE(input_tokens,0)+COALESCE(output_tokens,0)),0)
             FROM task_attempts WHERE kind != 'dry_run' AND started_at >= ?1",
            [since],
            |r| Ok((r.get(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0), r.get::<_, Option<i64>>(2)?.unwrap_or(0), r.get(3)?, r.get(4)?)),
        )?;
        let mut causes: std::collections::HashMap<String, i64> = Default::default();
        for e in c.prepare("SELECT error FROM task_attempts WHERE state='failed' AND error IS NOT NULL AND started_at >= ?1")?.query_map([since], |r| r.get::<_, String>(0))? {
            *causes.entry(cause(&e?)).or_default() += 1;
        }
        let mut failures: Vec<(String, i64)> = causes.into_iter().collect();
        failures.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        let by_ai = c
            .prepare("SELECT t.provider_id, COUNT(*), SUM(a.state='completed') FROM task_attempts a JOIN tasks t ON t.id = a.task_id WHERE a.kind != 'dry_run' AND a.started_at >= ?1 GROUP BY t.provider_id ORDER BY 2 DESC")?
            .query_map(params![since], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, Option<i64>>(2)?.unwrap_or(0))))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(RunStats { runs, completed, failed, avg_ms, tokens, failures, by_ai })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_failure_causes() {
        assert_eq!(cause("Claude usage limit reached until 5pm"), "Usage limit");
        assert_eq!(cause("Request timeout after 60s"), "Timed out");
        assert_eq!(cause("Model not found: foo"), "Model not found");
    }

    #[test]
    fn empty_database_gives_zeros() {
        let db = Db::open_in_memory().unwrap();
        let s = db.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM task_attempts", [], |r| r.get::<_, i64>(0))?)).unwrap();
        assert_eq!(s, 0);
    }
}
