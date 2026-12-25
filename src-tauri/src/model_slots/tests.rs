//! Detection parsing (saved outputs from this PC), fit colors and the card plan, ranking with reasons,
//! presets, backup fallback, the weekly note, settings and what a switch writes.

use std::collections::BTreeMap;

use serde_json::json;

use super::Slot;
use super::adapter::{model_for, writes};
use super::board::{build, port_of};
use super::catalog::{Catalog, Model, Source, billions, discovered};
use super::detect::*;
use super::plan::{Place, VOICE_PRIORITY, fit_of, plan, promote};
use super::rank::{Measured, match_preset, rank};
use super::settings::{auto, merged, ollama_options, ModelSettings};
use super::state::State;
use super::switch::{report_failure, report_ok, rollback};
use super::testers::{color_png, picked, wav_check, wer};
use super::weekly::{better_notes, due, hub_note, WEEK_MS};

const WMI: &str = r#"{"Name":"AMD Radeon RX 6600","AdapterRAM":4293918720,"AdapterCompatibility":"Advanced Micro Devices, Inc.","DriverVersion":"32.0.21045.35002"}"#;
const LMS_JSON: &str = r#"[{"type":"llm","modelKey":"qwen3.5-4b","format":"gguf","displayName":"Qwen3.5 4B","sizeBytes":3383082464,"paramsString":"4B","vision":true,"maxContextLength":262144},{"type":"embedding","modelKey":"text-embedding-nomic-embed-text-v1.5","displayName":"Nomic Embed Text v1.5","sizeBytes":84106624}]"#;
const LMS_TABLE: &str = "\nYou have 2 models, taking up 3.47 GB of disk space.\n\nLLM           PARAMS    ARCH      SIZE       DEVICE            \nqwen3.5-4b    4B        qwen35    3.38 GB    Local     ✓ LOADED\n\nEMBEDDING                               PARAMS    ARCH          SIZE        DEVICE    \ntext-embedding-nomic-embed-text-v1.5              Nomic BERT    84.11 MB    Local     \n";

/// This PC: RX 6600 8 GB (Vulkan + HIP, no CUDA), 32 GB, 12 threads.
pub fn rx6600() -> System {
    System {
        gpu_name: "AMD Radeon RX 6600".into(),
        gpu_brand: "amd".into(),
        vram_mb: 8176,
        vram_used_mb: Some(600),
        ram_mb: 32_000,
        ram_free_mb: 20_000,
        cpu: "AMD Ryzen 5".into(),
        cores: 12,
        accel: Accel { vulkan: true, rocm: true, ..Default::default() },
        installed: parse_lms_json(LMS_JSON),
        omnex_installed: vec!["whisper-base-en".into(), "voice-kokoro".into()],
        ports_up: vec![8081, 8094, 8095],
        lmstudio_up: true,
        ..Default::default()
    }
}

fn m(id: &str) -> Model {
    Catalog::builtin().get(id).cloned().unwrap_or_else(|| panic!("{id} in catalog"))
}

