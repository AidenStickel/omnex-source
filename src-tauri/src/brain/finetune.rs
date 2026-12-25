//! Fine-tuning a local model on the owner's own approved work (owner's answer 2, second half).
//!
//! - Training pairs come only from: chat answers the owner gave a thumbs up, voice commands that worked,
//!   and voice fixes. Never temporary chats, never EverBetter, never anything the privacy firewall flags,
//!   and never offline-only projects when the data is meant for a cloud GPU.
//! - Pairs are deduplicated (same request = one pair, the newest answer wins) and written as chat JSONL
//!   (the format Unsloth, Axolotl and most trainers read) and as plain text for llama.cpp's trainer.
//! - Omnex offers this once it has been used a while (`offer`). It never trains by itself.
//! - Whether this PC can train is decided from measured facts (`feasibility`); when it can't, the export
//!   carries a written handoff for a bigger GPU or a cloud the owner picks.

use std::collections::HashSet;
use std::path::PathBuf;

use rusqlite::Connection;
use serde::Serialize;
use serde_json::{json, Value};

use super::pack::everbetter;
use crate::error::AppResult;

/// Pairs needed before Omnex offers a fine-tune.
pub const MIN_PAIRS: usize = 200;
/// Days of use before Omnex offers one.
pub const MIN_DAYS: i64 = 14;
/// Longer pairs are left out (they rarely teach style and they blow up memory when training).
pub const MAX_PAIR_CHARS: usize = 8_000;
pub const SYSTEM: &str = "You are Omnex, the owner's assistant on their own computer. Answer the way the owner likes.";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Source {
    /// "chat", "voice" or "fix".
    pub kind: String,
    pub prompt: String,
    pub answer: String,
    /// Project name and chat title (checked for EverBetter).
    pub place: String,
    pub offline: bool,
    pub temporary: bool,
    pub at: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dest {
    /// Training on this computer: offline-only projects may be used.
    Local,
    /// Training on a cloud GPU: offline-only projects stay out.
    Cloud,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Pair {
    pub kind: String,
    pub prompt: String,
    pub answer: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Skipped {
    pub everbetter: usize,
    pub offline: usize,
    pub temporary: usize,
    pub sensitive: usize,
    pub duplicate: usize,
    pub empty: usize,
    pub too_long: usize,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Dataset {
    pub pairs: Vec<Pair>,
    pub skipped: Skipped,
}

fn norm(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Filters and deduplicates the sources into training pairs (oldest first).
pub fn build(mut sources: Vec<Source>, dest: Dest) -> Dataset {
    let mut ds = Dataset::default();
    sources.sort_by_key(|s| std::cmp::Reverse(s.at));
    let mut seen: HashSet<String> = HashSet::new();
    let mut keep: Vec<(i64, Pair)> = Vec::new();
    for s in sources {
        let (p, a) = (s.prompt.trim(), s.answer.trim());
        if p.is_empty() || a.is_empty() {
            ds.skipped.empty += 1;
        } else if s.temporary {
            ds.skipped.temporary += 1;
        } else if [p, a, s.place.as_str()].iter().any(|t| everbetter(t)) {
            ds.skipped.everbetter += 1;
        } else if s.offline && dest == Dest::Cloud {
            ds.skipped.offline += 1;
        } else if !crate::firewall::scan(p).is_empty() || !crate::firewall::scan(a).is_empty() {
            ds.skipped.sensitive += 1;
        } else if p.chars().count() + a.chars().count() > MAX_PAIR_CHARS {
            ds.skipped.too_long += 1;
        } else if !seen.insert(norm(p)) {
            ds.skipped.duplicate += 1;
        } else {
            keep.push((s.at, Pair { kind: s.kind, prompt: p.to_string(), answer: a.to_string() }));
        }
    }
    keep.sort_by_key(|(at, _)| *at);
    ds.pairs = keep.into_iter().map(|(_, p)| p).collect();
    ds
}

/// Chat JSONL: one {"messages": [system, user, assistant]} per line.
pub fn jsonl(ds: &Dataset) -> String {
    ds.pairs
        .iter()
        .map(|p| json!({"messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": p.prompt}, {"role": "assistant", "content": p.answer}]}).to_string() + "\n")
        .collect()
}

/// Plain text for llama.cpp's trainer, one exchange per block.
pub fn plain(ds: &Dataset) -> String {
    ds.pairs.iter().map(|p| format!("### User:\n{}\n### Assistant:\n{}\n\n", p.prompt, p.answer)).collect()
}

/// Whether to offer a fine-tune now.
pub fn offer(pairs: usize, first_used: Option<i64>, now: i64) -> bool {
    pairs >= MIN_PAIRS && first_used.is_some_and(|f| now - f >= MIN_DAYS * 86_400_000)
}

// ---------- reading the sources ----------

/// Approved chat answers, working voice commands and voice fixes.
pub fn sources(c: &Connection) -> AppResult<Vec<Source>> {
    let mut out = Vec::new();
    let mut st = c.prepare(
        "SELECT a.content, a.created_at, COALESCE(conv.title, ''), COALESCE(p.name, ''), COALESCE(p.offline_only, 0), conv.temporary,
            (SELECT u.content FROM messages u WHERE u.conversation_id = a.conversation_id AND u.role = 'user' AND u.created_at <= a.created_at
             ORDER BY u.created_at DESC LIMIT 1)
         FROM messages a JOIN model_runs r ON r.id = a.id JOIN conversations conv ON conv.id = a.conversation_id
         LEFT JOIN projects p ON p.id = conv.project_id
         WHERE a.role = 'assistant' AND r.vote = 1",
    )?;
    let rows = st.query_map([], |r| {
        Ok(Source {
            kind: "chat".into(),
            answer: r.get(0)?,
            at: r.get(1)?,
            place: format!("{} {}", r.get::<_, String>(3)?, r.get::<_, String>(2)?),
            offline: r.get::<_, i64>(4)? != 0,
            temporary: r.get::<_, i64>(5)? != 0,
            prompt: r.get::<_, Option<String>>(6)?.unwrap_or_default(),
        })
    })?;
    out.extend(rows.collect::<Result<Vec<_>, _>>()?);
    if super::collect::table_exists(c, "voice_history") {
        let mut st = c.prepare("SELECT at, heard, plan FROM voice_history WHERE ok = 1")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?;
        for row in rows {
            let (at, heard, plan) = row?;
            let plan: Vec<String> = serde_json::from_str(&plan).unwrap_or_default();
            if !plan.is_empty() {
                out.push(Source { kind: "voice".into(), prompt: heard, answer: json!({ "actions": plan }).to_string(), at, ..Default::default() });
            }
        }
    }
    for f in super::collect::fixes(c)? {
        let s = |keys: &[&str]| keys.iter().find_map(|k| f.get(*k).and_then(Value::as_str)).unwrap_or("").to_string();
        let (heard, meant) = (s(&["heard", "from", "wrong", "said"]), s(&["meant", "to", "right", "fixed", "correct", "command"]));
        if !heard.is_empty() && !meant.is_empty() {
            out.push(Source { kind: "fix".into(), prompt: heard, answer: meant, at: f.get("at").and_then(Value::as_i64).unwrap_or(0), ..Default::default() });
        }
    }
    Ok(out)
}

// ---------- can this PC train? ----------

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    pub gpu: String,
    /// "nvidia", "amd", "intel", "apple" or "other".
    pub brand: String,
    pub vram_mb: u64,
    pub ram_mb: u64,
    pub cuda: bool,
    pub rocm: bool,
    /// llama.cpp's trainer (llama-finetune), when it is on this PC.
    pub trainer: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Feasibility {
    pub local: bool,
    pub verdict: String,
    pub steps: Vec<String>,
}

const HANDOFF: &[&str] = &[
    "Export the training data (Brain → Fine-tune → Export). Pick \"For a cloud GPU\" unless you train on this PC.",
    "On a computer or cloud GPU you choose (NVIDIA, 16 GB or more), train a LoRA with Unsloth or Axolotl on train.jsonl, using the same base model you run at home.",
    "Convert the LoRA to GGUF with llama.cpp's convert_lora_to_gguf.py.",
    "Copy the .gguf file to this PC and load it with the base model (LM Studio, or llama-server --lora). Then use Brain → Switch with tests to check it beats the model in use.",
];

/// What this PC can do, from measured facts only.
pub fn feasibility(h: &Hardware) -> Feasibility {
    let steps = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    if let Some(t) = &h.trainer
        && h.ram_mb >= 16_384
    {
        return Feasibility {
            local: true,
            verdict: format!("llama.cpp's trainer is on this PC ({t}). A small model (about 1.5B or less) can train here on the CPU and graphics card; expect hours."),
            steps: steps(&["Export the training data with \"Only on this PC\".", "Run llama-finetune on train.txt with a small base model.", "Load the result, then use Switch with tests."]),
        };
    }
    let verdict = match h.brand.as_str() {
        "nvidia" if h.cuda && h.vram_mb >= 8_000 => format!("This {} can train a LoRA for small models with Unsloth, which you'd install yourself. Omnex doesn't install training tools.", h.gpu),
        "amd" if !h.rocm => format!(
            "Not practical on this PC. The common LoRA tools need NVIDIA CUDA or AMD ROCm. ROCm isn't installed, and on Windows it doesn't officially support the {}. llama.cpp's trainer isn't installed either.",
            if h.gpu.is_empty() { "graphics card".to_string() } else { h.gpu.clone() }
        ),
        _ if h.vram_mb > 0 && h.vram_mb < 12_000 => format!("Not practical on this PC: {} MB of graphics memory is too little for LoRA training of useful models.", h.vram_mb),
        _ => "Training tools weren't found on this PC.".to_string(),
    };
    Feasibility { local: false, verdict, steps: steps(HANDOFF) }
}

/// The README written next to the exported data.
pub fn handoff(ds: &Dataset, f: &Feasibility, dest: Dest) -> String {
    let mut s = format!(
        "Omnex fine-tune data\n====================\n\n{} training pairs ({}).\nFiles: train.jsonl (chat format for Unsloth, Axolotl and most trainers) and train.txt (plain text for llama.cpp's llama-finetune).\n\nThis PC: {}\n\nSteps:\n",
        ds.pairs.len(),
        if dest == Dest::Cloud { "safe for a cloud GPU: offline-only projects left out" } else { "only for this PC: includes offline-only projects" },
        f.verdict
    );
    for (n, step) in f.steps.iter().enumerate() {
        s.push_str(&format!("{}. {step}\n", n + 1));
    }
    s.push_str("\nLeft out: EverBetter work, temporary chats and anything the privacy firewall flagged. Never upload this data anywhere you don't trust.\n");
    s
}

fn on_path(name: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|v| std::env::split_paths(&v).map(|d| d.join(name)).find(|p| p.is_file()))
}

/// Measures this PC. `trainer_setting` is a path the owner gave (device.brain.trainer).
pub fn detect(trainer_setting: Option<String>) -> Hardware {
    let r = crate::gpu::read();
    let main = r.main();
    let ram_mb = sysinfo::System::new().ok().map(|mut s| {
        s.refresh_memory();
        s.total_memory() / (1024 * 1024)
    });
    let exe = if cfg!(windows) { "llama-finetune.exe" } else { "llama-finetune" };
    let trainer = trainer_setting.map(PathBuf::from).filter(|p| p.is_file()).or_else(|| on_path(exe)).map(|p| p.display().to_string());
    let rocm = std::env::var_os("HIP_PATH").is_some() || std::path::Path::new("C:/Program Files/AMD/ROCm").is_dir() || std::path::Path::new("/opt/rocm").is_dir();
    let brand = main.map(|g| g.brand.clone()).unwrap_or_default();
    Hardware {
        gpu: main.map(|g| g.name.clone()).unwrap_or_default(),
        cuda: brand == "nvidia" && on_path(if cfg!(windows) { "nvidia-smi.exe" } else { "nvidia-smi" }).is_some(),
        brand,
        vram_mb: main.and_then(|g| g.total_mb).unwrap_or(0.0) as u64,
        ram_mb: ram_mb.unwrap_or(0),
        rocm,
        trainer,
    }
}
