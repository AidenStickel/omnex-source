//! Pure tests: specs, fit math (calibrated with the Dec 27 bench), picks on four kinds of PC, budget and drive,
//! the replace-asks-first rule, the online merge (mocked pages) and offline fallback, writes and monthly timing.

use std::collections::{BTreeMap, BTreeSet};

use super::Feature;
use super::curated::{Candidate, Curated, normalize_tag};
use super::fit;
use super::online::{self, Web};
use super::pick::{self, Inputs, Places, Plan};
use super::specs::{self, Drive, Specs};
use super::writes;

pub(super) fn drive(mount: &str, free_gb: u64) -> Drive {
    Drive { mount: mount.into(), free_mb: free_gb * 1000, total_mb: free_gb * 2000, removable: false }
}

/// The owner's PC (Dec 27): Ryzen 7 5800X, RX 6600 8 GB (Vulkan), 64 GB, the voice server holding 2.6 GB of the card.
pub(super) fn owner() -> Specs {
    Specs {
        cpu: "AMD Ryzen 7 5800X 8-Core Processor".into(),
        cores: 16,
        ram_mb: 65_459,
        gpu: "AMD Radeon RX 6600".into(),
        gpu_brand: "amd".into(),
        vram_mb: 8176,
        vram_others_mb: 3000,
        backend: "Vulkan".into(),
        os: "Windows 10 Home".into(),
        drives: vec![drive("C:\\", 8), drive("G:\\", 400), drive("N:\\", 200)],
        ollama_dir: "G:\\Apps\\Ollama\\models".into(),
        ollama_up: true,
        ollama_models: vec![("qwen4:35b-a3b".into(), 37000), ("qwen3:1.7b".into(), 1400), ("qwen3.5:9b".into(), 7600), ("qwen3:8b".into(), 5200), ("nomic-embed-text:latest".into(), 274)],
        ..Default::default()
    }
}

/// A 4 GB / 16 GB laptop.
pub(super) fn laptop() -> Specs {
    Specs { cpu: "Intel(R) Core(TM) i5-10300H".into(), cores: 8, ram_mb: 16_384, gpu: "NVIDIA GeForce GTX 1650".into(), gpu_brand: "nvidia".into(), vram_mb: 4096, vram_others_mb: 300, backend: "CUDA".into(), drives: vec![drive("C:\\", 120)], ollama_dir: "C:\\Users\\x\\.ollama\\models".into(), ollama_up: true, ..Default::default() }
}

/// A 24 GB card with 64 GB of DDR5.
pub(super) fn big() -> Specs {
    Specs { cpu: "AMD Ryzen 9 7950X 16-Core Processor".into(), cores: 32, ram_mb: 65_536, gpu: "NVIDIA GeForce RTX 4090".into(), gpu_brand: "nvidia".into(), vram_mb: 24_564, vram_others_mb: 500, backend: "CUDA".into(), drives: vec![drive("C:\\", 900), drive("D:\\", 1800)], ollama_dir: "D:\\ollama".into(), ollama_up: true, ..Default::default() }
}

/// An Apple M2 Pro with 32 GB of shared memory.
pub(super) fn mac() -> Specs {
    Specs { cpu: "Apple M2 Pro".into(), cores: 12, ram_mb: 32_768, gpu: "Apple M2 Pro".into(), gpu_brand: "apple".into(), unified: true, backend: "Metal".into(), drives: vec![drive("/", 300)], ollama_dir: "/Users/x/.ollama/models".into(), ollama_up: true, ..Default::default() }
}

fn cur() -> Curated {
    Curated::builtin()
}

fn alone(c: &Curated, s: &Specs, id: &str) -> f32 {
    let m = c.get(id).unwrap();
    fit::llm(m, s, fit::card_free_mb(s), None).tok_s.unwrap()
}

pub(super) struct World {
    pub specs: Specs,
    pub candidates: Vec<Candidate>,
    pub current: BTreeMap<Feature, String>,
    pub installed: BTreeSet<String>,
    pub measured: BTreeMap<String, f32>,
    pub off: BTreeSet<Feature>,
    pub budget_mb: u64,
    pub refs: BTreeMap<String, String>,
    pub exclude: BTreeSet<String>,
}

