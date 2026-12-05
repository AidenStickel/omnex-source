//! 5.9 step 9: local AI tools.
//! - Live CPU/GPU monitor: CPU and memory (sysinfo), temperatures where the system reports them, and
//!   NVIDIA GPUs (load, memory, temperature) through nvidia-smi when it's installed.
//! - Heat warning: a notice (at most every 30 minutes) when the GPU or CPU passes the limit you set.
//! - Benchmark local models: the same short tasks on each model, timed on this PC.
//! - Best model per task: from your own answers (thumbs, failures, speed), with fixed rules; one click
//!   turns a pick into a Smart Router rule.
//! - Auto-update local models: once a week Omnex asks Ollama to pull newer versions of your models.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

// ---------- live monitor ----------

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gpu {
    pub name: String,
    pub load: Option<f64>,
    pub mem_used_mb: Option<f64>,
    pub mem_total_mb: Option<f64>,
    pub temp_c: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct HwNow {
    pub cpu: f32,
    pub mem_used: u64,
    pub mem_total: u64,
    pub cpu_temp_c: Option<f32>,
    pub gpus: Vec<Gpu>,
    /// Why GPU numbers are missing (no NVIDIA GPU or nvidia-smi).
    pub gpu_note: Option<String>,
}

/// Parses `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits`.
pub fn parse_nvidia(out: &str) -> Vec<Gpu> {
    out.lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            let f: Vec<&str> = l.split(',').map(str::trim).collect();
            let n = |i: usize| f.get(i).and_then(|s| s.parse::<f64>().ok());
            Gpu { name: f.first().unwrap_or(&"GPU").to_string(), load: n(1), mem_used_mb: n(2), mem_total_mb: n(3), temp_c: n(4) }
        })
        .collect()
}

