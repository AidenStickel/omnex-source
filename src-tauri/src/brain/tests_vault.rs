//! The encrypted brain file: round trip, wrong password, changed file, and what an import merges.

use std::collections::BTreeMap;

use super::vault::{self, Envelope};
use super::*;
use crate::storage::Db;
use crate::voice_scan::store::{self, LearnedCommand, LearnedStore, StoredStep};

const PW: &str = "correct horse battery";

fn sealed() -> (Vec<u8>, Vec<u8>) {
    let plain = br#"{"memories":[{"content":"dog is Biscuit"}]}"#.to_vec();
    (vault::seal(&plain, PW).unwrap(), plain)
}

#[test]
fn round_trip_wrong_password_and_tampering() {
    let (file, plain) = sealed();
    assert!(!String::from_utf8_lossy(&file).contains("Biscuit"), "the file is encrypted");
    assert_eq!(vault::open(&file, PW).unwrap(), plain);
    // Wrong password.
    let e = vault::open(&file, "correct horse battery!").unwrap_err().to_string();
    assert!(e.contains("password is wrong"), "{e}");
    // A changed body, salt, nonce or header field fails the same way.
    let env: Envelope = serde_json::from_slice(&file).unwrap();
    let flip = |f: &dyn Fn(&mut Envelope)| {
        let mut e2 = env.clone();
        f(&mut e2);
        vault::open(&serde_json::to_vec(&e2).unwrap(), PW)
    };
    let mut body = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, &env.data).unwrap();
    body[3] ^= 1;
    let body = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, body);
    assert!(flip(&|e| e.data = body.clone()).is_err(), "changed ciphertext");
    assert!(flip(&|e| e.salt = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, [7u8; 16])).is_err(), "changed salt");
    assert!(flip(&|e| e.m_kib += 1).is_err(), "a changed header is caught by the associated data");
    assert!(flip(&|e| e.m_kib = 8).unwrap_err().to_string().contains("aren't allowed"), "weak key settings are refused before any work");
    assert!(flip(&|e| e.m_kib = 4_000_000).is_err(), "huge key settings are refused");
    assert!(flip(&|e| e.version = 99).unwrap_err().to_string().contains("newer Omnex"));
    assert!(flip(&|e| e.format = "zip".into()).is_err());
    assert!(vault::open(b"not json", PW).is_err());
    assert!(vault::seal(b"x", "short").is_err(), "passwords need 8 characters");
    // Two exports of the same brain differ (fresh salt and nonce).
    assert_ne!(vault::seal(&plain, PW).unwrap(), file);
}

fn learned(phrases: &[(&str, bool, bool)]) -> LearnedStore {
    let step = StoredStep { action: "open_app".into(), args: BTreeMap::new() };
    LearnedStore {
        v: 1,
        commands: phrases
            .iter()
            .map(|(p, on, target)| LearnedCommand { phrase: p.to_string(), kind: "app".into(), steps: vec![step.clone()], targets: if *target { vec!["t1".into()] } else { vec![] }, source: "scan".into(), on: *on, extra: BTreeMap::new() })
            .collect(),
        ..Default::default()
    }
}

#[test]
fn a_brain_file_carries_everything_and_merges_on_import() {
    let a = Db::open_in_memory().unwrap();
    let off = a.project_create("Taxes").unwrap();
    a.with_conn(|c| Ok(c.execute("UPDATE projects SET offline_only = 1 WHERE id = ?1", [&off.id])?)).unwrap();
    a.memory_upsert(None, None, "fact", "The owner's dog is named Biscuit.", "all", None).unwrap();
    a.memory_upsert(None, Some(&off.id), "decision", "Taxes go to the accountant.", "all", None).unwrap();
    a.memory_upsert(None, None, "fact", "EverBetter login lives here.", "all", None).unwrap();
    a.setting_set("profile.aboutYou", "I build Omnex.").unwrap();
    a.setting_set("device.voice.macros", r#"[{"phrase":"good night","action":"lock"}]"#).unwrap();
    a.setting_set("router.rules", r#"[{"name":"Code","keywords":["rust"],"target":"ollama::qwen"}]"#).unwrap();
    a.persona_save(None, "Reviewer", "Be strict.").unwrap();
    a.with_conn(|c| {
        store::ready(c)?;
        store::save_all(c, &learned(&[("open godot", true, true), ("mute", true, false)]))?;
        ready(c)?;
        state_put(c, "tune:lmstudio::qwen", r#"{"settings":{"thinking":"off"},"style":"strict"}"#)?;
        test_add(c, &TestRow { id: "t1".into(), at: 5, provider_id: "lmstudio".into(), model: "qwen".into(), kind: "test".into(), ..Default::default() })?;
        Ok(())
    })
    .unwrap();
    let file = a.with_conn(transfer::gather).unwrap();
    assert!(!serde_json::to_string(&file).unwrap().contains("EverBetter"), "EverBetter never leaves");
    let bytes = vault::seal(&serde_json::to_vec(&file).unwrap(), PW).unwrap();

    // A fresh Omnex that already has a different About you and one of the same memories.
    let b = Db::open_in_memory().unwrap();
    b.setting_set("profile.aboutYou", "Someone else.").unwrap();
    b.memory_upsert(None, None, "fact", "The owner's dog is named Biscuit.", "all", None).unwrap();
    let back: transfer::BrainFile = serde_json::from_slice(&vault::open(&bytes, PW).unwrap()).unwrap();
    let r = b.with_conn(|c| transfer::restore(c, &back)).unwrap();
    assert_eq!(r.memories, 1, "the existing memory isn't doubled");
    let mems = b.memories(None, true).unwrap();
    let taxes = mems.iter().find(|m| m.content.contains("accountant")).unwrap();
    assert_eq!(taxes.access, "local", "an offline-only project's memory stays with home models");
    assert!(taxes.content.starts_with("[Taxes]"));
    assert_eq!(b.setting_get("profile.aboutYou").unwrap().as_deref(), Some("Someone else."), "nothing is overwritten");
    assert!(b.setting_get("device.voice.macros").unwrap().unwrap().contains("good night"));
    assert!(b.setting_get("router.rules").unwrap().unwrap().contains("Code"));
    assert_eq!(b.personas().unwrap().len(), 1);
    assert_eq!((r.voice_commands, r.voice_off), (2, 1), "commands that open something come in switched off");
    let cmds = b.with_conn(|c| store::load(c)).unwrap().commands;
    assert!(cmds.iter().any(|x| x.phrase == "mute" && x.on) && cmds.iter().any(|x| x.phrase == "open godot" && !x.on));
    b.with_conn(|c| {
        assert!(state_get(c, "tune:lmstudio::qwen").unwrap().contains("strict"), "per-model settings come back");
        assert_eq!(tests_all(c)?.len(), 1);
        Ok(())
    })
    .unwrap();
    // Importing again changes nothing.
    let again = b.with_conn(|c| transfer::restore(c, &back)).unwrap();
    assert_eq!((again.memories, again.voice_commands, again.personas, again.rules, again.tests), (0, 0, 0, 0, 0));
}