impl World {
    pub fn new(specs: Specs) -> World {
        let installed = specs.ollama_models.iter().map(|(t, _)| format!("ollama:{}", normalize_tag(t))).collect();
        World { specs, candidates: cur().models, current: BTreeMap::new(), installed, measured: BTreeMap::new(), off: BTreeSet::new(), budget_mb: 2_000_000, refs: BTreeMap::new(), exclude: BTreeSet::new() }
    }
    pub fn plan(&self) -> Plan {
        let d = specs::roomiest(&self.specs.drives).cloned().unwrap_or_default();
        let place = |folder: &str| {
            let dr = specs::drive_of(folder, &self.specs.drives).cloned().unwrap_or_else(|| d.clone());
            (folder.to_string(), dr.mount, dr.free_mb)
        };
        let omnex = format!("{}OmnexModels", d.mount);
        let library = format!("{}OmnexLibrary", d.mount);
        let inp = Inputs {
            specs: &self.specs,
            candidates: &self.candidates,
            current: &self.current,
            installed: &self.installed,
            measured: &self.measured,
            off: &self.off,
            budget_mb: self.budget_mb,
            drive: d.mount.clone(),
            places: Places { ollama: place(&self.specs.ollama_dir), omnex: place(&omnex), library: place(&library) },
            refs: &self.refs,
            exclude: &self.exclude,
        };
        pick::plan(&inp)
    }
}

pub(super) fn item(p: &Plan, f: Feature) -> &pick::Item {
    p.items.iter().find(|i| i.feature == Some(f)).unwrap()
}

fn pick_id(p: &Plan, f: Feature) -> String {
    item(p, f).pick.as_ref().map(|c| c.id.clone()).unwrap_or_default()
}

/// The owner's PC as it is today: what each feature uses now.
pub(super) fn owner_world() -> World {
    let mut w = World::new(owner());
    w.current.insert(Feature::Quick, "ollama:qwen3:1.7b".into());
    w.current.insert(Feature::Smart, "ollama:qwen4:35b-a3b".into());
    w.current.insert(Feature::Hearing, "slot:parakeet-tdt-0.6b".into());
    w.current.insert(Feature::Voice, "slot:orpheus-clone".into());
    w.current.insert(Feature::Vision, "lmstudio:qwen3.5-4b:eyes".into());
    w.current.insert(Feature::Embed, "ollama:nomic-embed-text".into());
    w.installed.extend(["slot:parakeet-tdt-0.6b".to_string(), "slot:orpheus-clone".into(), "slot:kokoro-82m".into(), "slot:whisper-base-en".into()]);
    w.budget_mb = 240_000;
    w
}

// ---------- curated list and specs ----------

#[test]
fn curated_list_parses_and_every_feature_has_candidates() {
    let c = cur();
    assert!(c.version >= 1);
    for f in Feature::ALL {
        assert!(c.models.iter().any(|m| m.serves(f)), "{} has no candidate", f.key());
    }
    for m in &c.models {
        assert!(!m.strengths.is_empty() && !m.weaknesses.is_empty() && !m.license.is_empty(), "{} needs strengths, weaknesses and a license", m.id);
        assert!(m.size_mb > 0, "{} has no size", m.id);
        if m.runtime == "ollama" {
            assert!(m.params_b > 0.0 && m.active_b > 0.0 && m.active_b <= m.params_b, "{} params", m.id);
        }
    }
    let ids: BTreeSet<&str> = c.models.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids.len(), c.models.len(), "duplicate ids");
    assert!(super::curated::parse("{\"version\":0}").is_err());
}

#[test]
fn slot_entries_match_the_model_slots_catalog() {
    let slots = crate::model_slots::catalog::Catalog::builtin();
    for m in cur().models.iter().filter(|m| m.runtime == "slot") {
        let s = slots.get(&m.reference).unwrap_or_else(|| panic!("{} isn't a model slot", m.reference));
        assert_eq!(s.size_mb, m.size_mb, "{} size", m.id);
    }
}