fn nvidia() -> Result<Vec<Gpu>, String> {
    let mut cmd = std::process::Command::new("nvidia-smi");
    cmd.args(["--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    match cmd.output() {
        Ok(o) if o.status.success() => Ok(parse_nvidia(&String::from_utf8_lossy(&o.stdout))),
        Ok(_) => Err("nvidia-smi didn't answer.".into()),
        Err(_) => Err(if cfg!(target_os = "macos") { "Apple GPUs don't report load to apps; CPU and memory are shown.".into() } else { "No NVIDIA GPU found (AMD and Intel GPUs don't report here yet).".into() }),
    }
}

/// Any GPU on Windows (AMD, Intel, NVIDIA): load and memory from Windows' own performance counters.
/// Slow (about 1.5 s), so callers cache it. Temperature isn't available this way.
#[cfg(windows)]
fn windows_gpus() -> Vec<Gpu> {
    use base64::Engine;
    use std::os::windows::process::CommandExt;
    const PS: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
$name = (Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)
$load = ((Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage').CounterSamples | Measure-Object -Property CookedValue -Sum).Sum
$mem = ((Get-Counter '\GPU Adapter Memory(*)\Dedicated Usage').CounterSamples | Measure-Object -Property CookedValue -Maximum).Maximum
[Console]::Out.WriteLine((@{ name = [string]$name; load = [double]$load; mem = [double]$mem } | ConvertTo-Json -Compress))
"#;
    let enc = base64::engine::general_purpose::STANDARD.encode(PS.encode_utf16().flat_map(|u| u.to_le_bytes()).collect::<Vec<u8>>());
    let Ok(o) = std::process::Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &enc]).creation_flags(0x0800_0000).output() else { return vec![] };
    let v: Value = serde_json::from_str(String::from_utf8_lossy(&o.stdout).trim()).unwrap_or_default();
    match v["name"].as_str().filter(|n| !n.is_empty()) {
        Some(n) => vec![Gpu { name: n.to_string(), load: v["load"].as_f64().map(|l| l.min(100.0)), mem_used_mb: v["mem"].as_f64().map(|m| m / 1_048_576.0), mem_total_mb: None, temp_c: None }],
        None => vec![],
    }
}

static GPU_CACHE: Mutex<Option<(Instant, Vec<Gpu>)>> = Mutex::new(None);

static SYS: Mutex<Option<sysinfo::System>> = Mutex::new(None);

pub fn sample() -> HwNow {
    let mut out = HwNow::default();
    if let Ok(mut g) = SYS.lock() {
        if g.is_none() {
            *g = sysinfo::System::new().ok();
        }
        if let Some(sys) = g.as_mut() {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            out.cpu = sys.global_cpu_usage();
            out.mem_used = sys.used_memory();
            out.mem_total = sys.total_memory();
        }
    }
    if let Ok(c) = sysinfo::Components::new_with_refreshed_list() {
        out.cpu_temp_c = c
            .iter()
            .filter(|x| {
                let l = x.label().to_lowercase();
                l.contains("cpu") || l.contains("package") || l.contains("tctl") || l.contains("core")
            })
            .filter_map(|x| x.temperature())
            .reduce(f32::max);
    }
    match nvidia() {
        Ok(g) => out.gpus = g,
        Err(n) => {
            // 5.9: AMD and Intel GPUs on Windows: load and memory from Windows (cached 10 s).
            #[cfg(windows)]
            {
                let mut c = GPU_CACHE.lock().unwrap_or_else(|e| e.into_inner());
                if c.as_ref().is_none_or(|(at, _)| at.elapsed() > Duration::from_secs(10)) {
                    *c = Some((Instant::now(), windows_gpus()));
                }
                out.gpus = c.as_ref().map(|x| x.1.clone()).unwrap_or_default();
            }
            out.gpu_note = Some(if out.gpus.is_empty() { n } else { "Load and memory from Windows; this GPU doesn't report its temperature to apps.".into() });
        }
    }
    out
}

#[tauri::command]
pub async fn hw_now() -> AppResult<HwNow> {
    tauri::async_runtime::spawn_blocking(sample).await.map_err(|e| err(e.to_string()))
}

/// The hottest reading over the limit, if any: (what, °C).
pub fn too_hot(h: &HwNow, gpu_limit: f64, cpu_limit: f64) -> Option<(String, f64)> {
    let g = h.gpus.iter().filter_map(|g| g.temp_c.map(|t| (g.name.clone(), t))).filter(|(_, t)| *t >= gpu_limit).max_by(|a, b| a.1.total_cmp(&b.1));
    let c = h.cpu_temp_c.map(|t| t as f64).filter(|t| *t >= cpu_limit).map(|t| ("CPU".to_string(), t));
    match (g, c) {
        (Some(g), Some(c)) => Some(if g.1 >= c.1 { g } else { c }),
        (g, c) => g.or(c),
    }
}

static LAST_HEAT: Mutex<i64> = Mutex::new(0);

/// Called every minute: records GPU load/temperature for the dashboard and warns when it's too hot.
pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    if db.setting_get("hw.heatWarn").ok().flatten().as_deref() == Some("0") {
        return;
    }
    let gpu_limit = db.setting_get("hw.gpuLimit").ok().flatten().and_then(|s| s.parse().ok()).unwrap_or(85.0);
    let cpu_limit = db.setting_get("hw.cpuLimit").ok().flatten().and_then(|s| s.parse().ok()).unwrap_or(95.0);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let h = sample();
        let ts = now_ms();
        for g in &h.gpus {
            if let Some(t) = g.temp_c {
                crate::metrics::gauge(ts, "gpu", &g.name, "hw.gpu_temp", t, "nvidia-smi");
            }
            if let Some(l) = g.load {
                crate::metrics::gauge(ts, "gpu", &g.name, "hw.gpu_load", l, "nvidia-smi");
            }
        }
        if let Some((what, t)) = too_hot(&h, gpu_limit, cpu_limit) {
            let mut last = LAST_HEAT.lock().unwrap_or_else(|e| e.into_inner());
            if ts - *last > 30 * 60_000 {
                *last = ts;
                crate::notify::push("heat", "Your computer is running hot", &format!("{what} is at {t:.0} °C. A local model may be working it hard: pause it or let it cool down."), None, None);
            }
        }
        drop(app);
    });
}

// ---------- benchmark ----------

