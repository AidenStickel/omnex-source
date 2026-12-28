//! What the button keeps on this PC (device.* keys, which sync never copies): its settings (budget, drive, monthly
//! check on/off), the speeds and logic scores measured here, the history of runs, and the monthly check's state.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde::de::DeserializeOwned;

use super::Feature;
use super::logic::BrainTest;
use crate::error::AppResult;
use crate::storage::Db;

pub const SETTINGS: &str = "device.onepress.settings";
pub const MEASURED: &str = "device.onepress.measured";
pub const HISTORY: &str = "device.onepress.history";
pub const MONTHLY: &str = "device.onepress.monthly";
/// Runs kept in the history.
pub const HISTORY_MAX: usize = 20;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Size budget in GB (None = 60% of the picked drive's free space).
    pub budget_gb: Option<f32>,
    /// The drive for files that have no folder yet (None = the drive with the most free space).
    pub drive: Option<String>,
    /// Owner's answer 5: a monthly check that asks first.
    pub monthly: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { budget_gb: None, drive: None, monthly: true }
    }
}

impl Settings {
    /// Budget in MB, or None for the default.
    pub fn budget_mb(&self) -> Option<u64> {
        self.budget_gb.filter(|g| *g > 0.0).map(|g| (g * 1024.0) as u64)
    }
    /// Keeps values sensible (a budget from 1 GB to 100 TB, a drive name of normal length).
    pub fn clean(mut self) -> Settings {
        self.budget_gb = self.budget_gb.filter(|g| g.is_finite() && *g >= 1.0).map(|g| g.min(100_000.0));
        self.drive = self.drive.map(|d| d.trim().to_string()).filter(|d| !d.is_empty() && d.len() <= 260);
        self
    }
}

/// One run of the button: what was picked and what happened.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Run {
    pub at: i64,
    pub done_at: i64,
    /// "running", "done", "partly" or "failed".
    pub status: String,
    pub steps: Vec<Step>,
    pub tests: Vec<BrainTest>,
    pub total_mb: u64,
    /// "button", "voice" or "monthly".
    pub from: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Step {
    pub feature: Option<Feature>,
    pub model: String,
    /// "waiting", "working", "done", "swapped", "skipped" or "failed".
    pub status: String,
    pub line: String,
}

/// A better model the monthly check found (asks first; upgrades only on a yes).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Upgrade {
    pub feature: Option<Feature>,
    pub from: String,
    pub to: String,
    pub to_name: String,
    /// How much better (score, percent).
    pub better_pct: i32,
    pub text: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Monthly {
    pub last_check: i64,
    pub pending: Vec<Upgrade>,
    pub pending_at: i64,
}

fn load<T: DeserializeOwned + Default>(db: &Db, key: &str) -> T {
    db.setting_get(key).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn save<T: Serialize>(db: &Db, key: &str, v: &T) -> AppResult<()> {
    db.setting_set(key, &serde_json::to_string(v).unwrap_or_default())
}

pub fn settings(db: &Db) -> Settings {
    load(db, SETTINGS)
}

pub fn set_settings(db: &Db, s: Settings) -> AppResult<Settings> {
    let s = s.clean();
    save(db, SETTINGS, &s)?;
    Ok(s)
}

/// Model id → its last test here.
pub fn measured(db: &Db) -> BTreeMap<String, BrainTest> {
    load(db, MEASURED)
}

pub fn remember_test(db: &Db, id: &str, t: &BrainTest) -> AppResult<()> {
    let mut m = measured(db);
    if t.error.is_none() && t.total > 0 {
        m.insert(id.to_string(), t.clone());
        save(db, MEASURED, &m)?;
    }
    Ok(())
}

pub fn history(db: &Db) -> Vec<Run> {
    load(db, HISTORY)
}

/// Adds or updates a run (matched by its start time), newest first, at most HISTORY_MAX.
pub fn record(db: &Db, run: &Run) -> AppResult<()> {
    let mut h = history(db);
    h.retain(|r| r.at != run.at);
    h.insert(0, run.clone());
    h.truncate(HISTORY_MAX);
    save(db, HISTORY, &h)
}

pub fn monthly(db: &Db) -> Monthly {
    load(db, MONTHLY)
}

pub fn set_monthly(db: &Db, m: &Monthly) -> AppResult<()> {
    save(db, MONTHLY, m)
}