#[test]
fn spec_parsing() {
    assert_eq!(specs::parse_reg_value("\r\nHKEY_CURRENT_USER\\Environment\r\n    OLLAMA_MODELS    REG_SZ    G:\\Apps\\Ollama\\models\r\n"), Some("G:\\Apps\\Ollama\\models".into()));
    assert_eq!(specs::parse_reg_value("ERROR: The system was unable to find the specified registry key or value."), None);
    let tmp = std::env::temp_dir().join("omnex-onepress-home");
    assert_eq!(specs::ollama_dir(None, None, &tmp), tmp.join(".ollama").join("models"));
    assert_eq!(specs::ollama_dir(Some("D:\\o".into()), Some("    OLLAMA_MODELS    REG_SZ    G:\\x".into()), &tmp), std::path::PathBuf::from("D:\\o"));
    assert_eq!(specs::ollama_dir(Some(" ".into()), Some("    OLLAMA_MODELS    REG_EXPAND_SZ    G:\\x".into()), &tmp), std::path::PathBuf::from("G:\\x"));
    let d = vec![drive("C:\\", 8), drive("G:\\", 400), Drive { mount: "E:\\".into(), free_mb: 900_000, removable: true, ..Default::default() }];
    assert_eq!(specs::drive_of("g:\\Apps\\Ollama\\models", &d).unwrap().mount, "G:\\");
    assert_eq!(specs::roomiest(&d).unwrap().mount, "G:\\", "removable drives only when nothing else exists");
    let a = |cuda, vulkan, rocm, metal| crate::model_slots::detect::Accel { cuda, vulkan, rocm, metal };
    assert_eq!(specs::backend_of("amd", &a(false, true, false, false), false), "Vulkan");
    assert_eq!(specs::backend_of("amd", &a(false, true, true, false), false), "ROCm");
    assert_eq!(specs::backend_of("nvidia", &a(true, true, false, false), false), "CUDA");
    assert_eq!(specs::backend_of("apple", &a(false, false, false, true), true), "Metal");
    assert_eq!(specs::backend_of("", &a(false, false, false, false), false), "CPU only");
}

#[test]
fn specs_from_the_model_slots_reading() {
    use crate::model_slots::detect::{Installed, Loaded, System};
    let s = System {
        gpu_name: "AMD Radeon RX 6600".into(),
        gpu_brand: "amd".into(),
        vram_mb: 8176,
        vram_used_mb: Some(5500),
        ram_mb: 65_459,
        cpu: "AMD Ryzen 7 5800X".into(),
        cores: 16,
        accel: crate::model_slots::detect::Accel { vulkan: true, ..Default::default() },
        loaded: vec![Loaded { what: "qwen4 (Ollama)".into(), vram_mb: 2500, model: Some("ollama:qwen4:35b-a3b".into()) }, Loaded { what: "Orpheus".into(), vram_mb: 2600, model: Some("orpheus-clone".into()) }],
        installed: vec![Installed { source: crate::model_slots::catalog::Source::Ollama, key: "qwen3:1.7b".into(), bytes: 1_400_000_000, ..Default::default() }],
        ..Default::default()
    };
    let sp = specs::from_system(&s, vec![drive("G:\\", 400)], "Windows", "G:\\Apps\\Ollama\\models");
    assert_eq!(sp.backend, "Vulkan");
    assert_eq!(sp.vram_others_mb, 3000, "a loaded Ollama model makes room; the voice server doesn't");
    assert_eq!(sp.ollama_models, vec![("qwen3:1.7b".to_string(), 1400)]);
}

// ---------- fit math ----------

#[test]
fn fit_math_lands_near_the_measured_speeds_on_the_owners_pc() {
    let c = cur();
    let s = owner();
    assert_eq!(fit::card_free_mb(&s), 4976);
    for m in &c.measured {
        let est = alone(&c, &s, &format!("ollama:{}", m.model));
        match m.model.as_str() {
            "qwen4:35b-a3b" | "qwen3:1.7b" => assert!((est / m.tok_s - 1.0).abs() < 0.15, "{}: est {est} vs {}", m.model, m.tok_s),
            "qwen3.5:9b" => assert!((est / m.tok_s - 1.0).abs() < 0.25, "{}: est {est} vs {}", m.model, m.tok_s),
            // The one outlier: the estimate is optimistic, which is why the real test after install exists.
            _ => assert!(est >= m.tok_s && est < m.tok_s * 3.5, "{}: est {est} vs {}", m.model, m.tok_s),
        }
    }
}