pub const BENCH: &[(&str, &str)] = &[
    ("Quick answer", "In two sentences, explain what a hash table is."),
    ("Writing", "Write a friendly 80-word email inviting a colleague to a project kickoff on Friday at 10."),
    ("Code", "Write a Python function that returns the n-th Fibonacci number iteratively, with a short docstring."),
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchResult {
    pub task: String,
    pub ms: i64,
    pub tokens_per_sec: Option<f64>,
    pub ok: bool,
    pub preview: String,
}

/// Runs the benchmark tasks on one model (local or cloud) and records each as a run for AI status.
#[tauri::command]
pub async fn model_benchmark(app: AppHandle, provider_id: String, model: String) -> AppResult<Vec<BenchResult>> {
    let mut out = Vec::new();
    for (task, prompt) in BENCH {
        let start = Instant::now();
        let r = crate::gateway::one_shot(&app, "", &provider_id, &model, "Answer briefly.", prompt, false).await;
        let ms = start.elapsed().as_millis() as i64;
        let (ok, text, toks) = match &r {
            Ok((t, u)) => (true, t.clone(), u.output_tokens.map(|x| x as f64).unwrap_or(t.chars().count() as f64 / 4.0)),
            Err(e) => (false, e.to_string(), 0.0),
        };
        let tps = (ok && ms > 0).then(|| ((toks / (ms as f64 / 1000.0)) * 10.0).round() / 10.0);
        crate::scoring::record_quiet(
            &app.state::<Db>(),
            &crate::scoring::RunRecord {
                id: uuid::Uuid::new_v4().to_string(),
                provider_id: provider_id.clone(),
                model: model.clone(),
                mode: "benchmark".into(),
                latency_ms: ms,
                input_tokens: None,
                output_tokens: ok.then_some(toks as u64),
                cost_usd: None,
                ok,
                error: (!ok).then(|| text.clone()),
            },
        );
        out.push(BenchResult { task: (*task).into(), ms, tokens_per_sec: tps, ok, preview: text.chars().take(160).collect() });
    }
    Ok(out)
}

// ---------- best model per task ----------

/// (task, label, model-name pattern, router keywords). Fixed rules; your own results rank within them.
pub const TASKS: &[(&str, &str, &str, &[&str])] = &[
    ("quick", "Quick questions", "", &["what is", "who is", "define", "quick"]),
    ("coding", "Coding", "codex|sonnet|coder|code|gpt-5|claude|qwen|deepseek", &["code", "bug", "function", "python", "rust", "typescript", "error"]),
    ("writing", "Writing", "opus|sonnet|gpt-5|gemini|mistral|claude|grok", &["write", "email", "rewrite", "essay", "summar*"]),
    ("reasoning", "Thinking it through", "opus|o3|o4|reason|think|pro|r1|gpt-5", &["plan", "analyze", "compare", "why", "decide"]),
    ("private", "Private (stays on this PC)", "", &["private", "confidential"]),
];

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub task: String,
    pub label: String,
    pub provider_id: String,
    pub model: String,
    pub why: String,
}

#[derive(Debug, Clone)]
pub struct Stat {
    pub provider_id: String,
    pub model: String,
    pub runs: i64,
    pub fails: i64,
    pub ups: i64,
    pub downs: i64,
    pub tps: Option<f64>,
    pub local: bool,
}

/// Picks the best model for each task from your stats (pure, for tests).
pub fn pick_best(stats: &[Stat]) -> Vec<Pick> {
    let mut out = Vec::new();
    for (task, label, pattern, _) in TASKS {
        let re = (!pattern.is_empty()).then(|| regex::Regex::new(&format!("(?i){pattern}")).expect("pattern"));
        let pool: Vec<&Stat> = stats
            .iter()
            .filter(|s| s.runs >= 2 && s.fails * 2 < s.runs)
            .filter(|s| match *task {
                "private" => s.local,
                "quick" => true,
                _ => re.as_ref().is_some_and(|r| r.is_match(&s.model)),
            })
            .collect();
        let best = match *task {
            "quick" | "private" => pool.iter().max_by(|a, b| a.tps.unwrap_or(0.0).total_cmp(&b.tps.unwrap_or(0.0))),
            _ => pool.iter().max_by_key(|s| (s.ups - s.downs * 2, -(s.fails * 100 / s.runs.max(1)), s.runs)),
        };
        if let Some(s) = best {
            let why = match *task {
                "quick" | "private" => format!("fastest for you ({:.0} tok/s)", s.tps.unwrap_or(0.0)),
                _ => format!("{} 👍 · {} 👎 · {} of {} answers worked", s.ups, s.downs, s.runs - s.fails, s.runs),
            };
            out.push(Pick { task: (*task).into(), label: (*label).into(), provider_id: s.provider_id.clone(), model: s.model.clone(), why });
        }
    }
    out
}

