//! Tests for plain commands, the local AI's suggestions and opening a learned target.

use super::commands::home;
use super::store::LearnedStore;
use super::suggest::step;
use super::tests::{disk, find, input};
use super::*;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

#[test]
fn plain_commands_work_without_any_ai() {
    let ts = scan(&disk(), &input());
    let cmds = plain_commands(&ts, &ts);
    let by = |p: &str| cmds.iter().find(|c| c.phrase == p).unwrap_or_else(|| panic!("no “{p}”: {:?}", cmds.iter().map(|c| &c.phrase).collect::<Vec<_>>()));
    assert_eq!(by("open google chrome").steps, vec![step("open_app", &[("name", "Google Chrome")])]);
    assert_eq!(by("open audacity").steps[0].action, "open_target");
    // Godot projects open in Godot, others in VS Code.
    assert_eq!(by("open rove play").steps[0].args.get("app").map(String::as_str), Some("app:godot"));
    assert_eq!(by("open finance tracker").steps[0].args.get("app").map(String::as_str), Some("app:visual studio code"));
    // A project named like an app gets "project" on the end.
    assert!(cmds.iter().any(|c| c.phrase == "open omnex project"));
    assert!(cmds.iter().any(|c| c.phrase == "open coding stuff folder"));
    // Omnex projects and chats already have built-in commands.
    assert!(!cmds.iter().any(|c| c.kind == "omnex"));
    assert!(cmds.iter().all(|c| c.source == "plain" && c.steps.len() == 1));
    let phrases: HashSet<&str> = cmds.iter().map(|c| c.phrase.as_str()).collect();
    assert_eq!(phrases.len(), cmds.len(), "one command per phrase");
}

#[test]
fn without_editors_projects_open_as_folders() {
    let mut i = input();
    i.uninstall.clear();
    i.tools.clear();
    let ts = scan(&disk(), &i);
    let cmds = plain_commands(&ts, &ts);
    let rove = cmds.iter().find(|c| c.phrase == "open rove play").unwrap();
    assert_eq!(rove.steps[0].args.get("app"), None);
}

fn ai_batch(ts: &[Target]) -> (Vec<&Target>, Vec<&Target>) {
    let batch: Vec<&Target> = ["RovePlay", "finance_tracker", "Google Chrome", "Trip plans", "Music Production"].iter().map(|n| ts.iter().find(|t| t.name == *n).unwrap()).collect();
    (batch, editors(ts))
}