#[test]
fn fit_text_says_how_it_fits() {
    let c = cur();
    let s = owner();
    let small = fit::llm(c.get("ollama:qwen3:1.7b").unwrap(), &s, fit::card_free_mb(&s), None);
    assert_eq!(small.place, "card");
    assert!(small.text.starts_with("Fits fully on your 8 GB card: ~13"), "{}", small.text);
    let moe = fit::llm(c.get("ollama:qwen4:35b-a3b").unwrap(), &s, fit::card_free_mb(&s), None);
    assert_eq!(moe.place, "split");
    assert!(moe.text.contains("Runs partly in RAM") && moe.text.contains("~14 tok/s"), "{}", moe.text);
    let huge = fit::llm(c.get("ollama:gpt-oss:120b").unwrap(), &s, fit::card_free_mb(&s), None);
    assert!(!huge.fits && huge.text.starts_with("Too big for this PC"));
    let measured = fit::llm(c.get("ollama:qwen3:8b").unwrap(), &s, fit::card_free_mb(&s), Some(5.2));
    assert_eq!(measured.tok_s, Some(5.2));
    assert!(measured.measured && measured.text.contains("measured here"));
    let m = mac();
    let shared = fit::llm(c.get("ollama:qwen3:8b").unwrap(), &m, fit::card_free_mb(&m), None);
    assert_eq!(shared.place, "shared");
    assert!(shared.text.contains("shared memory"), "{}", shared.text);
    let parakeet = fit::task(c.get("slot:parakeet-tdt-0.6b").unwrap(), &s, 0);
    assert_eq!((parakeet.place.as_str(), parakeet.ms), ("processor", Some(150)));
    assert_eq!(fit::card_bw(&Specs { gpu: "NVIDIA GeForce RTX 3060 Ti".into(), ..Default::default() }), 448.0);
    assert_eq!(fit::card_bw(&Specs { gpu: "Apple M1 Pro".into(), unified: true, ..Default::default() }), 200.0);
    assert_eq!(fit::card_bw(&Specs { gpu: "Mystery GPU".into(), vram_mb: 12_288, ..Default::default() }), 360.0);
}

// ---------- picks per PC ----------

#[test]
fn owners_pc_keeps_the_proven_brains_and_reuses_qwen4() {
    let p = owner_world().plan();
    let q = item(&p, Feature::Quick);
    assert_eq!((q.action.as_str(), pick_id(&p, Feature::Quick).as_str()), ("keep", "ollama:qwen3:1.7b"));
    assert_eq!((item(&p, Feature::Smart).action.as_str(), pick_id(&p, Feature::Smart).as_str()), ("keep", "ollama:qwen4:35b-a3b"));
    let smart_tok = item(&p, Feature::Smart).pick.as_ref().unwrap().fit.tok_s.unwrap();
    assert!((11.0..=16.0).contains(&smart_tok), "{smart_tok}");
    assert_eq!((item(&p, Feature::Coding).action.as_str(), pick_id(&p, Feature::Coding).as_str()), ("reuse", "ollama:qwen4:35b-a3b"));
    assert_eq!((item(&p, Feature::Vision).action.as_str(), pick_id(&p, Feature::Vision).as_str()), ("reuse", "ollama:qwen4:35b-a3b"));
    assert_eq!(item(&p, Feature::Hearing).action, "keep");
    assert_eq!(pick_id(&p, Feature::Voice), "slot:orpheus-clone", "the owner's voice copy already on the card stays");
    assert_eq!(item(&p, Feature::Embed).action, "keep");
    assert_eq!(item(&p, Feature::Image).action, "guide");
    assert_eq!(pick_id(&p, Feature::Image), "image:sdxl-turbo");
    assert_eq!(pick_id(&p, Feature::Knowledge), "library:wikipedia_en_all|maxi");
    assert_eq!(p.total_mb, 115_000, "only the Library downloads");
    assert!(p.items.iter().all(|i| i.enabled), "every feature ticked by default");
    assert!(p.card.contains("RX 6600") && p.card.contains("Vulkan"), "{}", p.card);
}

