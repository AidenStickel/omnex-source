use super::*;

#[test]
fn migrates_to_latest() {
    let db = Db::open_in_memory().unwrap();
    assert_eq!(db.info().unwrap().schema_version, MIGRATIONS.len() as i64);
}

#[test]
fn delete_conversation_cascades_messages() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    db.attachment_insert("att1", "a.txt", "text", "text/plain", 3, "C:/x/a.txt").unwrap();
    let ex = db.begin_exchange(&c.id, Some("hello world"), &["att1".into()], "mock", "mock-claude-style").unwrap();
    assert_eq!(ex.before.len(), 1);
    assert_eq!(ex.before[0].attachments.len(), 1);
    db.finish_message(&ex.assistant.id, "hi", "complete", None).unwrap();
    let msgs = db.messages(&c.id).unwrap();
    assert_eq!(msgs.len(), 2);
    assert_eq!(msgs[0].attachments[0].name, "a.txt");
    assert_eq!(db.conversation(&c.id).unwrap().title, "hello world");
    let (n, paths) = db.conversation_delete(&c.id).unwrap();
    assert_eq!((n, paths), (2, vec!["C:/x/a.txt".to_string()]));
    assert!(db.messages(&c.id).unwrap().is_empty());
    assert!(db.conversation_delete(&c.id).is_err());
}

#[test]
fn attachment_cannot_be_sent_twice() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    db.attachment_insert("att1", "a.txt", "text", "text/plain", 3, "p").unwrap();
    db.begin_exchange(&c.id, Some("one"), &["att1".into()], "mock", "mock-claude-style").unwrap();
    assert!(db.begin_exchange(&c.id, Some("two"), &["att1".into()], "mock", "mock-claude-style").is_err());
}

#[test]
fn model_switch_adds_divider() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    let ex = db.begin_exchange(&c.id, Some("q1"), &[], "mock", "mock-claude-style").unwrap();
    db.finish_message(&ex.assistant.id, "a1", "complete", None).unwrap();
    let ex2 = db.begin_exchange(&c.id, Some("q2"), &[], "mock", "mock-chatgpt-style").unwrap();
    assert_eq!(ex2.before[0].role, "system");
    assert!(ex2.before[0].content.contains("2 earlier messages"));
    assert_eq!(db.conversation(&c.id).unwrap().model, "mock-chatgpt-style");
}

#[test]
fn usage_and_spend() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
    db.record_usage(&ex.assistant.id, &c.id, "anthropic", "claude-opus-5-5", "cloud", Some(1000), Some(500), Some(0.014), None).unwrap();
    db.record_usage(&ex.assistant.id, &c.id, "openai", "x", "cloud", Some(10), Some(5), None, Some("acct-1")).unwrap();
    let (spent, unpriced) = db.month_spend(0).unwrap();
    assert!((spent - 0.014).abs() < 1e-9);
    assert_eq!(unpriced, 1);
    assert_eq!(db.messages(&c.id).unwrap()[1].output_tokens, Some(5));
    assert_eq!(db.usage_by_model(0).unwrap().len(), 2);
}

#[test]
fn regenerate_pops_assistant() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
    db.finish_message(&ex.assistant.id, "ans", "complete", None).unwrap();
    assert_eq!(db.pop_last_assistant(&c.id).unwrap(), "q");
    assert_eq!(db.messages(&c.id).unwrap().len(), 1);
    // 5.8 (N56): the popped answer is kept as a version of "q".
    let v = db.message_versions(&c.id).unwrap();
    assert_eq!((v.len(), v[0].content.as_str(), v[0].anchor_id.as_str()), (1, "ans", ex.before.last().unwrap().id.as_str()));
}

