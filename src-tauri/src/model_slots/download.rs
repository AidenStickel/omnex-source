//! A model the owner picks but doesn't have: ask (size + destination), download with progress and time
//! left, check it (Omnex checks the official SHA-256; LM Studio and Ollama check their own downloads),
//! run the quick task test on this PC, then switch. The flow is generic over the fetcher and tester, so
//! the tests drive it with fakes; fetch.rs has the real fetchers.

use serde::{Deserialize, Serialize};

use super::Slot;
use super::catalog::{Model, Source};
use super::state::State;
use super::switch::{SwitchReport, Tester, switch_with};
use crate::installs::downloads::{Item, Place, VFile};
use crate::voice_tts::{Bundle, BundleFile};

/// What the owner is asked before anything is downloaded.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Offer {
    pub model: String,
    pub name: String,
    pub size_mb: u32,
    pub source: String,
    pub dest: String,
    pub free_mb: u64,
    pub enough_space: bool,
    pub question: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    #[default]
    Downloading,
    Checking,
    Testing,
    Done,
    Failed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Job {
    pub id: String,
    pub slot: Option<Slot>,
    pub model: String,
    pub stage: Stage,
    pub pct: f32,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub eta_s: Option<u32>,
    pub line: String,
    pub report: Option<SwitchReport>,
}

/// How a download finished: checked against the official checksum (or by the runtime).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Fetched {
    pub verified: bool,
    pub note: String,
}

pub(crate) trait Fetcher {
    /// Downloads the model; `on(done, total)` reports progress in bytes.
    async fn fetch(&self, m: &Model, on: &(dyn Fn(u64, u64) + Sync)) -> Result<Fetched, String>;
}

/// Seconds left from the bytes so far and the time taken (None until there is a rate).
pub fn eta(done: u64, total: u64, elapsed_ms: u64) -> Option<u32> {
    if done == 0 || elapsed_ms == 0 || total <= done {
        return if total > 0 && total <= done { Some(0) } else { None };
    }
    let rate = done as f64 / elapsed_ms as f64;
    Some(((total - done) as f64 / rate / 1000.0).ceil() as u32)
}

/// Where the source puts it, as the owner sees it.
pub fn offer(m: &Model, dest: &str, free_mb: u64) -> Offer {
    let source = match m.source {
        Source::Omnex => "a verified download (official SHA-256)",
        Source::Lmstudio => "LM Studio",
        Source::Ollama => "Ollama",
        Source::Huggingface => "Hugging Face",
    };
    let enough = free_mb == 0 || free_mb > u64::from(m.size_mb) * 12 / 10 + 500;
    let size = if m.size_mb >= 1000 { format!("{:.1} GB", m.size_mb as f32 / 1000.0) } else { format!("{} MB", m.size_mb) };
    let question = format!(
        "Download {} ({size}) through {source} to {dest}? Omnex then runs a quick test on this PC and switches if it passes.{}",
        m.name,
        if enough { "" } else { " There may not be enough free space there." }
    );
    Offer { model: m.id.clone(), name: m.name.clone(), size_mb: m.size_mb, source: source.into(), dest: dest.into(), free_mb, enough_space: enough, question }
}