#[test]
fn laptop_gets_small_fast_models() {
    let mut w = World::new(laptop());
    w.budget_mb = 60_000;
    let p = w.plan();
    let quick = item(&p, Feature::Quick).pick.clone().unwrap();
    assert!(quick.size_mb <= 2500, "{}", quick.id);
    assert!(quick.fit.tok_s.unwrap() >= 40.0);
    let smart = item(&p, Feature::Smart).pick.clone().unwrap();
    assert!(smart.size_mb <= 9300, "{} is too big for 16 GB", smart.id);
    assert!(smart.fit.tok_s.unwrap() >= 5.0);
    assert!(p.items.iter().filter_map(|i| i.pick.as_ref()).all(|c| c.fit.fits));
    assert_ne!(pick_id(&p, Feature::Knowledge), "library:wikipedia_en_all|maxi", "115 GB doesn't fit a 60 GB budget");
    assert!(p.total_mb <= 60_000);
    assert_eq!(pick_id(&p, Feature::Image), "image:sd15", "a 4 GB card can still draw with SD 1.5");
}

#[test]
fn big_card_gets_the_smartest_models_fast() {
    let p = World::new(big()).plan();
    let smart = item(&p, Feature::Smart).pick.clone().unwrap();
    assert!(smart.quality >= 9.0 && smart.fit.tok_s.unwrap() >= 20.0, "{} {:?}", smart.id, smart.fit);
    let vision = item(&p, Feature::Vision).pick.clone().unwrap();
    assert!(vision.quality >= 8.5, "{}", vision.id);
    assert_eq!(item(&p, Feature::Image).pick.as_ref().unwrap().id, "image:z-image-turbo", "a 24 GB card draws with the best model");
}

#[test]
fn mac_unified_memory_picks_fit_shared_memory() {
    let p = World::new(mac()).plan();
    for f in [Feature::Quick, Feature::Smart, Feature::Coding] {
        let c = item(&p, f).pick.clone().unwrap();
        assert!(c.size_mb < 24_000, "{} too big for 32 GB shared", c.id);
        assert!(matches!(c.fit.place.as_str(), "shared" | "split"), "{} {}", c.id, c.fit.place);
    }
    assert!(p.card.contains("shared memory"), "{}", p.card);
    assert_eq!(item(&p, Feature::Hearing).pick.as_ref().unwrap().id, "slot:parakeet-tdt-0.6b");
}

// ---------- budget, drive, checklist ----------

#[test]
fn budget_and_drive_limit_the_downloads() {
    let mut w = World::new(laptop());
    w.budget_mb = 3_000;
    let p = w.plan();
    assert!(p.total_mb <= 3_000, "{}", p.total_mb);
    assert!(p.items.iter().any(|i| i.note.contains("doesn't fit the budget") || i.action == "skip"));
    // Free space: a nearly full drive leaves only small files.
    let mut w = World::new(laptop());
    w.specs.drives = vec![drive("C:\\", 6)];
    let p = w.plan();
    let ollama = p.dests.iter().find(|d| d.key == "ollama").unwrap();
    assert!(ollama.need_mb + pick::HEADROOM_MB <= 6000, "{:?}", ollama);
    assert!(p.dests.iter().all(|d| d.ok));
    assert_eq!(pick::default_budget(400_000), 240_000);
}

#[test]
fn unticked_features_download_nothing() {
    let mut w = World::new(laptop());
    let all = w.plan();
    w.off = [Feature::Knowledge, Feature::Smart].into_iter().collect();
    let some = w.plan();
    assert!(!item(&some, Feature::Knowledge).enabled && !item(&some, Feature::Smart).enabled);
    assert!(some.total_mb < all.total_mb);
    assert_eq!(some.total_mb, some.items.iter().filter(|i| i.enabled).map(|i| u64::from(i.download_mb)).sum::<u64>());
}

