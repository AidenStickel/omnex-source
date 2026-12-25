//! Live check (run by hand): the brain pack reaches LM Studio's qwen3.5-4b and the answer uses a fact
//! only the brain knows. `cargo test brain::tests_live -- --ignored`

use super::*;
use crate::evals::{self, Check, Question, Wire, WireKind};
use crate::storage::Db;

#[test]
#[ignore = "needs LM Studio on 127.0.0.1:1234 with qwen3.5-4b loaded"]
fn the_pack_reaches_lm_studio_and_the_answer_uses_a_remembered_fact() {
    let db = Db::open_in_memory().unwrap();
    db.memory_upsert(None, None, "fact", "The owner's dog is named Pickleberry.", "all", None).unwrap();
    db.setting_set("device.voice.fixes", r#"[{"heard":"open spot a fly","meant":"open spotify"}]"#).unwrap();
    let tune = switch::Tune { settings: evals::Settings { thinking: "off".into(), temperature: Some(0.0), max_tokens: 64 }, style: "strict".into() };
    let pack = pack_for(&db, 8_192, false, None, "dog name", &tune).unwrap();
    assert!(pack.text.contains("Pickleberry"));
    let q = Question { id: "live".into(), group: "facts".into(), prompt: format!("{}\n\n---\n\nWhat is my dog's name? Answer with the name only.", tune.wrap(&pack.text)), check: Check::Match { all: vec!["pickleberry".into()], none: vec![] }, tools: vec![], builtin: true };
    let body = evals::request_body(WireKind::OpenAi, "qwen3.5-4b", &tune.settings, &q);
    assert_eq!(body["reasoning_effort"], "none");
    let wire = Wire { kind: WireKind::OpenAi, base: "http://127.0.0.1:1234/v1".into(), key: None };
    let a = tauri::async_runtime::block_on(evals::ask(&reqwest::Client::new(), &wire, "qwen3.5-4b", &tune.settings, &q, std::time::Duration::from_secs(120))).expect("LM Studio answered");
    println!("pack: {} tokens; answer: {:?}", pack.tokens, a.text);
    assert!(evals::grade_check(&q, &a, &evals::Sandbox::none()).pass, "answer: {}", a.text);
}

/// What `finetune::detect` measures on this PC (printed, for the report).
#[test]
#[ignore = "reads this PC's hardware"]
fn measure_this_pc_for_fine_tuning() {
    let hw = finetune::detect(None);
    let f = finetune::feasibility(&hw);
    println!("{hw:?}\n{f:?}");
    assert!(hw.ram_mb > 0);
}