#[test]
fn the_recommendations_file_is_versioned_and_complete() {
    let c = Catalog::builtin();
    assert!(c.version >= 1);
    for s in Slot::ALL {
        let d = c.defaults.get(&s).unwrap_or_else(|| panic!("default for {s:?}"));
        assert_eq!(c.get(&d.main).and_then(|m| m.slot), Some(s), "{s:?} main");
        assert_eq!(c.get(d.backup.as_ref().unwrap()).and_then(|m| m.slot), Some(s), "{s:?} backup");
        assert!(c.for_slot(s).count() >= 2, "{s:?} needs choices");
    }
    for x in &c.models {
        assert!(x.ratings.overall >= 1.0 && x.ratings.overall <= 10.0, "{}", x.id);
        assert!(!x.license.is_empty() && !x.note.is_empty(), "{}", x.id);
    }
    let ids: std::collections::BTreeSet<_> = c.models.iter().map(|m| &m.id).collect();
    assert_eq!(ids.len(), c.models.len(), "ids are unique");
    for want in ["parakeet-tdt-0.6b", "whisper-large-v3-turbo-q5", "distil-whisper-large-v3.5", "moonshine-base", "whisper-base-en", "lmstudio:qwen3.5-4b", "lmstudio:qwen3-30b-a3b", "lmstudio:qwen3-8b", "lmstudio:qwen3-1.7b", "ollama:qwen3:0.6b", "orpheus-clone", "kokoro-82m", "chatterbox", "sherpa-kws", "silero-vad-match", "kokoro-george"] {
        assert!(c.get(want).is_some(), "{want}");
    }
    assert!(super::catalog::parse(r#"{"models":[]}"#).is_err(), "a file without a version is refused");
}

#[test]
fn detection_reads_wmi_lms_lmstudio_and_ollama_outputs() {
    let w = parse_wmi_video(WMI);
    assert_eq!(w, vec![("AMD Radeon RX 6600".to_string(), None)], "4 GB+ cards read as unknown (WMI's 32-bit cap)");
    let w = parse_wmi_video(r#"[{"Name":"Microsoft Basic Display Adapter","AdapterRAM":0},{"Name":"Intel UHD 620","AdapterRAM":1073741824}]"#);
    assert_eq!(w, vec![("Intel UHD 620".to_string(), Some(1024))]);
    assert!(parse_wmi_video("garbage").is_empty());

    let l = parse_lms_json(LMS_JSON);
    assert_eq!(l.len(), 2);
    assert_eq!((l[0].key.as_str(), l[0].vision, l[0].kind.as_str()), ("qwen3.5-4b", true, "llm"));
    assert_eq!(l[1].kind, "embedding");

    let t = parse_lms_table(LMS_TABLE);
    assert_eq!(t.len(), 2);
    assert_eq!((t[0].key.as_str(), t[0].params.as_str(), t[0].loaded), ("qwen3.5-4b", "4B", true));
    assert_eq!(t[0].bytes, 3_380_000_000);
    assert_eq!((t[1].kind.as_str(), t[1].loaded, t[1].bytes), ("embedding", false, 84_110_000));

    let api = json!({"models":[{"type":"llm","key":"qwen3.5-4b","display_name":"Qwen3.5 4B","size_bytes":3383082464u64,"params_string":"4B","loaded_instances":[{"id":"qwen3.5-4b"}],"capabilities":{"vision":true}}]});
    let a = parse_lmstudio_api(&api);
    assert!(a[0].loaded && a[0].vision);

    let tags = json!({"models":[{"name":"qwen3:8b","size":5200000000u64,"details":{"parameter_size":"8.2B","families":["qwen3"]}},{"name":"gemma3:4b","size":3300000000u64,"details":{"families":["gemma3"]}},{"name":"nomic-embed-text","details":{"families":["nomic-bert"]}}]});
    let ps = json!({"models":[{"name":"qwen3:8b","size_vram":4000000000u64}]});
    let o = parse_ollama(&tags, &ps);
    assert_eq!(o[0].vram_bytes, Some(4_000_000_000));
    assert!(o[0].loaded && !o[0].vision);
    assert!(o[1].vision && o[1].kind == "vlm");
    assert_eq!(o[2].kind, "embedding");
    assert!(parse_ollama(&json!({"models":[]}), &json!(null)).is_empty());
}

#[test]
fn accelerators_and_card_numbers() {
    let files = ["vulkan-1.dll", "amdhip64_6.dll"];
    let a = accel_from(true, false, &|f| files.contains(&f));
    assert_eq!(a, Accel { vulkan: true, rocm: true, ..Default::default() });
    assert!(accel_from(false, true, &|_| false).metal);
    let mut s = System::default();
    gpu_into(&mut s, &crate::gpu::Reading::default(), &parse_wmi_video(WMI));
    assert_eq!((s.gpu_brand.as_str(), s.vram_mb), ("amd", 4096));
    assert!(!s.notes.is_empty(), "the 4 GB guess is explained");
    let reading = crate::gpu::Reading { gpus: vec![crate::gpu::Gpu { name: "AMD Radeon RX 6600".into(), brand: "amd".into(), total_mb: Some(8176.0), used_mb: Some(1200.0), ..Default::default() }], note: None };
    let mut s = System::default();
    gpu_into(&mut s, &reading, &[]);
    assert_eq!((s.vram_mb, s.vram_used_mb), (8176, Some(1200)));
    assert_eq!(others_mb(Some(5000), &[Loaded { what: "Orpheus".into(), vram_mb: 2600, model: Some("orpheus-clone".into()) }, Loaded { what: "game".into(), vram_mb: 900, model: None }]), 2400);
}

#[test]
fn the_card_plan_follows_priority_and_puts_the_rest_on_the_processor() {
    let sys = rx6600();
    let (orph, parakeet, qwen4, kokoro) = (m("orpheus-clone"), m("parakeet-tdt-0.6b"), m("lmstudio:qwen3.5-4b"), m("kokoro-george"));
    let picks = vec![(Slot::Speaking, &orph), (Slot::Hearing, &parakeet), (Slot::Thinking, &qwen4), (Slot::FastVoice, &kokoro)];
    let p = plan(&picks, &VOICE_PRIORITY, &sys, false);
    let row = |s| p.rows.iter().find(|r| r.slot == Some(s)).unwrap().clone();
    assert_eq!(row(Slot::Speaking).place, Place::Gpu, "Orpheus first on the card (it's already loaded there)");
    assert_eq!(row(Slot::Hearing).place, Place::Cpu, "Parakeet's card path needs CUDA; this AMD card can't");
    assert!(row(Slot::Hearing).reason.contains("can't run it"));
    assert_eq!(row(Slot::Thinking).place, Place::Gpu, "8 GB − 0.6 reserve − 2.6 Orpheus leaves room for the 4B");
    assert_eq!(row(Slot::FastVoice).place, Place::Cpu);
    assert!(p.summary.contains("Speaking"));
    // Something else on the card (a game, ComfyUI) shrinks the budget: Thinking then runs partly on the card.
    let busy = System { vram_used_mb: Some(3000), loaded: vec![Loaded { what: "Orpheus".into(), vram_mb: 2600, model: Some("orpheus-clone".into()) }], ..rx6600() };
    let p2 = plan(&picks, &VOICE_PRIORITY, &busy, false);
    assert_eq!(p2.others_mb, 400);
    assert_eq!(p2.budget_mb, 8176 - 600, "the reserve covers a little desktop use");
    let gamey = System { vram_used_mb: Some(4000), ..rx6600() };
    assert_eq!(plan(&picks, &VOICE_PRIORITY, &gamey, false).budget_mb, 8176 - 4200);
    // Giving Thinking the card first moves Speaking behind it.
    let first = promote(&VOICE_PRIORITY, Slot::Thinking);
    assert_eq!(first[0], Slot::Thinking);
    assert_eq!(first.len(), 7);
    let p3 = plan(&picks, &first, &sys, false);
    assert_eq!(p3.rows[0].slot, Some(Slot::Thinking));
    // Game mode: nothing on the card.
    let g = plan(&picks, &VOICE_PRIORITY, &sys, true);
    assert!(g.rows.iter().all(|r| r.place != Place::Gpu));
    assert!(g.summary.contains("Game mode"));
}

#[test]
fn fit_colors_green_yellow_red() {
    let sys = rx6600();
    let (orph, qwen4) = (m("orpheus-clone"), m("lmstudio:qwen3.5-4b"));
    let picks = vec![(Slot::Speaking, &orph), (Slot::Thinking, &qwen4)];
    let pr = VOICE_PRIORITY;
    let turbo = fit_of(&m("whisper-large-v3-turbo-q5"), Slot::Hearing, &picks, &pr, &sys, false);
    assert_eq!(turbo.color, "yellow", "turbo would push Thinking off the card");
    assert!(turbo.label.contains("moves Thinking off it"), "{}", turbo.label);
    assert_eq!(fit_of(&m("whisper-base-en"), Slot::Hearing, &picks, &pr, &sys, false).color, "green");
    assert_eq!(fit_of(&m("kokoro-82m"), Slot::Speaking, &picks, &pr, &sys, false).color, "green", "made for the processor");
    let big = fit_of(&m("lmstudio:qwen3-30b-a3b"), Slot::Thinking, &picks, &pr, &sys, false);
    assert_eq!(big.color, "yellow", "30B-A3B runs partly on the card from 32 GB");
    assert_eq!(big.place, Place::Partial);
    let small = System { ram_mb: 16_000, ..rx6600() };
    let red = fit_of(&m("lmstudio:qwen3-30b-a3b"), Slot::Thinking, &picks, &pr, &small, false);
    assert_eq!(red.color, "red", "too big for 16 GB");
    assert!(red.label.contains("Too big"));
    let fit = fit_of(&m("parakeet-tdt-0.6b"), Slot::Hearing, &picks, &pr, &sys, false);
    assert_eq!((fit.color.as_str(), fit.place), ("yellow", Place::Cpu));
}

#[test]
fn ranking_is_balanced_for_this_pc_with_a_reason_each() {
    let sys = rx6600();
    let c = Catalog::builtin();
    let st = State::fresh(&c);
    let b = build(&c, &sys, &st, vec![]);
    let hearing = &b.slots.iter().find(|s| s.slot == Some(Slot::Hearing)).unwrap().recs;
    assert!(hearing.iter().all(|r| !r.reason.is_empty()));
    assert!(hearing.windows(2).all(|w| w[0].score >= w[1].score), "best first");
    let think = &b.slots.iter().find(|s| s.slot == Some(Slot::Thinking)).unwrap().recs;
    assert!(think.iter().any(|r| r.current && r.model.id == "lmstudio:qwen3.5-4b"));
    assert!(think.iter().find(|r| r.model.id == "lmstudio:qwen3.5-4b").unwrap().reason.contains("already on this PC"));
    // A measured result replaces the estimate.
    let mut measured = BTreeMap::new();
    measured.insert("whisper-base-en".to_string(), Measured { ms: 123, score: 0.95, at: 1 });
    let all = super::board::models(&c, &sys);
    let picks = super::board::picks(&st, &all);
    let r = rank(Slot::Hearing, &all, &picks, &VOICE_PRIORITY, &sys, false, &measured);
    let base = r.iter().find(|r| r.model.id == "whisper-base-en").unwrap();
    assert!(base.measured && base.est_ms == 123 && base.reason.contains("measured here"));
    // On a PC without a card, everything is judged on the processor.
    let none = System { vram_mb: 0, accel: Accel::default(), ..rx6600() };
    let r2 = rank(Slot::Hearing, &all, &picks, &VOICE_PRIORITY, &none, false, &BTreeMap::new());
    let turbo = r2.iter().find(|r| r.model.id == "whisper-large-v3-turbo-q5").unwrap();
    assert!(turbo.est_ms > 1500 && turbo.reason.contains("processor"), "{turbo:?}");
}

#[test]
fn presets_builtin_and_owner_and_by_voice() {
    let sys = rx6600();
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    st.presets.push(super::rank::Preset { name: "Evening".into(), builtin: false, about: String::new(), picks: BTreeMap::new() });
    let b = build(&c, &sys, &st, vec![]);
    let names: Vec<&str> = b.presets.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, vec!["Balanced", "Fastest", "Best quality", "Gaming", "Evening"]);
    let fastest = &b.presets[1];
    assert_eq!(fastest.picks.get(&Slot::Thinking).map(String::as_str), Some("ollama:qwen3:0.6b"));
    let quality = &b.presets[2];
    assert_eq!(quality.picks.get(&Slot::Thinking).map(String::as_str), Some("lmstudio:qwen3-30b-a3b"), "30B-A3B runs here (yellow), so Best quality can pick it");
    let gaming = &b.presets[3];
    for (slot, id) in &gaming.picks {
        let mm = super::board::models(&c, &sys).into_iter().find(|m| &m.id == id).unwrap();
        assert!(mm.cpu, "{slot:?}: {id} must run on the processor");
    }
    for (said, want) in [("fast", "Fastest"), ("use the fastest preset", "Fastest"), ("best quality", "Best quality"), ("gaming mode", "Gaming"), ("balanced", "Balanced"), ("evening", "Evening"), ("my evening preset", "Evening")] {
        assert_eq!(match_preset(said, &b.presets).map(|p| p.name.as_str()), Some(want), "{said}");
    }
    assert!(match_preset("banana", &b.presets).is_none());
}

#[test]
fn the_backup_takes_over_only_when_the_main_fails() {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    let names = |id: &str| c.get(id).map(|m| m.name.clone()).unwrap_or_default();
    assert_eq!(st.active(Slot::Hearing).as_deref(), Some("parakeet-tdt-0.6b"));
    let (now, note) = report_failure(&mut st, Slot::Hearing, "no model files", &names).unwrap();
    assert_eq!(now, "whisper-base-en");
    assert!(note.contains("Hearing is using Whisper base.en because NVIDIA Parakeet TDT 0.6B v2 failed"));
    assert_eq!(st.active(Slot::Hearing).as_deref(), Some("whisper-base-en"));
    assert!(report_failure(&mut st, Slot::Hearing, "again", &names).is_none(), "both failed: no third model");
    assert!(st.pick(Slot::Hearing).note.unwrap().contains("both failed"));
    assert!(report_ok(&mut st, Slot::Hearing));
    assert_eq!(st.active(Slot::Hearing).as_deref(), Some("parakeet-tdt-0.6b"));
    st.auto.on_failure = false;
    assert!(report_failure(&mut st, Slot::Hearing, "x", &names).is_none(), "automatic switching off");
    // Rollback: the previous main is one click away; nothing earlier → a clear message.
    assert!(rollback(&mut st, Slot::Thinking).is_err());
    st.set_main(Slot::Thinking, "lmstudio:qwen3-8b");
    assert_eq!(st.pick(Slot::Thinking).previous.as_deref(), Some("lmstudio:qwen3.5-4b"));
    assert_eq!(rollback(&mut st, Slot::Thinking).unwrap(), "lmstudio:qwen3.5-4b");
    // Picking the backup as main swaps them.
    st.set_main(Slot::Speaking, "kokoro-82m");
    assert_eq!(st.pick(Slot::Speaking).backup.as_deref(), Some("orpheus-clone"));
}

#[test]
fn the_weekly_check_leaves_a_quiet_note_and_never_repeats_a_dismissed_one() {
    assert!(due(0, WEEK_MS));
    assert!(!due(WEEK_MS, WEEK_MS + 1000));
    let sys = rx6600();
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    st.picks.get_mut(&Slot::Hearing).unwrap().main = "whisper-base-en".into();
    let b = build(&c, &sys, &st, vec![]);
    let ranked = b.slots.iter().map(|s| (s.slot.unwrap(), s.recs.clone())).collect();
    let notes = better_notes(&ranked, &[], 5);
    let n = notes.iter().find(|n| n.slot == Some(Slot::Hearing)).expect("a better Hearing model");
    assert!(n.text.starts_with("A better Hearing model is available: ") && n.text.contains("% est."), "{}", n.text);
    let again = better_notes(&ranked, std::slice::from_ref(&n.id), 6);
    assert!(again.iter().all(|x| x.id != n.id));
    let known = vec!["whisper".to_string(), String::new()];
    let hub = hub_note(Slot::Hearing, &["openai/whisper-large-v3".into(), "nvidia/canary-1b-flash".into()], &known, &[], 7).unwrap();
    assert!(hub.text.contains("nvidia/canary-1b-flash") && hub.model.is_none());
}

#[test]
fn settings_are_chosen_per_task_and_pc_with_overrides() {
    let sys = rx6600();
    let q = m("lmstudio:qwen3.5-4b");
    let row = super::plan::Row { place: Place::Gpu, gpu_pct: 100, ..Default::default() };
    let a = auto(Slot::Thinking, &q, &row, &sys);
    assert_eq!((a.context, a.gpu_layers, a.threads, a.quant.as_deref()), (Some(8192), Some(-1), Some(4), Some("Q4_K_M")));
    let part = super::plan::Row { place: Place::Partial, gpu_pct: 30, ..Default::default() };
    let p = auto(Slot::Thinking, &m("lmstudio:qwen3-30b-a3b"), &part, &System { ram_mb: 8000, ..sys.clone() });
    assert_eq!((p.context, p.gpu_pct, p.gpu_layers, p.quant.as_deref()), (Some(4096), Some(30), None, Some("Q3_K_M")));
    let w = auto(Slot::Hearing, &m("whisper-base-en"), &super::plan::Row::default(), &sys);
    assert_eq!((w.context, w.threads), (None, Some(10)));
    let over = ModelSettings { context: Some(2048), quant: Some(" ".into()), ..Default::default() };
    let mm = merged(&a, &over);
    assert_eq!((mm.context, mm.quant.as_deref(), mm.gpu_layers), (Some(2048), Some("Q4_K_M"), Some(-1)));
    assert_eq!(ollama_options(&ModelSettings { context: Some(4096), gpu_layers: Some(0), threads: Some(6), ..Default::default() }), json!({"num_ctx":4096,"num_gpu":0,"num_thread":6}));
}

#[test]
fn a_switch_writes_the_voice_settings_voice_control_already_reads() {
    assert_eq!(writes(Slot::Thinking, &m("lmstudio:qwen3-8b")), vec![("device.voice.localModel", "lmstudio::qwen/qwen3-8b".to_string())]);
    assert_eq!(writes(Slot::Thinking, &m("ollama:qwen3:0.6b"))[0].1, "ollama::qwen3:0.6b");
    let k = writes(Slot::Speaking, &m("kokoro-82m"));
    assert_eq!(k, vec![("device.voice.speaking", "natural".to_string()), ("device.voice.naturalSid", "3".to_string())]);
    let o = writes(Slot::Speaking, &m("orpheus-clone"));
    assert_eq!(o[1], ("device.voice.serverUrl", "http://127.0.0.1:8095".to_string()));
    assert_eq!(o[2].1, "clone:omnex-justin");
    let g = writes(Slot::FastVoice, &m("kokoro-george"));
    assert_eq!(g, vec![("device.voice.fastQuick", "1".to_string()), ("device.voice.naturalSid", "26".to_string())]);
    assert!(writes(Slot::Hearing, &m("parakeet-tdt-0.6b")).is_empty(), "read through the adapter");
    let c = Catalog::builtin();
    let x = model_for("ollama:llava:7b:eyes", &c).unwrap();
    assert_eq!((x.slot, x.reference.as_str(), x.source), (Some(Slot::Eyes), "llava:7b", Source::Ollama));
    assert!(model_for("nothing", &c).is_none());
}

#[test]
fn adapter_reads_the_slot_and_eyes_waits_for_the_owner() {
    let db = crate::storage::Db::open_in_memory().unwrap();
    assert_eq!(super::adapter::current(&db, Slot::Hearing).unwrap().runtime, "sherpa-onnx");
    assert!(super::adapter::eyes_key(&db).is_none(), "untouched slots keep voice control's model for eyes");
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    st.set_main(Slot::Eyes, "ollama:gemma3:4b");
    super::state::save(&db, &st).unwrap();
    assert_eq!(super::adapter::eyes_key(&db).as_deref(), Some("ollama::gemma3:4b"));
    let changed = super::adapter::apply(&db, Slot::Thinking, &m("lmstudio:qwen3-8b")).unwrap();
    assert_eq!(changed, vec!["device.voice.localModel"]);
    assert!(super::adapter::apply(&db, Slot::Thinking, &m("lmstudio:qwen3-8b")).unwrap().is_empty(), "no change, no write");
}

#[test]
fn installed_models_lm_studio_and_ollama_report_are_candidates() {
    assert_eq!(billions("4B"), Some(4.0));
    assert_eq!(billions("30B-A3B"), Some(30.0));
    assert_eq!(billions("135M"), Some(0.135));
    let i = Installed { source: Source::Ollama, key: "llava:7b".into(), name: "llava:7b".into(), params: "7B".into(), bytes: 4_700_000_000, kind: "vlm".into(), vision: true, ..Default::default() };
    let d = discovered(&i);
    assert_eq!(d.len(), 2);
    assert_eq!(d[1].id, "ollama:llava:7b:eyes");
    assert!(d.iter().all(|m| m.discovered && m.installed && m.note.contains("estimated")));
    assert!(discovered(&Installed { kind: "embedding".into(), ..Default::default() }).is_empty());
    let sys = System { installed: vec![i], ..rx6600() };
    let all = super::board::models(&Catalog::builtin(), &sys);
    assert!(all.iter().any(|m| m.id == "ollama:llava:7b:eyes"));
    assert!(all.iter().find(|m| m.id == "orpheus-clone").unwrap().loaded, "its server answers on 8095");
    assert!(all.iter().find(|m| m.id == "kokoro-george").unwrap().installed);
    assert!(!all.iter().find(|m| m.id == "parakeet-tdt-0.6b").unwrap().installed);
    assert_eq!(port_of("http://127.0.0.1:8095"), Some(8095));
    assert_eq!(port_of("http://127.0.0.1:8081/inference"), Some(8081));
}

#[test]
fn quick_test_scoring_helpers() {
    assert_eq!(wer("open settings", "Open settings."), 0.0);
    assert!((wer("set a timer for five minutes", "set a timer for 5 minutes") - 1.0 / 6.0).abs() < 1e-6);
    assert_eq!(wer("", ""), 0.0);
    assert!(picked("<think>maybe open_app</think>open_page", "open_page"));
    assert!(!picked("<think>open_page</think>open_app", "open_page"));
    let png = color_png([255, 0, 0]);
    assert_eq!(&png[1..4], b"PNG");
    let wav = |secs: f32, amp: i16| {
        let samples: Vec<f32> = (0..(16000.0 * secs) as usize).map(|i| if amp == 0 { 0.0 } else { ((i as f32) * 0.05).sin() * amp as f32 / 32768.0 }).collect();
        crate::voice_tts::wav_bytes(&samples, 16000)
    };
    assert!(wav_check(&wav(1.5, 8000), "Opening your notes now.").is_ok());
    assert_eq!(wav_check(&wav(1.5, 0), "Opening your notes now.").unwrap_err(), "silent");
    assert!(wav_check(&wav(9.0, 8000), "Done.").is_err(), "far too long for one word");
    assert!(wav_check(b"nope", "x").is_err());
}

#[test]
fn game_mode_swaps_in_the_gaming_preset_only_when_allowed_and_puts_it_back() {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    let gaming: BTreeMap<Slot, String> = [(Slot::Speaking, "kokoro-82m".to_string()), (Slot::Hearing, "whisper-base-en".to_string()), (Slot::Thinking, "lmstudio:qwen3-1.7b".to_string())].into_iter().collect();
    let have = |id: &str| id != "lmstudio:qwen3-1.7b";
    assert!(st.game_swap(true, &gaming, &have).is_empty(), "off by default");
    st.auto.game_mode = true;
    let on = st.game_swap(true, &gaming, &have);
    assert_eq!(on, vec![Slot::Hearing, Slot::Speaking], "models not on this PC are skipped");
    assert_eq!(st.pick(Slot::Speaking).main, "kokoro-82m");
    assert!(st.game_swap(true, &gaming, &have).is_empty(), "once per game");
    let off = st.game_swap(false, &gaming, &have);
    assert_eq!(off.len(), 2);
    assert_eq!(st.pick(Slot::Speaking).main, "orpheus-clone");
    assert_eq!(st.pick(Slot::Hearing).main, "parakeet-tdt-0.6b");
    assert!(st.pick(Slot::Speaking).previous.is_none(), "Game mode doesn't touch the one-click-back model");
}

#[test]
fn the_thinking_slot_follows_a_switch_made_by_the_portable_brain() {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    assert!(!st.adopt_thinking("lmstudio::qwen3.5-4b"), "already the main");
    assert!(!st.adopt_thinking(""));
    assert!(!st.adopt_thinking("openai::gpt-5"), "cloud models aren't slot models");
    assert!(st.adopt_thinking("ollama::qwen3:8b"));
    assert_eq!(st.pick(Slot::Thinking).main, "ollama:qwen3:8b");
    assert_eq!(st.pick(Slot::Thinking).previous.as_deref(), Some("lmstudio:qwen3.5-4b"), "one click back");
    st.picks.get_mut(&Slot::Thinking).unwrap().on_backup = true;
    assert!(!st.adopt_thinking("lmstudio::qwen/qwen3-8b"), "while on the backup the setting is ours");
}