#[test]
fn replacing_a_model_only_offers_deletion() {
    let mut w = owner_world();
    // Smart brain on qwen3:8b today; qwen4 is clearly better and on this PC.
    w.current.insert(Feature::Smart, "ollama:qwen3:8b".into());
    w.refs.insert("argus.hardModel".into(), "qwen3:8b".into());
    w.refs.insert("argus.mind.localModel".into(), "qwen3:8b".into());
    let p = w.plan();
    assert_eq!(item(&p, Feature::Smart).action, "switch");
    assert_eq!(p.deletable.iter().map(|d| d.tag.as_str()).collect::<Vec<_>>(), vec!["qwen3:8b"]);
    // Something outside the plan still uses it (a router rule): never offered.
    w.refs.insert("router:My rule".into(), "qwen3:8b".into());
    assert!(w.plan().deletable.is_empty());
}

#[test]
fn a_failed_model_is_left_out_on_request() {
    let mut w = owner_world();
    w.current.clear();
    w.exclude.insert("ollama:qwen3:1.7b".into());
    let p = w.plan();
    assert_ne!(pick_id(&p, Feature::Quick), "ollama:qwen3:1.7b");
}

// ---------- online check ----------

struct Pages(BTreeMap<String, String>);

impl Web for Pages {
    async fn text(&self, url: &str) -> Option<String> {
        self.0.get(url).cloned()
    }
}

fn tag_html(family: &str, rows: &[(&str, &str, bool)]) -> String {
    rows.iter()
        .map(|(t, size, img)| format!("<a href=\"/library/{family}:{t}\" class=\"x\"><span>{family}:{t}</span><span> abc123</span> • {size} • 40K context window • <span>{} input • 1 week ago</span></a>", if *img { "Text, Image" } else { "Text" }))
        .collect()
}

