//! Brain pack: ranking, size limits per context window, offline-only and EverBetter exclusion, the chat hook.

use std::collections::BTreeMap;

use super::pack::{self, Audience, Item, Part};
use super::*;
use crate::storage::Db;
use crate::voice_scan::store::{self, LearnedCommand, LearnedStore, StoredStep};

const DAY: i64 = 86_400_000;
const NOW: i64 = 1_000 * DAY;

fn it(part: Part, key: &str, text: &str, weight: f64, age_days: i64) -> Item {
    Item { part, kind: "memory".into(), key: key.into(), text: text.into(), weight, updated_at: NOW - age_days * DAY, local_only: false, project_id: None }
}

fn local() -> Audience {
    Audience::default()
}

fn cloud() -> Audience {
    Audience { cloud: true, project_id: None }
}

#[test]
fn ranking_weight_age_and_the_request() {
    let items = vec![it(Part::Memory, "a", "Owner likes tea", 2.0, 0), it(Part::Memory, "b", "Owner's dog is Biscuit", 4.0, 0), it(Part::Memory, "c", "Old fact about printers", 4.0, 3_000)];
    let p = pack::build(&items, &local(), 4_000, "", NOW);
    assert_eq!(p.included, vec!["b", "c", "a"], "weight first; a very old item fades but keeps half its weight");
    // A request that mentions an item lifts it to the top (keyword retrieval).
    let p = pack::build(&items, &local(), 4_000, "what kind of tea should I buy", NOW);
    assert_eq!(p.included[0], "a");
    // The same input always gives the same pack.
    assert_eq!(pack::build(&items, &local(), 4_000, "", NOW), pack::build(&items, &local(), 4_000, "", NOW));
}

#[test]
fn budget_follows_the_context_window() {
    assert_eq!(pack::budget_for(0), 1_024, "unknown window");
    assert_eq!(pack::budget_for(1_000), 256, "floor");
    assert_eq!(pack::budget_for(8_192), 1_024);
    assert_eq!(pack::budget_for(32_768), 4_000, "32K / 8 is over the ceiling");
    assert_eq!(pack::budget_for(1_000_000), 4_000, "ceiling");
    let items: Vec<Item> = (0..400).map(|n| it(Part::ALL[n % 4], &format!("k{n:03}"), &format!("Fact number {n} about something the owner said once, kept for later."), 1.0 + (n % 7) as f64, n as i64)).collect();
    let mut last = 0;
    for window in [2_048u64, 8_192, 32_768, 131_072] {
        let budget = pack::budget_for(window);
        let p = pack::build(&items, &local(), budget, "", NOW);
        assert!(p.tokens <= budget, "{window}: {} tokens > budget {budget}", p.tokens);
        assert!(p.included.len() >= last, "a bigger window never sends less");
        assert!(p.left_out > 0 && p.text.contains("more items are kept"), "the rest is retrievable");
        assert_eq!(p.per_part.len(), 4, "every part gets its best item first");
        last = p.included.len();
    }
    let tiny = pack::build(&items, &local(), 10, "", NOW);
    assert!(tiny.included.is_empty() && tiny.text.is_empty(), "nothing fits: no pack at all");
}

#[test]
fn cloud_never_gets_local_only_or_other_projects() {
    let mut secret = it(Part::Memory, "s", "Home-only secret", 5.0, 0);
    secret.local_only = true;
    let mut other = it(Part::Memory, "o", "Other project's fact", 5.0, 0);
    other.project_id = Some("p2".into());
    let items = vec![secret, other, it(Part::Memory, "g", "Global fact", 1.0, 0)];
    assert_eq!(pack::build(&items, &cloud(), 4_000, "", NOW).included, vec!["g"]);
    assert_eq!(pack::build(&items, &local(), 4_000, "", NOW).included, vec!["s", "g"]);
    let in_p2 = Audience { cloud: false, project_id: Some("p2".into()) };
    assert_eq!(pack::build(&items, &in_p2, 4_000, "", NOW).included.len(), 3);
}

#[test]
fn everbetter_is_dropped_even_if_it_slips_into_the_list() {
    let items = vec![it(Part::Memory, "e", "Ever Better clinic login steps", 9.0, 0), it(Part::Skills, "e2", "ever-better EHR notes", 9.0, 0), it(Part::Memory, "ok", "Whatever works", 1.0, 0)];
    assert_eq!(pack::build(&items, &local(), 4_000, "", NOW).included, vec!["ok"]);
}