/// Download → check → test → switch. `update` sees every step (the real one keeps it for the UI).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn run<F: Fetcher, T: Tester>(job: Job, state: &mut State, from: Option<&Model>, m: &Model, fetcher: &F, tester: &T, now: &(dyn Fn() -> i64 + Sync), update: &(dyn Fn(&Job) + Sync)) -> Job {
    let slot = job.slot.unwrap_or(Slot::Thinking);
    let started = now();
    let mut j = Job { stage: Stage::Downloading, line: format!("Downloading {}…", m.name), ..job };
    update(&j);
    let base = j.clone();
    let progress = |done: u64, total: u64| {
        let pct = if total > 0 { (done as f64 / total as f64 * 100.0) as f32 } else { 0.0 };
        let elapsed = (now() - started).max(0) as u64;
        let eta_s = eta(done, total, elapsed);
        update(&Job { pct, done_bytes: done, total_bytes: total, eta_s, line: format!("Downloaded {} of {} MB", done / 1_000_000, total / 1_000_000), ..base.clone() });
    };
    let fetched = fetcher.fetch(m, &progress).await;
    let fail = |mut j: Job, line: String| {
        j.stage = Stage::Failed;
        j.line = line;
        update(&j);
        j
    };
    let f = match fetched {
        Ok(f) => f,
        Err(e) => return fail(j, format!("The download didn't finish: {e}")),
    };
    j.stage = Stage::Checking;
    j.pct = 100.0;
    j.eta_s = Some(0);
    if !f.verified {
        return fail(j, format!("{} didn't match the official file, so it was deleted.", m.name));
    }
    j.line = if f.note.is_empty() { "Checked against the official SHA-256.".into() } else { f.note };
    update(&j);
    j.stage = Stage::Testing;
    j.line = format!("Testing {} on this PC…", m.name);
    update(&j);
    let have = Model { installed: true, ..m.clone() };
    let report = switch_with(state, slot, from, &have, tester, false, now()).await;
    j.stage = if report.applied || report.needs_confirm { Stage::Done } else { Stage::Failed };
    j.line = report.message.clone();
    j.report = Some(report);
    update(&j);
    j
}

// ---------- Omnex's verified downloads (official URLs, sizes and SHA-256 from the listings) ----------

pub(crate) const PARAKEET: Bundle = Bundle {
    id: "parakeet-tdt-0.6b",
    folder: "speech-models",
    size_mb: 700,
    file: BundleFile {
        name: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2",
        sha256: "381a776f53fb80ae6153984e6327a65802b43bcc58f1e157a1a3dddcf7fe327c",
        size: 482_424_263,
    },
};

pub(crate) const MOONSHINE: Bundle = Bundle {
    id: "moonshine-base",
    folder: "speech-models",
    size_mb: 200,
    file: BundleFile {
        name: "sherpa-onnx-moonshine-base-en-quantized-2026-02-27.tar.bz2",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-moonshine-base-en-quantized-2026-02-27.tar.bz2",
        sha256: "43232c1d13013d37317163baec3135bd771a186a4356f28c889bab453bb0e891",
        size: 111_266_225,
    },
};

pub(crate) const BUNDLES: [&Bundle; 2] = [&PARAKEET, &MOONSHINE];

pub(crate) const FILES: &[Item] = &[
    Item {
        id: "whisper-large-v3-turbo-q5",
        folder: "whisper.cpp",
        sub: "models",
        size_mb: 580,
        place: Place::File,
        files: &[VFile {
            name: "ggml-large-v3-turbo-q5_0.bin",
            url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
            sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
            size: 574_041_195,
        }],
        windows_only: false,
        marks: &["ggml-large-v3-turbo-q5_0.bin"],
        exact: false,
    },
    Item {
        id: "distil-whisper-large-v3.5",
        folder: "whisper.cpp",
        sub: "models",
        size_mb: 1530,
        place: Place::File,
        files: &[VFile {
            name: "ggml-distil-large-v3.5.bin",
            url: "https://huggingface.co/distil-whisper/distil-large-v3.5-ggml/resolve/main/ggml-model.bin",
            sha256: "ec2498919b498c5f6b00041adb45650124b3cd9f26f545fffa8f5d11c28dcf26",
            size: 1_519_521_155,
        }],
        windows_only: false,
        marks: &["ggml-distil-large-v3.5.bin"],
        exact: false,
    },
];

pub(crate) fn bundle(id: &str) -> Option<&'static Bundle> {
    BUNDLES.into_iter().find(|b| b.id == id)
}

pub(crate) fn file_item(id: &str) -> Option<&'static Item> {
    FILES.iter().find(|i| i.id == id)
}

/// The folder a tarball unpacks to: its name without ".tar.bz2".
pub fn unpacked_dir(b: &Bundle) -> &'static str {
    b.file.name.trim_end_matches(".tar.bz2")
}
