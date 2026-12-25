//! Fine-tune data: filters, dedupe, format, the offer, and the honest "can this PC train" answer. No real
//! training runs in tests.

use super::finetune::*;
use crate::storage::Db;

fn src(kind: &str, prompt: &str, answer: &str, at: i64) -> Source {
    Source { kind: kind.into(), prompt: prompt.into(), answer: answer.into(), at, ..Default::default() }
}

#[test]
fn filters_dedupe_and_order() {
    let mut offline = src("chat", "Plan my tax folder", "Use three folders.", 5);
    offline.offline = true;
    let mut temp = src("chat", "Temporary question", "Answer", 6);
    temp.temporary = true;
    let mut eb_place = src("chat", "Summarize this", "Summary.", 7);
    eb_place.place = "Ever Better work chat".into();
    let sources = vec![
        src("chat", "How do I center a div?", "Use flexbox.", 1),
        src("chat", "how do I   center a DIV?", "Use grid.", 9), // same request, newer answer wins
        src("voice", "open spotify", r#"{"actions":["open_app spotify"]}"#, 2),
        src("fix", "open spot a fly", "open spotify", 3),
        src("chat", "", "No question", 4),
        offline.clone(),
        temp,
        eb_place,
        src("chat", "Notes on EverBetter patients", "x", 8),
        src("chat", "My password: hunter22", "Saved.", 10),
        src("chat", "Write a long story", &"word ".repeat(2_000), 11),
    ];
    let ds = build(sources.clone(), Dest::Cloud);
    let prompts: Vec<&str> = ds.pairs.iter().map(|p| p.prompt.as_str()).collect();
    assert_eq!(prompts, vec!["open spotify", "open spot a fly", "how do I   center a DIV?"], "oldest first; the duplicate keeps its newest answer");
    assert_eq!(ds.pairs[2].answer, "Use grid.");
    let s = &ds.skipped;
    assert_eq!((s.duplicate, s.empty, s.offline, s.temporary, s.everbetter, s.sensitive, s.too_long), (1, 1, 1, 1, 2, 1, 1), "{s:?}");
    // Training on this PC may use offline-only projects.
    let local = build(sources, Dest::Local);
    assert!(local.pairs.iter().any(|p| p.prompt == "Plan my tax folder"));
}

#[test]
fn jsonl_and_plain_formats() {
    let ds = build(vec![src("chat", "Hi \"there\"", "Hello.\nBye.", 1)], Dest::Cloud);
    let line = jsonl(&ds);
    assert!(line.ends_with('\n') && line.lines().count() == 1);
    let v: serde_json::Value = serde_json::from_str(line.trim()).unwrap();
    let roles: Vec<&str> = v["messages"].as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
    assert_eq!(roles, vec!["system", "user", "assistant"]);
    assert_eq!(v["messages"][1]["content"], "Hi \"there\"");
    assert_eq!(plain(&ds), "### User:\nHi \"there\"\n### Assistant:\nHello.\nBye.\n\n");
}

#[test]
fn the_offer_waits_for_enough_use() {
    let day = 86_400_000;
    assert!(!offer(MIN_PAIRS - 1, Some(0), 100 * day));
    assert!(!offer(MIN_PAIRS, Some(90 * day), 100 * day), "used less than two weeks");
    assert!(!offer(MIN_PAIRS, None, 100 * day));
    assert!(offer(MIN_PAIRS, Some(0), 100 * day));
}

#[test]
fn feasibility_is_decided_from_measured_facts() {
    // This PC as measured on 2026-12-24: RX 6600 8 GB, 32 GB RAM, no ROCm, no CUDA, no llama-finetune.
    let here = Hardware { gpu: "AMD Radeon RX 6600".into(), brand: "amd".into(), vram_mb: 8_192, ram_mb: 32_694, cuda: false, rocm: false, trainer: None };
    let f = feasibility(&here);
    assert!(!f.local && f.verdict.contains("Not practical") && f.verdict.contains("RX 6600"), "{}", f.verdict);
    assert!(f.steps.iter().any(|s| s.contains("cloud GPU")) && f.steps.iter().any(|s| s.contains("convert_lora_to_gguf")));
    let with_trainer = Hardware { trainer: Some("C:/llama/llama-finetune.exe".into()), ..here.clone() };
    assert!(feasibility(&with_trainer).local, "llama.cpp's trainer makes small local training possible");
    let low_ram = Hardware { ram_mb: 8_000, ..with_trainer };
    assert!(!feasibility(&low_ram).local);
    let nvidia = Hardware { gpu: "RTX 4070".into(), brand: "nvidia".into(), vram_mb: 12_282, cuda: true, ..here };
    let f = feasibility(&nvidia);
    assert!(!f.local && f.verdict.contains("Unsloth"), "Omnex never installs training tools by itself");
    let ds = build(vec![src("chat", "q", "a", 1)], Dest::Cloud);
    let readme = handoff(&ds, &feasibility(&Hardware::default()), Dest::Cloud);
    assert!(readme.contains("1 training pairs") && readme.contains("offline-only projects left out") && readme.contains("EverBetter"));
}

#[test]
fn sources_come_from_approved_chats_voice_and_fixes() {
    let db = Db::open_in_memory().unwrap();
    let chat = db.conversation_create("ollama", "qwen").unwrap();
    let temp = db.conversation_create_opts("default", "ollama", "qwen", true).unwrap();
    db.with_conn(|c| {
        let msg = |id: &str, conv: &str, role: &str, text: &str, at: i64| c.execute("INSERT INTO messages (id, conversation_id, role, content, status, created_at) VALUES (?1, ?2, ?3, ?4, 'complete', ?5)", rusqlite::params![id, conv, role, text, at]);
        msg("u1", &chat.id, "user", "Best pizza dough?", 1)?;
        msg("a1", &chat.id, "assistant", "Use 65% water.", 2)?;
        msg("u2", &chat.id, "user", "And sauce?", 3)?;
        msg("a2", &chat.id, "assistant", "Crushed tomatoes.", 4)?;
        msg("u3", &temp.id, "user", "Secret temp", 5)?;
        msg("a3", &temp.id, "assistant", "Temp answer", 6)?;
        let run = |id: &str, vote: i64| c.execute("INSERT INTO model_runs (id, provider_id, model, mode, latency_ms, ok, vote, created_at, updated_at) VALUES (?1, 'ollama', 'qwen', 'chat', 1, 1, ?2, 1, 1)", rusqlite::params![id, vote]);
        run("a1", 1)?;
        run("a2", -1)?;
        run("a3", 1)?;
        crate::voice_scan::store::ready(c)?;
        c.execute("INSERT INTO voice_history (at, heard, ok, plan) VALUES (7, 'open spotify', 1, '[\"open_app spotify\"]')", [])?;
        c.execute("INSERT INTO voice_history (at, heard, ok, plan) VALUES (8, 'garbled', 0, '[]')", [])?;
        c.execute("INSERT INTO settings (key, value, updated_at) VALUES ('device.voice.fixes', '[{\"heard\":\"open spot a fly\",\"meant\":\"open spotify\",\"at\":9}]', 1)", [])?;
        Ok(())
    })
    .unwrap();
    let all = db.with_conn(|c| sources(c)).unwrap();
    let ds = build(all, Dest::Cloud);
    let got: Vec<(&str, &str)> = ds.pairs.iter().map(|p| (p.kind.as_str(), p.prompt.as_str())).collect();
    assert_eq!(got, vec![("chat", "Best pizza dough?"), ("voice", "open spotify"), ("fix", "open spot a fly")], "thumbs-down and failed commands are left out");
    assert_eq!(ds.skipped.temporary, 1);
}
