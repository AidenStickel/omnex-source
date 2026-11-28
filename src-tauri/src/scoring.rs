//! Model Performance Scoring (4.9, feature 59) and Blind Model Comparison
//! votes (F54). Every answer — chat or Multi-AI — leaves one `model_runs` row
//! with latency, tokens, cost and success; the user can add a thumbs up/down.
//! The leaderboard is a deterministic aggregate (no AI involved).

use std::collections::BTreeMap;

use rusqlite::params;
use serde::Serialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

#[derive(Clone, Debug, PartialEq)]
pub struct RunRecord {
    pub id: String,
    pub provider_id: String,
    pub model: String,
    /// chat, compare, blind, debate, consensus, review, structured, chunked, improve
    pub mode: String,
    pub latency_ms: i64,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
    pub ok: bool,
    pub error: Option<String>,
}

/// One stored run as used by the aggregate.
#[derive(Clone, Debug, PartialEq)]
pub struct RunRow {
    pub provider_id: String,
    pub model: String,
    pub mode: String,
    pub latency_ms: i64,
    pub output_tokens: Option<i64>,
    pub cost_usd: Option<f64>,
    pub ok: bool,
    pub vote: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Score {
    pub provider_id: String,
    pub model: String,
    pub runs: i64,
    pub errors: i64,
    pub error_rate: f64,
    /// Average latency of successful runs (ms).
    pub avg_latency_ms: f64,
    pub avg_output_tokens: f64,
    pub total_cost_usd: f64,
    pub ups: i64,
    pub downs: i64,
    pub blind_wins: i64,
    pub blind_losses: i64,
    /// 0–100: 60% user satisfaction (Laplace-smoothed votes) + 40% reliability.
    pub score: i64,
}

/// Deterministic leaderboard: grouped per provider/model, best score first,
/// then most runs, then name.
pub fn aggregate(rows: &[RunRow]) -> Vec<Score> {
    let mut groups: BTreeMap<(String, String), Vec<&RunRow>> = BTreeMap::new();
    for r in rows {
        groups.entry((r.provider_id.clone(), r.model.clone())).or_default().push(r);
    }
    let mut out: Vec<Score> = groups
        .into_iter()
        .map(|((provider_id, model), rs)| {
            let runs = rs.len() as i64;
            let errors = rs.iter().filter(|r| !r.ok).count() as i64;
            let ok: Vec<&&RunRow> = rs.iter().filter(|r| r.ok).collect();
            let avg = |f: &dyn Fn(&RunRow) -> Option<f64>| {
                let v: Vec<f64> = ok.iter().filter_map(|r| f(r)).collect();
                if v.is_empty() { 0.0 } else { v.iter().sum::<f64>() / v.len() as f64 }
            };
            let avg_latency_ms = avg(&|r| Some(r.latency_ms as f64));
            let avg_output_tokens = avg(&|r| r.output_tokens.map(|t| t as f64));
            let total_cost_usd = rs.iter().filter_map(|r| r.cost_usd).sum::<f64>();
            let ups = rs.iter().filter(|r| r.vote > 0).count() as i64;
            let downs = rs.iter().filter(|r| r.vote < 0).count() as i64;
            let blind_wins = rs.iter().filter(|r| r.mode == "blind" && r.vote > 0).count() as i64;
            let blind_losses = rs.iter().filter(|r| r.mode == "blind" && r.vote < 0).count() as i64;
            let error_rate = if runs == 0 { 0.0 } else { errors as f64 / runs as f64 };
            let satisfaction = (ups as f64 + 1.0) / ((ups + downs) as f64 + 2.0);
            let score = (100.0 * (0.6 * satisfaction + 0.4 * (1.0 - error_rate))).round() as i64;
            Score {
                provider_id,
                model,
                runs,
                errors,
                error_rate,
                avg_latency_ms,
                avg_output_tokens,
                total_cost_usd,
                ups,
                downs,
                blind_wins,
                blind_losses,
                score,
            }
        })
        .collect();
    out.sort_by(|a, b| b.score.cmp(&a.score).then(b.runs.cmp(&a.runs)).then(a.model.cmp(&b.model)));
    out
}

impl Db {
    pub fn run_record(&self, r: &RunRecord) -> AppResult<()> {
        let now = now_ms();
        let err: Option<String> = r.error.as_ref().map(|e| e.chars().take(500).collect());
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO model_runs (id, provider_id, model, mode, latency_ms, input_tokens, output_tokens, cost_usd, ok, error, vote, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?11)
                 ON CONFLICT(id) DO UPDATE SET provider_id = excluded.provider_id, model = excluded.model, mode = excluded.mode,
                   latency_ms = excluded.latency_ms, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
                   cost_usd = excluded.cost_usd, ok = excluded.ok, error = excluded.error, updated_at = excluded.updated_at",
                params![
                    r.id,
                    r.provider_id,
                    r.model,
                    r.mode,
                    r.latency_ms,
                    r.input_tokens.map(|x| x as i64),
                    r.output_tokens.map(|x| x as i64),
                    r.cost_usd,
                    r.ok as i64,
                    err,
                    now
                ],
            )?;
            Ok(())
        })
    }

    pub fn run_vote(&self, id: &str, vote: i64) -> AppResult<()> {
        let v = vote.clamp(-1, 1);
        let n = self.with_conn(|c| Ok(c.execute("UPDATE model_runs SET vote = ?2, updated_at = ?3 WHERE id = ?1", params![id, v, now_ms()])?))?;
        if n == 0 {
            return Err(AppError::NotFound("run".into()));
        }
        Ok(())
    }

    pub fn run_rows(&self, since_ms: i64) -> AppResult<Vec<RunRow>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT provider_id, model, mode, latency_ms, output_tokens, cost_usd, ok, vote FROM model_runs WHERE created_at >= ?1",
            )?;
            let rows = st
                .query_map([since_ms], |r| {
                    Ok(RunRow {
                        provider_id: r.get(0)?,
                        model: r.get(1)?,
                        mode: r.get(2)?,
                        latency_ms: r.get(3)?,
                        output_tokens: r.get(4)?,
                        cost_usd: r.get(5)?,
                        ok: r.get::<_, i64>(6)? != 0,
                        vote: r.get(7)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    /// Votes keyed by run id (to restore thumbs in the UI).
    pub fn run_votes(&self, ids: &[String]) -> AppResult<Vec<(String, i64)>> {
        self.with_conn(|c| {
            let mut out = Vec::new();
            let mut st = c.prepare("SELECT vote FROM model_runs WHERE id = ?1")?;
            for id in ids.iter().take(500) {
                if let Ok(v) = st.query_row([id], |r| r.get::<_, i64>(0)) {
                    out.push((id.clone(), v));
                }
            }
            Ok(out)
        })
    }
}

/// Records a run; scoring must never break the request it describes.
pub fn record_quiet(db: &Db, r: &RunRecord) {
    if let Err(e) = db.run_record(r) {
        eprintln!("scoring: {e}");
    }
}

#[tauri::command]
pub fn score_vote(db: State<'_, Db>, run_id: String, vote: i64) -> AppResult<()> {
    db.run_vote(&run_id, vote)
}

/// Blind comparison (F54): the winner gets +1 and the other answers −1.
#[tauri::command]
pub fn score_blind_vote(db: State<'_, Db>, winner_run_id: String, other_run_ids: Vec<String>) -> AppResult<()> {
    db.run_vote(&winner_run_id, 1)?;
    for id in other_run_ids.iter().filter(|i| **i != winner_run_id) {
        db.run_vote(id, -1)?;
    }
    db.audit("score.blind", &format!("winner {winner_run_id}"))
}

#[tauri::command]
pub fn score_votes(db: State<'_, Db>, run_ids: Vec<String>) -> AppResult<std::collections::HashMap<String, i64>> {
    Ok(db.run_votes(&run_ids)?.into_iter().collect())
}

/// Leaderboard over the last `days` days (0 = all time).
#[tauri::command]
pub fn score_leaderboard(db: State<'_, Db>, days: Option<i64>) -> AppResult<Vec<Score>> {
    let since = match days.unwrap_or(0) {
        d if d > 0 => now_ms() - d.min(3650) * 86_400_000,
        _ => 0,
    };
    Ok(aggregate(&db.run_rows(since)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(model: &str, ok: bool, latency: i64, vote: i64, mode: &str) -> RunRow {
        RunRow {
            provider_id: "p".into(),
            model: model.into(),
            mode: mode.into(),
            latency_ms: latency,
            output_tokens: Some(100),
            cost_usd: Some(0.01),
            ok,
            vote,
        }
    }

    #[test]
    fn aggregates_and_ranks() {
        let rows = vec![
            row("a", true, 100, 1, "chat"),
            row("a", true, 300, 1, "blind"),
            row("a", false, 5000, 0, "chat"),
            row("b", true, 50, -1, "blind"),
            row("b", true, 50, 0, "chat"),
        ];
        let s = aggregate(&rows);
        assert_eq!(s.len(), 2);
        let a = s.iter().find(|x| x.model == "a").unwrap();
        assert_eq!((a.runs, a.errors, a.ups, a.downs, a.blind_wins), (3, 1, 2, 0, 1));
        assert!((a.avg_latency_ms - 200.0).abs() < 1e-9, "errors excluded from latency");
        assert!((a.total_cost_usd - 0.03).abs() < 1e-9);
        // a: satisfaction 3/4, reliability 2/3 → 0.45 + 0.2667 = 71.67 → 72
        assert_eq!(a.score, 72);
        let b = s.iter().find(|x| x.model == "b").unwrap();
        // b: satisfaction 1/3, reliability 1 → 0.2 + 0.4 = 60
        assert_eq!((b.score, b.blind_losses), (60, 1));
        assert_eq!(s[0].model, "a");
    }

    #[test]
    fn records_votes_and_upserts() {
        let db = Db::open_in_memory().unwrap();
        let mut r = RunRecord {
            id: "r1".into(),
            provider_id: "mock".into(),
            model: "mock-slow".into(),
            mode: "compare".into(),
            latency_ms: 10,
            input_tokens: Some(5),
            output_tokens: Some(7),
            cost_usd: Some(0.0),
            ok: true,
            error: None,
        };
        db.run_record(&r).unwrap();
        db.run_vote("r1", 5).unwrap();
        r.latency_ms = 20;
        db.run_record(&r).unwrap(); // upsert keeps the vote
        let rows = db.run_rows(0).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].vote, rows[0].latency_ms), (1, 20));
        assert!(db.run_vote("missing", 1).is_err());
    }
}