#[tauri::command]
pub fn best_models(db: State<'_, Db>) -> AppResult<Vec<Pick>> {
    let since = now_ms() - 60 * 86_400_000;
    let stats: Vec<Stat> = db.with_conn(|c| {
        let mut st = c.prepare(
            "SELECT provider_id, model, COUNT(*), SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), SUM(CASE WHEN vote > 0 THEN 1 ELSE 0 END), SUM(CASE WHEN vote < 0 THEN 1 ELSE 0 END),
                    SUM(CASE WHEN ok = 1 AND output_tokens > 0 THEN output_tokens ELSE 0 END), SUM(CASE WHEN ok = 1 AND output_tokens > 0 THEN latency_ms ELSE 0 END)
             FROM model_runs WHERE created_at >= ?1 AND provider_id != 'mock' GROUP BY provider_id, model",
        )?;
        let v = st
            .query_map([since], |r| {
                let toks: i64 = r.get::<_, Option<i64>>(6)?.unwrap_or(0);
                let ms: i64 = r.get::<_, Option<i64>>(7)?.unwrap_or(0);
                let pid: String = r.get(0)?;
                Ok(Stat {
                    local: crate::providers::def(&pid).is_some_and(|d| d.kind == crate::providers::Kind::Local),
                    provider_id: pid,
                    model: r.get(1)?,
                    runs: r.get(2)?,
                    fails: r.get::<_, Option<i64>>(3)?.unwrap_or(0),
                    ups: r.get::<_, Option<i64>>(4)?.unwrap_or(0),
                    downs: r.get::<_, Option<i64>>(5)?.unwrap_or(0),
                    tps: (toks > 0 && ms > 0).then(|| toks as f64 / (ms as f64 / 1000.0)),
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(v)
    })?;
    Ok(pick_best(&stats))
}

/// Adds a Smart Router rule that sends this task's kind of message to the picked model.
#[tauri::command]
pub fn best_model_use(db: State<'_, Db>, task: String, provider_id: String, model: String) -> AppResult<()> {
    let (_, label, _, keywords) = TASKS.iter().find(|t| t.0 == task).ok_or_else(|| err("Unknown task."))?;
    let mut rules: Vec<Value> = db.setting_get("router.rules").ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let name = format!("Best for {label}");
    rules.retain(|r| r["name"].as_str() != Some(name.as_str()));
    rules.push(json!({ "name": name, "keywords": keywords, "target": format!("{provider_id}::{model}"), "enabled": true }));
    db.setting_set("router.rules", &serde_json::to_string(&rules).map_err(|e| err(e.to_string()))?)
}

// ---------- auto-update local models ----------

/// Once a week (setting `local.autoUpdate` = "1"): asks Ollama to pull every installed model again,
/// which downloads only what changed.
pub fn update_tick(app: &AppHandle) {
    let db = app.state::<Db>();
    if db.setting_get("local.autoUpdate").ok().flatten().as_deref() != Some("1") || crate::gateway::offline(&db) {
        return;
    }
    let last = db.setting_get("local.lastUpdate").ok().flatten().and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
    if now_ms() - last < 7 * 86_400_000 {
        return;
    }
    let _ = db.setting_set("local.lastUpdate", &now_ms().to_string());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = update_now(app).await;
    });
}

#[tauri::command]
pub async fn local_update_now(app: AppHandle) -> AppResult<usize> {
    update_now(app).await
}

async fn update_now(app: AppHandle) -> AppResult<usize> {
    let ep = {
        let db = app.state::<Db>();
        let d = crate::providers::def("ollama").ok_or_else(|| err("Ollama isn't available."))?;
        crate::gateway::endpoint(&db, d)
    };
    if !crate::providers::is_loopback(&ep) {
        return Err(err("Only an Ollama on this computer is updated."));
    }
    let v: Value = reqwest::Client::new().get(format!("{}/api/tags", ep.trim_end_matches('/'))).timeout(Duration::from_secs(10)).send().await.map_err(|_| err("Ollama isn't running."))?.json().await.map_err(|e| err(e.to_string()))?;
    let names: Vec<String> = v["models"].as_array().into_iter().flatten().filter_map(|m| m["name"].as_str().map(String::from)).filter(|n| !crate::providers::is_cloud_model_name(n)).collect();
    // 5.12 (CORE-22): Ollama takes one download at a time, so the models are pulled one after another in
    // the background (the call returns how many were queued), and the audit row says how many finished.
    let queued = names.len();
    tauri::async_runtime::spawn(async move {
        let done = pull_in_turn(&app, names).await;
        let _ = app.state::<Db>().audit("local.auto_update", &format!("{done} of {queued} models refreshed"));
    });
    Ok(queued)
}

/// Pulls each model after the previous download ends. Returns how many completed.
async fn pull_in_turn(app: &AppHandle, names: Vec<String>) -> usize {
    let busy = |s: &Option<String>| matches!(s.as_deref(), Some("starting" | "downloading"));
    let mut done = 0;
    for n in names {
        let mut waited = 0u64;
        let id = loop {
            match crate::local_center::local_download_start(app.clone(), "ollama".into(), n.clone()) {
                Ok(id) => break Some(id),
                // Another Ollama download is running (maybe the owner's own): wait for it, up to 12 hours.
                Err(e) if e.to_string().contains("active download") && waited < 12 * 3600 => {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    waited += 5;
                }
                Err(_) => break None,
            }
        };
        let Some(id) = id else { continue };
        while busy(&crate::local_center::download_status(&id)) {
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
        if crate::local_center::download_status(&id).as_deref() == Some("completed") {
            done += 1;
        }
    }
    done
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_nvidia_smi() {
        let g = parse_nvidia("NVIDIA GeForce RTX 4070, 37, 5120, 12282, 64\n\n");
        assert_eq!(g.len(), 1);
        assert_eq!(g[0], Gpu { name: "NVIDIA GeForce RTX 4070".into(), load: Some(37.0), mem_used_mb: Some(5120.0), mem_total_mb: Some(12282.0), temp_c: Some(64.0) });
        assert_eq!(parse_nvidia("X, [N/A], 1, 2, 50")[0].load, None);
    }

    #[test]
    fn heat_limits() {
        let h = HwNow { cpu_temp_c: Some(70.0), gpus: vec![Gpu { name: "G".into(), temp_c: Some(88.0), ..Default::default() }], ..Default::default() };
        assert_eq!(too_hot(&h, 85.0, 95.0), Some(("G".into(), 88.0)));
        assert_eq!(too_hot(&h, 90.0, 95.0), None);
        assert_eq!(too_hot(&h, 90.0, 60.0), Some(("CPU".into(), 70.0)));
    }

    #[test]
    fn picks_per_task() {
        let s = |p: &str, m: &str, runs, fails, ups, downs, tps: Option<f64>, local| Stat { provider_id: p.into(), model: m.into(), runs, fails, ups, downs, tps, local };
        let stats = vec![
            s("claude-cli", "sonnet", 20, 1, 5, 0, Some(60.0), false),
            s("codex-cli", "gpt-5-codex", 10, 0, 1, 1, Some(40.0), false),
            s("ollama", "qwen3:8b", 8, 0, 0, 0, Some(90.0), true),
            s("openai", "bad-model", 4, 3, 9, 0, Some(200.0), false),
        ];
        let p = pick_best(&stats);
        let get = |t: &str| p.iter().find(|x| x.task == t).map(|x| x.model.clone());
        assert_eq!(get("coding").as_deref(), Some("sonnet"));
        assert_eq!(get("quick").as_deref(), Some("qwen3:8b"), "failing models are left out");
        assert_eq!(get("private").as_deref(), Some("qwen3:8b"));
    }
}