#[test]
fn ai_suggestions_are_checked_against_the_scanned_targets() {
    let ts = scan(&disk(), &input());
    let (batch, eds) = ai_batch(&ts);
    let e_code = eds.iter().position(|e| e.id == "app:visual studio code").unwrap() + 1;
    let e_godot = eds.iter().position(|e| e.id == "app:godot").unwrap() + 1;
    let raw = format!(
        r#"<think>hmm</think>```json
{{"commands":[
 {{"phrase":"Open my RovePlay project!","steps":[{{"do":"open_in","target":"t1","app":"e{e_godot}"}}]}},
 {{"phrase":"open the finance app","steps":[{{"do":"open_in","target":"t2","app":"e{e_code}"}}]}},
 {{"phrase":"work mode","steps":[{{"do":"open","target":"t3"}},{{"do":"open_in","target":"t1","app":"e{e_code}"}}]}},
 {{"phrase":"trip chat","steps":[{{"do":"open","target":"t4"}}]}},
 {{"phrase":"delete everything","steps":[{{"do":"run","target":"t1"}}]}},
 {{"phrase":"open evil","steps":[{{"do":"open","target":"t99"}}]}},
 {{"phrase":"godot finance","steps":[{{"do":"open_in","target":"t2","app":"e{e_godot}"}}]}},
 {{"phrase":"open chrome in code","steps":[{{"do":"open_in","target":"t3","app":"e{e_code}"}}]}},
 {{"phrase":"shell","steps":[{{"do":"open","target":"t1","cmd":"rm -rf /"}}]}},
 {{"phrase":"open music","steps":[{{"do":"open","target":"t5","app":"e1"}}]}},
 {{"phrase":"stop","steps":[{{"do":"open","target":"t3"}}]}},
 {{"phrase":"a b c d e f g","steps":[{{"do":"open","target":"t3"}}]}},
 {{"phrase":"too many","steps":[{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}}]}},
 {{"phrase":"open website","steps":[{{"do":"open","target":"https://evil.example"}}]}},
 "nonsense", 42
]}}
```"#
    );
    let got = parse_suggestions(&raw, &batch, &eds);
    let phrases: Vec<&str> = got.iter().map(|c| c.phrase.as_str()).collect();
    assert_eq!(phrases, vec!["open my roveplay project", "open the finance app", "work mode", "trip chat"]);
    assert_eq!(got[0].steps[0], step("open_target", &[("target", &batch[0].id), ("app", "app:godot"), ("label", "RovePlay in Godot")]));
    assert_eq!(got[2].kind, "group");
    assert_eq!(got[2].steps[0], step("open_app", &[("name", "Google Chrome")]));
    assert_eq!(got[3].steps[0], step("open_chat", &[("query", "Trip plans")]));
    assert!(got.iter().all(|c| c.source == "ai"));
    assert!(got[2].targets.contains(&"app:visual studio code".to_string()));
}

#[test]
fn broken_ai_answers_give_nothing() {
    let ts = scan(&disk(), &input());
    let (batch, eds) = ai_batch(&ts);
    for raw in ["", "Sure! Here are some commands.", "{\"commands\": 5}", "{not json", "[]", "{\"say\":\"hi\"}"] {
        assert!(parse_suggestions(raw, &batch, &eds).is_empty(), "{raw}");
    }
    assert_eq!(parse_suggestions(r#"[{"phrase":"browser","steps":[{"do":"open","target":"t3"}]}]"#, &batch, &eds).len(), 1, "a bare array works too");
    // Cut off at the token limit: the finished commands are kept.
    let cut = r#"{"commands":[{"phrase":"browse the web","steps":[{"do":"open","target":"t3"}]},{"phrase":"track my money","steps":[{"do":"open_in","target":"t2","app":"e"#;
    assert_eq!(parse_suggestions(cut, &batch, &eds).iter().map(|c| c.phrase.as_str()).collect::<Vec<_>>(), vec!["browse the web"]);
    // Two answers with a note between them: the second ("corrected") one is used.
    let twice = r#"{"commands":[{"phrase":"browse the web","steps":[{"do":"open","target":"t1","app":"e7"}]}]}
Note: e7 was invented {oops}, corrected below:
{"commands":[{"phrase":"browse the web","steps":[{"do":"open","target":"t3"}]},{"phrase":"say \"hi\" {x}","steps":[{"do":"open","target":"t3"}]}]}"#;
    let got = parse_suggestions(twice, &batch, &eds);
    assert_eq!(got.iter().map(|c| c.phrase.as_str()).collect::<Vec<_>>(), vec!["browse the web", "say hi x"]);
}

#[test]
fn the_prompt_lists_names_with_short_ids_and_no_paths() {
    let ts = scan(&disk(), &input());
    let (batch, eds) = ai_batch(&ts);
    let u = suggest_user(&batch, &eds);
    assert!(u.contains("t1 | project | RovePlay (git, godot)"), "{u}");
    assert!(u.contains("t4 | omnex item | Trip plans"));
    assert!(u.contains("e1 | "));
    assert!(!u.contains("/drive/") && !u.contains("/apps/"), "no paths go to the AI");
    assert!(suggest_system().contains("Never invent") && suggest_system().contains("every thing"));
}

fn stored(ts: &[Target], on: bool) -> LearnedStore {
    let cmds = plain_commands(ts, ts);
    let targets: BTreeMap<String, &Target> = ts.iter().map(|t| (t.id.clone(), t)).collect();
    let commands: Vec<Value> = cmds.iter().map(|c| serde_json::json!({"phrase": c.phrase, "on": on, "steps": c.steps})).collect();
    serde_json::from_value(serde_json::json!({"v": 1, "commands": commands, "targets": targets})).unwrap()
}

#[test]
fn opening_a_learned_target_needs_an_approved_command() {
    let fs = disk();
    let ts = scan(&fs, &input());
    let rove = find(&ts, "project", "RovePlay").unwrap();
    let fin = find(&ts, "project", "finance_tracker").unwrap();
    let json = stored(&ts, true);
    let plan = resolve_open(&fs, &json, &rove.id, Some("app:godot"), &[]).unwrap();
    assert_eq!(plan, OpenPlan::Spawn(PathBuf::from("/apps/Godot/Godot_v4.6.exe"), vec!["--path".into(), rove.path.clone(), "-e".into()]));
    assert_eq!(resolve_open(&fs, &json, &fin.id, Some("app:visual studio code"), &[]).unwrap(), OpenPlan::Spawn(PathBuf::from("/apps/Code/Code.exe"), vec![fin.path.clone()]));
    let folder = find(&ts, "folder", "CodingStuff").unwrap();
    assert_eq!(resolve_open(&fs, &json, &folder.id, None, &[]).unwrap(), OpenPlan::Path(PathBuf::from(&folder.path)));
    assert_eq!(resolve_open(&fs, &json, "app:audacity", None, &[]).unwrap(), OpenPlan::Spawn(PathBuf::from("/apps/Audacity/audacity.exe"), vec![]));
    // Not approved: switched off, a different editor than approved, unknown, or nothing saved.
    assert!(resolve_open(&fs, &stored(&ts, false), &rove.id, Some("app:godot"), &[]).is_err());
    assert!(resolve_open(&fs, &json, &rove.id, Some("app:visual studio code"), &[]).is_err());
    assert!(resolve_open(&fs, &json, &rove.id, None, &[]).is_err());
    assert!(resolve_open(&fs, &json, "project:/windows/system32", None, &[]).is_err());
    assert!(resolve_open(&fs, &LearnedStore::default(), &rove.id, Some("app:godot"), &[]).is_err());
    // Added to the never-scan list after approving: refused.
    assert!(resolve_open(&fs, &json, &fin.id, Some("app:visual studio code"), &["finance".into()]).is_err());
}

#[test]
fn a_tampered_saved_list_cannot_open_other_programs_or_missing_folders() {
    let fs = disk();
    let evil = serde_json::json!({
        "commands": [{"on": true, "steps": [
            {"action": "open_target", "args": {"target": "app:cmd"}},
            {"action": "open_target", "args": {"target": "project:gone"}},
            {"action": "open_target", "args": {"target": "project:c", "app": "app:chrome"}}
        ]}],
        "targets": {
            "app:cmd": {"id": "app:cmd", "kind": "app", "name": "cmd", "path": "/apps/x/cmd.bat", "exe": "/apps/x/cmd.bat"},
            "project:gone": {"id": "project:gone", "kind": "project", "name": "gone", "path": "/nowhere"},
            "project:c": {"id": "project:c", "kind": "project", "name": "c", "path": "/drive/CodingStuff/Omnex"},
            "app:chrome": {"id": "app:chrome", "kind": "app", "name": "Chrome", "exe": "/apps/Code/Code.exe", "tags": []}
        }
    });
    let evil: LearnedStore = serde_json::from_value(evil).unwrap();
    assert!(resolve_open(&fs, &evil, "app:cmd", None, &[]).is_err(), "only .exe program files");
    assert!(resolve_open(&fs, &evil, "project:gone", None, &[]).is_err(), "folder must exist");
    assert!(resolve_open(&fs, &evil, "project:c", Some("app:chrome"), &[]).is_err(), "only editor apps open folders");
}

#[test]
fn every_new_thing_goes_to_the_ai_in_batches() {
    let kinds = ["omnex_chat", "app", "project", "folder", "omnex_project"];
    let new: Vec<Target> = (0..2000).map(|i| Target { id: format!("x:{i}"), kind: kinds[i % 5].into(), name: format!("thing {i}"), ..Default::default() }).collect();
    let order = ai_order(&new);
    assert_eq!(order.len(), 2000, "no 300-thing cap");
    let kinds_in_order: Vec<&str> = order.iter().map(|t| t.kind.as_str()).collect();
    for (i, k) in ["project", "folder", "omnex_project", "app", "omnex_chat"].iter().enumerate() {
        assert!(kinds_in_order[i * 400..(i + 1) * 400].iter().all(|x| x == k), "{k} at {i}");
    }
    assert_eq!(order[0].id, "x:2", "the scan's own order within a kind");
    let batches = ai_batches(&order);
    assert_eq!(batches.len(), 2000usize.div_ceil(BATCH));
    assert_eq!(batches.iter().map(Vec::len).sum::<usize>(), 2000);
    assert!(batches.iter().all(|b| !b.is_empty() && b.len() <= BATCH));
}

#[test]
fn every_editor_is_offered_to_the_ai() {
    let eds: Vec<Target> = ["code", "cursor", "sublime", "studio", "godot", "code", "cursor", "sublime", "studio"]
        .iter()
        .enumerate()
        .map(|(i, k)| Target { id: format!("app:e{i}"), kind: "app".into(), name: format!("Editor {i}"), exe: Some(format!("/e{i}.exe")), tags: vec![format!("editor:{k}")], ..Default::default() })
        .collect();
    assert_eq!(editors(&eds).len(), 9, "no 6-editor cap");
}

/// Live smoke run against the owner's LM Studio (never in CI): `cargo test live_lmstudio -- --ignored --nocapture`.
#[test]
#[ignore]
fn live_lmstudio_suggestions() {
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    let uninstall = rt.block_on(crate::installs::maker::uninstall_list()).into_iter().map(|a| (a.name, a.icon)).collect();
    let ts = scan(&RealFs, &ScanInput { code_roots: vec![PathBuf::from(r"N:\CodingStuff")], home: home(), start_menu: crate::actions::start_menu_apps(), uninstall, omnex_projects: vec!["Omnex".into()], ..Default::default() });
    let eds = editors(&ts);
    let mut order: Vec<&Target> = ts.iter().filter(|t| t.kind != "app").collect();
    order.extend(ts.iter().filter(|t| t.kind == "app"));
    let batch: Vec<&Target> = order.into_iter().take(BATCH).collect();
    let body = serde_json::json!({
        "model": "qwen3.5-4b", "reasoning_effort": "none", "temperature": 0.2, "max_tokens": 1500,
        "messages": [{"role": "system", "content": suggest_system()}, {"role": "user", "content": suggest_user(&batch, &eds)}]
    });
    let started = std::time::Instant::now();
    let resp: Value = rt.block_on(async { reqwest::Client::new().post("http://127.0.0.1:1234/v1/chat/completions").json(&body).send().await.unwrap().json().await.unwrap() });
    let raw = resp["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string();
    println!("raw answer ({} chars): {raw}", raw.len());
    let got = parse_suggestions(&raw, &batch, &eds);
    println!("{} targets scanned, batch of {}, editors {:?}, {} ms", ts.len(), batch.len(), eds.iter().map(|e| &e.name).collect::<Vec<_>>(), started.elapsed().as_millis());
    println!("projects: {:?}", ts.iter().filter(|t| t.kind == "project").map(|t| &t.name).collect::<Vec<_>>());
    for c in plain_commands(&ts, &ts).iter().take(15) {
        println!("plain: {} -> {:?}", c.phrase, c.steps);
    }
    for c in &got {
        println!("ai: {} -> {:?}", c.phrase, c.steps);
    }
    assert!(!raw.is_empty());
}