#[test]
fn edit_keeps_versions_and_restore_swaps() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "m").unwrap();
    let a = db.begin_exchange(&c.id, Some("first"), &[], "mock", "m").unwrap();
    db.finish_message(&a.assistant.id, "one", "complete", None).unwrap();
    let b = db.begin_exchange(&c.id, Some("second"), &[], "mock", "m").unwrap();
    db.finish_message(&b.assistant.id, "two", "complete", None).unwrap();
    let first = a.before.last().unwrap().id.clone();
    // 5.12 (CHAT-01): "second" and its answer would go too, so the edit needs the count confirmed.
    let e = db.message_edit(&c.id, &first, "first, edited", None).unwrap_err().to_string();
    assert!(e.contains("EDIT_REMOVES_LATER: 3"), "{e}");
    assert!(db.message_edit(&c.id, &first, "first, edited", Some(2)).is_err(), "a stale count is refused");
    assert_eq!(db.messages(&c.id).unwrap().len(), 4, "nothing was removed");
    db.message_edit(&c.id, &first, "first, edited", Some(3)).unwrap();
    let ms = db.messages(&c.id).unwrap();
    assert_eq!(ms.iter().map(|m| m.content.as_str()).collect::<Vec<_>>(), vec!["first, edited"], "everything after the edited message is gone");
    let v = db.message_versions(&c.id).unwrap();
    assert_eq!((v.len(), v[0].content.as_str()), (1, "one"));
    // A new answer arrives, then the old one is brought back.
    let ans = db.begin_exchange(&c.id, None, &[], "mock", "m").unwrap();
    db.finish_message(&ans.assistant.id, "new", "complete", None).unwrap();
    db.version_restore(&c.id, &v[0].id).unwrap();
    assert_eq!(db.messages(&c.id).unwrap()[1].content, "one");
    assert_eq!(db.message_versions(&c.id).unwrap()[0].content, "new");
    assert!(db.message_edit(&c.id, &ans.assistant.id, "x", None).is_err(), "answers can't be edited");
    // Editing the last message (only its own answer follows) needs no confirmation.
    let last_user = db.messages(&c.id).unwrap()[0].id.clone();
    db.message_edit(&c.id, &last_user, "again", None).unwrap();
}

/// 5.12.1: two exchanges in the same millisecond (or a clock that steps back) keep their order,
/// so an edit still keeps the first answer as a version. This failed on Apple silicon runners.
#[test]
fn exchanges_stay_in_order_when_the_clock_does_not_move() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "m").unwrap();
    let a = db.begin_exchange(&c.id, Some("first"), &[], "mock", "m").unwrap();
    db.finish_message(&a.assistant.id, "one", "complete", None).unwrap();
    // Push the first exchange far into the future: the next one starts "earlier" by the clock.
    let ahead = now_ms() + 60_000;
    db.with_conn(|cn| Ok(cn.execute("UPDATE messages SET created_at = created_at + ?1 WHERE conversation_id = ?2", params![ahead - now_ms(), c.id])?)).unwrap();
    let b = db.begin_exchange(&c.id, Some("second"), &[], "mock", "m").unwrap();
    db.finish_message(&b.assistant.id, "two", "complete", None).unwrap();
    let order: Vec<String> = db.messages(&c.id).unwrap().into_iter().map(|m| m.content).collect();
    assert_eq!(order, vec!["first", "one", "second", "two"]);
    db.message_edit(&c.id, &a.before.last().unwrap().id, "first, edited", Some(3)).unwrap();
    let v = db.message_versions(&c.id).unwrap();
    assert_eq!(v.iter().map(|x| x.content.as_str()).collect::<Vec<_>>(), vec!["one"]);
}

#[test]
fn temporary_chats_never_reach_the_sync_outbox() {
    let db = Db::open_in_memory().unwrap();
    let t = db.conversation_create_opts("default", "mock", "m", true).unwrap();
    let ex = db.begin_exchange(&t.id, Some("secret"), &[], "mock", "m").unwrap();
    db.finish_message(&ex.assistant.id, "ok", "complete", None).unwrap();
    let queued = |id: &str| db.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM sync_outbox WHERE key = ?1", [id], |r| r.get::<_, i64>(0))?)).unwrap();
    assert_eq!(queued(&t.id), 0);
    assert_eq!(queued(&ex.assistant.id), 0);
    let normal = db.conversation_create("mock", "m").unwrap();
    assert_eq!(queued(&normal.id), 1, "normal chats still sync");
    assert_eq!(db.purge_temporary(None).unwrap(), 1);
    assert!(db.conversations().unwrap().iter().all(|c| !c.temporary));
}

