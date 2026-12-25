//! Tests for commands the owner or Omnex makes: longer routines, extra details kept, usage counts, what was
//! said (kept 90 days), chat requests (EverBetter and offline projects skipped) and the target dry run.

use super::custom::{chat_prompts, target_ok};
use super::store::{self, Heard, LearnedCommand, LearnedStore, StoredStep};
use super::tests::{disk, find, input};
use super::*;
use crate::storage::Db;

fn db() -> Db {
    let db = Db::open_in_memory().unwrap();
    db.with_conn(store::ready).unwrap();
    db
}

fn routine(phrase: &str, steps: usize, origin: Option<&str>) -> LearnedCommand {
    let mut extra = BTreeMap::new();
    if let Some(o) = origin {
        extra.insert("origin".to_string(), serde_json::json!(o));
    }
    extra.insert("alts".to_string(), serde_json::json!(["game time", "lets play"]));
    extra.insert("hotkey".to_string(), serde_json::json!("ctrl+alt+g"));
    let step = StoredStep { action: "media".into(), args: [("op".to_string(), serde_json::json!("play"))].into_iter().collect() };
    LearnedCommand { phrase: phrase.into(), kind: "group".into(), steps: vec![step; steps], targets: vec![], source: "mine".into(), on: true, extra }
}

#[test]
fn routines_may_be_longer_and_keep_their_details() {
    let db = db();
    let s = LearnedStore { v: 1, commands: vec![routine("start my game night", 20, Some("mine")), routine("too long", 21, Some("mine")), routine("scan one", 6, None)], ..Default::default() };
    assert_eq!(db.with_conn(|c| store::save_all(c, &s)).unwrap(), 1, "20 steps for the owner's routine; 21 or a scan's 6 are too many");
    let back = db.with_conn(|c| store::load(c)).unwrap();
    assert_eq!(back.commands[0], s.commands[0], "origin, alternate phrasings and shortcut come back");
    let json = serde_json::to_value(&back.commands[0]).unwrap();
    assert_eq!(json["alts"][1], "lets play", "the details sit next to the phrase, as the window expects");
}

#[test]
fn uses_are_counted() {
    let db = db();
    db.with_conn(|c| store::save_all(c, &LearnedStore { v: 1, commands: vec![routine("music on", 1, Some("auto"))], ..Default::default() })).unwrap();
    for t in [10, 20, 30] {
        assert!(db.with_conn(|c| store::mark_used(c, "music on", t)).unwrap());
    }
    assert!(!db.with_conn(|c| store::mark_used(c, "nothing", 1)).unwrap());
    let c = &db.with_conn(|c| store::load(c)).unwrap().commands[0];
    assert_eq!((c.extra["uses"].as_u64(), c.extra["lastUsed"].as_i64()), (Some(3), Some(30)));
    assert_eq!(c.extra["alts"][0], "game time", "other details stay");
}

#[test]
fn what_was_said_is_kept_ninety_days() {
    let db = db();
    let day = 86_400_000;
    let now = 200 * day;
    let add = |at: i64, heard: &str, ok: bool| db.with_conn(|c| store::history_add(c, &Heard { at, heard: heard.into(), ok, plan: vec!["Open Godot".into()] })).unwrap();
    add(now - 100 * day, "old one", true);
    add(now - 5 * day, "open my roveplay logs", false);
    add(now, &"x".repeat(1000), true);
    let all = db.with_conn(|c| store::history_since(c, 0)).unwrap();
    assert_eq!(all.len(), 2, "older than 90 days is dropped");
    assert_eq!(all[0].heard, "open my roveplay logs");
    assert!(!all[0].ok && all[0].plan == vec!["Open Godot".to_string()]);
    assert_eq!(all[1].heard.len(), 300, "long text is cut");
}

#[test]
fn chat_requests_skip_everbetter_temporary_and_offline_projects_for_the_cloud() {
    let db = db();
    db.with_conn(|c| {
        c.execute_batch(
            "INSERT INTO projects (id, name, created_at, updated_at, offline_only) VALUES ('p1','Home',0,0,0),('p2','EverBetter clinic',0,0,0),('p3','Private',0,0,1);
             INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, temporary) VALUES
               ('c1','p1','Weekly','x','m',0,0,0),('c2','p2','Patients','x','m',0,0,0),('c3','p3','Diary','x','m',0,0,0),('c4','p1','Scratch','x','m',0,0,1),('c5','p1','Taxes 2026','x','m',0,0,0);
             INSERT INTO messages (id, conversation_id, role, content, status, created_at) VALUES
               ('m1','c1','user','summarize my week','complete',10),('m2','c1','assistant','Here it is','complete',11),
               ('m3','c2','user','patient notes','complete',12),('m4','c3','user','dear diary','complete',13),
               ('m5','c4','user','temporary thing','complete',14),('m6','c5','user','my taxes','complete',15),('m7','c1','user','old','complete',1);",
        )?;
        Ok(())
    })
    .unwrap();
    let local = db.with_conn(|c| chat_prompts(c, 5, false, &["taxes".to_string()])).unwrap();
    assert_eq!(local, vec!["summarize my week", "dear diary"]);
    let cloud = db.with_conn(|c| chat_prompts(c, 5, true, &[])).unwrap();
    assert_eq!(cloud, vec!["summarize my week", "my taxes"], "offline-only projects never go to a cloud AI");
}

#[test]
fn the_dry_run_finds_gone_targets() {
    let fs = disk();
    let ts = scan(&fs, &input());
    assert!(target_ok(&fs, find(&ts, "project", "RovePlay").unwrap()));
    assert!(target_ok(&fs, ts.iter().find(|t| t.id == "app:audacity").unwrap()));
    assert!(!target_ok(&fs, &Target { kind: "folder".into(), path: "/nowhere".into(), ..Default::default() }));
    assert!(!target_ok(&fs, &Target { kind: "app".into(), exe: Some("/apps/Gone/gone.exe".into()), ..Default::default() }));
}