fn seed() -> (Db, String) {
    let db = Db::open_in_memory().unwrap();
    let off = db.project_create("Taxes").unwrap();
    db.with_conn(|c| Ok(c.execute("UPDATE projects SET offline_only = 1 WHERE id = ?1", [&off.id])?)).unwrap();
    let eb = db.project_create("EverBetter work").unwrap();
    db.memory_upsert(None, None, "fact", "The owner's dog is named Biscuit.", "all", None).unwrap();
    db.memory_upsert(None, None, "note", "Only home models may know the safe code.", "local", None).unwrap();
    db.memory_upsert(None, None, "note", "Never send this.", "off", None).unwrap();
    db.memory_upsert(None, Some(&off.id), "decision", "Taxes go to the accountant in March.", "all", None).unwrap();
    db.memory_upsert(None, Some(&eb.id), "fact", "Clinic schedule detail.", "all", None).unwrap();
    db.memory_upsert(None, None, "fact", "Patient list lives in EverBetter.", "all", None).unwrap();
    db.setting_set("profile.aboutYou", "I build Omnex.").unwrap();
    db.setting_set("device.voice.fixes", r#"[{"heard":"open spot a fly","meant":"open spotify"}]"#).unwrap();
    db.setting_set("router.rules", r#"[{"name":"Code","keywords":["rust"],"target":"ollama::qwen","enabled":true}]"#).unwrap();
    db.with_conn(|c| {
        store::ready(c)?;
        let step = StoredStep { action: "open_app".into(), args: BTreeMap::new() };
        let cmd = |p: &str| LearnedCommand { phrase: p.into(), kind: "app".into(), steps: vec![step.clone()], targets: vec![], source: "scan".into(), on: true, extra: BTreeMap::new() };
        store::save_all(c, &LearnedStore { v: 1, commands: vec![cmd("open godot"), cmd("open everbetter portal")], ..Default::default() })?;
        Ok(())
    })
    .unwrap();
    (db, off.id)
}

#[test]
fn collect_reads_every_part_and_skips_off_and_everbetter() {
    let (db, off) = seed();
    let items = collect::collect(&db).unwrap();
    let text = |k: &str| items.iter().find(|i| i.text.contains(k)).cloned();
    assert!(text("Biscuit").is_some_and(|i| i.part == Part::Memory && !i.local_only));
    assert!(text("safe code").is_some_and(|i| i.local_only), "memories set to local stay local");
    assert!(text("accountant").is_some_and(|i| i.local_only && i.project_id.as_deref() == Some(off.as_str())), "offline-only project memories are local only");
    assert!(text("Never send").is_none(), "memories set to off are never in the brain");
    assert!(text("Clinic").is_none() && text("Patient list").is_none(), "EverBetter projects and memories are skipped");
    assert!(text("open godot").is_some_and(|i| i.part == Part::Voice));
    assert!(text("portal").is_none(), "EverBetter voice commands are skipped");
    assert!(text("spot a fly").is_some_and(|i| i.kind == "voice-fix"), "voice fixes are carried");
    assert!(text("I build Omnex").is_some_and(|i| i.part == Part::Behavior));
    assert!(text("Router rule").is_some_and(|i| i.part == Part::Behavior));
    let sizes = pack::sizes(&items);
    assert!(sizes["memory"].0 >= 3 && sizes["voice"].0 == 2 && sizes["behavior"].0 == 2, "{sizes:?}");
    // For a cloud model, the pack has none of the local-only items.
    let p = pack_for(&db, 32_768, true, None, "", &Default::default()).unwrap();
    assert!(p.text.contains("Biscuit") && !p.text.contains("safe code") && !p.text.contains("accountant"), "{}", p.text);
    let p = pack_for(&db, 32_768, false, Some(off.clone()), "", &Default::default()).unwrap();
    assert!(p.text.contains("safe code") && p.text.contains("accountant"));
}

#[test]
fn chats_get_only_what_the_system_prompt_lacks() {
    let (db, off) = seed();
    let m = switch::ModelRef { provider_id: "openai".into(), model: "gpt".into() };
    let chat = db.conversation_create("openai", "gpt").unwrap();
    let block = chat_block(&db, &chat.id, Kind::Cloud, &m, 128_000, "open godot").unwrap();
    assert!(block.contains("open godot") && block.contains("spot a fly"), "{block}");
    assert!(!block.contains("Biscuit") && !block.contains("I build Omnex"), "memories and About you are already in the system prompt");
    assert!(!block.contains("Router rule"), "router rules aren't for chats");
    // Temporary chats, the switch off, and cloud models in offline-only projects get nothing.
    let temp = db.conversation_create_opts("default", "openai", "gpt", true).unwrap();
    assert!(chat_block(&db, &temp.id, Kind::Cloud, &m, 128_000, "").is_none());
    let in_off = db.conversation_create_in(&off, "openai", "gpt").unwrap();
    assert!(chat_block(&db, &in_off.id, Kind::Cloud, &m, 128_000, "").is_none());
    assert!(chat_block(&db, &in_off.id, Kind::Local, &m, 128_000, "").is_some(), "home models still get it there");
    db.setting_set("device.brain.inChats", "0").unwrap();
    assert!(chat_block(&db, &chat.id, Kind::Cloud, &m, 128_000, "").is_none());
    db.setting_set("device.brain.inChats", "1").unwrap();
    // A model tuned to "strict" gets its tuned wording.
    db.with_conn(|c| Ok(state_put(c, &format!("tune:{}", m.key()), r#"{"settings":{"thinking":"off"},"style":"strict"}"#)?)).unwrap();
    assert!(chat_block(&db, &chat.id, Kind::Cloud, &m, 128_000, "").unwrap().contains("Follow the requested answer format"));
    // An empty brain adds nothing to a chat.
    let empty = Db::open_in_memory().unwrap();
    let c2 = empty.conversation_create("openai", "gpt").unwrap();
    assert!(chat_block(&empty, &c2.id, Kind::Cloud, &m, 128_000, "").is_none());
}