/// CORE-25: old audit rows are pruned and counted; CORE-11: big feature values fit in settings.
#[test]
fn audit_prune_and_big_settings() {
    let db = Db::open_in_memory().unwrap();
    db.with_conn(|c| Ok(c.execute("INSERT INTO audit_events (kind, detail, created_at) VALUES ('old', '', 1)", [])?)).unwrap();
    db.audit("new", "").unwrap();
    assert_eq!(db.audit_prune(90).unwrap(), 1);
    assert_eq!(db.setting_get("device.auditPruned").unwrap().as_deref(), Some("1"));
    assert!(db.audit_recent(10).unwrap().iter().all(|e| e.kind != "old"));
    let big = "x".repeat(40 * 1024);
    assert!(db.setting_set("pricing.openrouter", &big).is_ok());
    assert!(db.setting_set("gdrive.links.p1", &big).is_ok());
    assert!(db.setting_set("ui.theme", &big).is_err(), "ordinary settings keep the 16 KB cap");
}

/// "Update voice commands": approving 177 learned commands (about 50 KB with their app
/// paths) failed with "Setting value is too large." because the list is one setting.
#[test]
fn approved_voice_commands_fit_in_one_setting() {
    let db = Db::open_in_memory().unwrap();
    let one = r#"{"phrase":"open windows media player","on":true,"kind":"app","steps":[{"action":"open_target","target":"C:\\Program Files\\Windows Media Player\\wmplayer.exe","editor":null}],"source":"ai"},"#;
    let list = format!("{{\"v\":1,\"commands\":[{}]}}", one.repeat(800).trim_end_matches(','));
    assert!(list.len() > 100 * 1024, "800 commands is well over the old 16 KB cap");
    assert!(db.setting_set("device.voice.learned", &list).is_ok(), "hundreds of approved commands save");
    assert_eq!(db.setting_get("device.voice.learned").unwrap().as_deref(), Some(list.as_str()));
    assert!(db.setting_set("device.voice.other", &"x".repeat(40 * 1024)).is_err(), "only the learned list gets the bigger cap");
}
/// CORE-10: leaving a temporary chat, or editing a message, also deletes the attachment files.
#[test]
fn removed_messages_take_their_attachment_files() {
    let db = Db::open_in_memory().unwrap();
    let dir = std::env::temp_dir().join(format!("omnex-att-{}", new_id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = |n: &str| {
        let p = dir.join(n);
        std::fs::write(&p, b"png").unwrap();
        p
    };
    let a = file("a.png");
    db.attachment_insert("att-a", "a.png", "image", "image/png", 3, &a.display().to_string()).unwrap();
    let t = db.conversation_create_opts("default", "mock", "m", true).unwrap();
    db.begin_exchange(&t.id, Some("look"), &["att-a".to_string()], "mock", "m").unwrap();
    db.purge_temporary(None).unwrap();
    assert!(!a.exists(), "the temporary chat's picture is gone");
    // Edit: the later message's file goes with it.
    let b = file("b.png");
    db.attachment_insert("att-b", "b.png", "image", "image/png", 3, &b.display().to_string()).unwrap();
    let c = db.conversation_create("mock", "m").unwrap();
    let first = db.begin_exchange(&c.id, Some("one"), &[], "mock", "m").unwrap();
    db.finish_message(&first.assistant.id, "ok", "complete", None).unwrap();
    db.begin_exchange(&c.id, Some("two"), &["att-b".to_string()], "mock", "m").unwrap();
    db.message_edit(&c.id, &first.before.last().unwrap().id, "one, edited", Some(3)).unwrap(); // 5.12: the person agreed to remove the 3 later messages
    assert!(!b.exists(), "the edited-away message's picture is gone");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn interrupted_streams_recovered() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
    // 5.12 (CHAT-12): the partial answer saved during the stream survives the crash.
    db.message_set_partial(&ex.assistant.id, "half an ans").unwrap();
    assert_eq!(db.recover_interrupted().unwrap(), 1);
    let m = db.messages(&c.id).unwrap().pop().unwrap();
    assert_eq!((m.content.as_str(), m.status.as_str()), ("half an ans", "cancelled"));
    db.message_set_partial(&ex.assistant.id, "late").unwrap();
    assert_eq!(db.messages(&c.id).unwrap().pop().unwrap().content, "half an ans", "a finished answer is never overwritten");
}

#[test]
fn rejects_bad_setting_keys() {
    let db = Db::open_in_memory().unwrap();
    assert!(db.setting_set("theme", "dark").is_ok());
    assert!(db.setting_set("bad key!", "x").is_err());
    assert_eq!(db.setting_get("theme").unwrap().as_deref(), Some("dark"));
}