#[tokio::test]
async fn online_check_merges_new_sizes_and_next_generations() {
    let c = cur();
    let mut pages = BTreeMap::new();
    pages.insert(format!("{}qwen3/tags", online::OLLAMA_TAGS), tag_html("qwen3", &[("1.7b", "1.4GB", false), ("8b-q8_0", "8.9GB", false), ("2b", "1.6GB", false)]));
    pages.insert(format!("{}qwen5/tags", online::OLLAMA_TAGS), tag_html("qwen5", &[("30b-a3b", "19GB", true)]));
    pages.insert(format!("{}?author=Qwen&sort=lastModified&limit=20", online::HF_MODELS), r#"[{"id":"Qwen/Qwen3.6-27B","lastModified":"2027-01-03T00:00:00.000Z"},{"id":"Qwen/Qwen2-7B","lastModified":"2027-01-03T00:00:00.000Z"}]"#.into());
    let (found, o) = online::check(&Pages(pages), &c, 1).await;
    let refs: Vec<&str> = found.iter().map(|f| f.reference.as_str()).collect();
    assert!(refs.contains(&"qwen3:2b"), "{refs:?}");
    assert!(!refs.contains(&"qwen3:1.7b"), "already curated");
    assert!(!refs.iter().any(|r| r.contains("q8_0")), "quantized variants are skipped");
    let next = found.iter().find(|f| f.reference == "qwen5:30b-a3b").expect("next generation found");
    assert!(next.discovered && next.vision && next.active_b == 3.0);
    assert!(next.quality_for(Feature::Smart) > c.get("ollama:qwen4:35b-a3b").unwrap().quality_for(Feature::Smart) - 1.0);
    assert_eq!(o.status, "partly");
    assert_eq!(o.notes.len(), 1, "{:?}", o.notes);
    assert!(o.notes[0].contains("Qwen3.6-27B"));
    let merged = online::merge(&c, &found);
    assert_eq!(merged.len(), c.models.len() + found.len());
    // The merged list feeds the picker: a new generation can win.
    let mut w = World::new(big());
    w.candidates = merged;
    let _ = w.plan();
}

#[tokio::test]
async fn offline_or_failing_check_falls_back_to_the_curated_list() {
    let c = cur();
    let (found, o) = online::check(&Pages(BTreeMap::new()), &c, 1).await;
    assert!(found.is_empty());
    assert_eq!(o.status, "failed");
    assert_eq!(online::merge(&c, &found).len(), c.models.len());
}

#[test]
fn ollama_tag_page_parsing() {
    let html = tag_html("gemma3", &[("27b", "17GB", true), ("270m", "292MB", false), ("latest", "3.3GB", true)]);
    let tags = online::parse_ollama_tags("gemma3", &html);
    assert_eq!(tags.len(), 2);
    assert_eq!((tags[0].tag.as_str(), tags[0].size_mb, tags[0].vision), ("27b", 17000, true));
    assert_eq!((tags[1].tag.as_str(), tags[1].size_mb, tags[1].vision), ("270m", 292, false));
    assert_eq!(online::params_of("35b-a3b"), Some((35.0, 3.0)));
    assert_eq!(online::params_of("e4b"), None);
}

// ---------- writes and monthly ----------

#[test]
fn settings_writes_per_feature() {
    let c = cur();
    let s = owner();
    let keys = |f: Feature, id: &str| writes::writes(f, c.get(id).unwrap(), &s).into_iter().map(|w| (w.kind, w.key, w.value)).collect::<Vec<_>>();
    assert_eq!(
        keys(Feature::Quick, "ollama:qwen3:1.7b"),
        vec![("setting".into(), "argus.quickModel".into(), "qwen3:1.7b".into()), ("setting".into(), "argus.mind.quickModel".into(), "ollama::qwen3:1.7b".into()), ("slot".into(), "thinking".into(), "ollama:qwen3:1.7b".into())]
    );
    let smart = keys(Feature::Smart, "ollama:qwen4:35b-a3b");
    assert!(smart.contains(&("setting".into(), "argus.hardModel".into(), "qwen4:35b-a3b".into())));
    assert!(smart.contains(&("setting".into(), "argus.mind.localModel".into(), "ollama::qwen4:35b-a3b".into())));
    assert!(smart.iter().any(|w| w.1 == "argus.handsModel"), "qwen4 sees pictures, so Hands uses it");
    assert!(!keys(Feature::Smart, "ollama:qwen3:30b").iter().any(|w| w.1 == "argus.handsModel"));
    assert_eq!(keys(Feature::Coding, "ollama:qwen3-coder:30b"), vec![("router".into(), "Best for Coding".into(), "ollama::qwen3-coder:30b".into())]);
    assert_eq!(keys(Feature::Vision, "ollama:qwen3-vl:8b"), vec![("slot".into(), "eyes".into(), "ollama:qwen3-vl:8b:eyes".into())]);
    assert_eq!(keys(Feature::Hearing, "slot:whisper-large-v3-turbo-q5")[1].2, "whisper");
    assert_eq!(keys(Feature::Hearing, "slot:parakeet-tdt-0.6b")[1].2, "parakeet");
    assert_eq!(keys(Feature::Voice, "slot:kokoro-82m"), vec![("slot".into(), "speaking".into(), "kokoro-82m".into())]);
    let embed = keys(Feature::Embed, "ollama:qwen3-embedding:0.6b");
    assert_eq!(embed[0], ("setting".into(), "kb.embedModel".into(), "qwen3-embedding:0.6b".into()));
    assert_eq!(embed[1].1, "device.voice.meaningModel", "no LM Studio nomic here, so the ladder moves to Ollama's");
    let with_lms = Specs { lmstudio_embed: true, ..owner() };
    assert_eq!(writes::writes(Feature::Embed, c.get("ollama:nomic-embed-text").unwrap(), &with_lms).len(), 1);
    assert!(keys(Feature::Knowledge, "library:wikipedia_en_all|nopic").is_empty());
    // The router rule keeps other rules.
    let rules = writes::router_with(Some(r#"[{"name":"Mine","keywords":["x"],"target":"ollama::a","enabled":true}]"#), "ollama::qwen3-coder:30b");
    assert_eq!(writes::router_target(Some(&rules)).as_deref(), Some("ollama::qwen3-coder:30b"));
    assert!(rules.contains("Mine"));
}

#[test]
fn current_models_from_settings() {
    let get = |k: &str| match k {
        "argus.quickModel" => Some("qwen3:4b".to_string()),
        "kb.embedModel" => Some(String::new()),
        _ => None,
    };
    let slot = |k: &str| match k {
        "hearing" => Some("parakeet-tdt-0.6b".to_string()),
        "eyes" => Some("ollama:gemma3:4b:eyes".to_string()),
        _ => None,
    };
    let m = writes::current_of(&get, &slot, Some("ollama::qwen3-coder:30b".into()), &["wikipedia_en_all_nopic_2026-05.zim".into(), "wikipedia_en_100_maxi_2026-01.zim".into()]);
    assert_eq!(m[&Feature::Quick], "ollama:qwen3:4b");
    assert_eq!(m[&Feature::Smart], "ollama:qwen4:35b-a3b", "the code's default");
    assert_eq!(m[&Feature::Embed], "ollama:nomic-embed-text");
    assert_eq!(m[&Feature::Hearing], "slot:parakeet-tdt-0.6b");
    assert_eq!(m[&Feature::Vision], "ollama:gemma3:4b");
    assert_eq!(m[&Feature::Coding], "ollama:qwen3-coder:30b");
    assert_eq!(m[&Feature::Knowledge], "library:wikipedia_en_all|nopic");
    assert_eq!(writes::library_id("notes.txt"), None);
}

#[test]
fn monthly_check_timing_and_notice() {
    use super::monthly;
    let now = 100 * monthly::MONTH_MS;
    assert!(monthly::due(true, false, now - monthly::MONTH_MS, 0, now));
    assert!(!monthly::due(true, false, now - monthly::MONTH_MS + 1, 0, now), "not before a month");
    assert!(!monthly::due(false, false, 0, 0, now), "off");
    assert!(!monthly::due(true, true, 0, 0, now), "offline");
    assert!(!monthly::due(true, false, 0, 1, now), "an answer is still waiting");
    // A better model now fits: the check offers it with how much better, and changes nothing.
    let mut w = owner_world();
    w.current.insert(Feature::Smart, "ollama:qwen3:8b".into());
    let ups = monthly::upgrades(&w.plan());
    let smart = ups.iter().find(|u| u.feature == Some(Feature::Smart)).expect("smart upgrade");
    assert_eq!(smart.to, "ollama:qwen4:35b-a3b");
    assert!(smart.better_pct > 10, "{}", smart.better_pct);
    let (title, body) = monthly::notice(&ups);
    assert!(title.contains("better local AI model"));
    assert!(body.contains("Nothing changes until you say yes"));
    // Nothing better: no notice.
    assert!(monthly::upgrades(&owner_world().plan()).iter().all(|u| u.feature != Some(Feature::Smart) && u.feature != Some(Feature::Quick)));
}

#[test]
fn settings_store_round_trip() {
    use super::store;
    let db = crate::storage::Db::open_in_memory().unwrap();
    assert_eq!(store::settings(&db), store::Settings::default());
    assert!(store::settings(&db).monthly, "monthly check on by default");
    let s = store::set_settings(&db, store::Settings { budget_gb: Some(0.2), drive: Some(" G:\\ ".into()), monthly: false }).unwrap();
    assert_eq!((s.budget_gb, s.drive.as_deref(), s.monthly), (None, Some("G:\\"), false));
    let s = store::set_settings(&db, store::Settings { budget_gb: Some(150.0), ..s }).unwrap();
    assert_eq!(s.budget_mb(), Some(153_600));
    assert_eq!(store::settings(&db), s);
    for i in 0..25 {
        store::record(&db, &store::Run { at: i, status: "done".into(), ..Default::default() }).unwrap();
    }
    let h = store::history(&db);
    assert_eq!(h.len(), store::HISTORY_MAX);
    assert_eq!(h[0].at, 24, "newest first");
    let t = super::logic::BrainTest { model: "qwen3:1.7b".into(), tok_s: 120.0, logic: 8, total: 10, ..Default::default() };
    store::remember_test(&db, "ollama:qwen3:1.7b", &t).unwrap();
    store::remember_test(&db, "ollama:broken", &super::logic::BrainTest { error: Some("x".into()), ..Default::default() }).unwrap();
    assert_eq!(store::measured(&db).len(), 1);
}

