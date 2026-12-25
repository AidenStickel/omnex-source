//! N204: Improve on the phone. The phone's card shows whether Improve runs and the changes waiting for
//! the owner (Omnex code waits for approval), and sends Start, Stop, Approve and Reject back as an
//! `improve` control. The PC does the work through the same functions as the Improve page.

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// How many waiting changes the phone lists.
const PHONE_WAITING: usize = 5;

/// The card in the phone's status snapshot. Null when Improve was never set up on this computer.
pub fn phone_card(db: &Db) -> Value {
    if db.improve_init().is_err() {
        return Value::Null;
    }
    let running = db.improve_running().unwrap_or(false);
    let waiting = db.improve_waiting().unwrap_or_default();
    json!({
        "running": running,
        "waitingCount": waiting.len(),
        "waiting": waiting.iter().take(PHONE_WAITING).map(|c| json!({
            "id": c.id,
            "track": c.track,
            "title": c.title.chars().take(140).collect::<String>(),
            "why": c.why.chars().take(200).collect::<String>(),
        })).collect::<Vec<_>>(),
    })
}

#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    Start,
    Stop,
    Decide { id: String, ok: bool },
}

/// Reads a phone control. Only these four actions exist.
pub fn parse(a: &Value) -> AppResult<Action> {
    let id = a["id"].as_str().unwrap_or("").trim();
    let need_id = || -> AppResult<String> {
        if id.is_empty() || id.len() > 100 {
            return Err(AppError::Invalid("Missing change.".into()));
        }
        Ok(id.to_string())
    };
    match a["action"].as_str().unwrap_or("") {
        "start" => Ok(Action::Start),
        "stop" => Ok(Action::Stop),
        "approve" => Ok(Action::Decide { id: need_id()?, ok: true }),
        "reject" => Ok(Action::Decide { id: need_id()?, ok: false }),
        _ => Err(AppError::Invalid("Unknown Improve action.".into())),
    }
}

/// Runs a phone control and returns the new card.
pub async fn phone_control(app: &AppHandle, a: &Value) -> AppResult<Value> {
    match parse(a)? {
        Action::Start => crate::improve::improve_start(app.clone())?,
        Action::Stop => crate::improve::improve_stop(app.state::<Db>())?,
        Action::Decide { id, ok } => {
            // Only a change that is still waiting can be decided from the phone.
            let waiting = app.state::<Db>().improve_waiting()?;
            if !waiting.iter().any(|c| c.id == id) {
                return Err(AppError::Invalid("That change was already decided or undone.".into()));
            }
            crate::improve::improve_change_decide(app.clone(), id, ok).await?
        }
    }
    Ok(phone_card(&app.state::<Db>()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::improve::Track;

    #[test]
    fn controls_are_start_stop_approve_and_reject() {
        assert_eq!(parse(&json!({ "action": "start" })).unwrap(), Action::Start);
        assert_eq!(parse(&json!({ "action": "stop" })).unwrap(), Action::Stop);
        assert_eq!(parse(&json!({ "action": "approve", "id": "c1" })).unwrap(), Action::Decide { id: "c1".into(), ok: true });
        assert_eq!(parse(&json!({ "action": "reject", "id": "c1" })).unwrap(), Action::Decide { id: "c1".into(), ok: false });
        assert!(parse(&json!({ "action": "approve" })).is_err(), "needs a change");
        assert!(parse(&json!({ "action": "undo", "id": "c1" })).is_err(), "not a phone action");
        assert!(parse(&json!({})).is_err());
    }

    #[test]
    fn the_card_lists_running_and_waiting_changes() {
        let db = Db::open_in_memory().unwrap();
        let card = phone_card(&db);
        assert_eq!(card["running"], false);
        assert_eq!(card["waitingCount"], 0);
        db.improve_init().unwrap();
        for i in 0..7 {
            let id = db.improve_propose(Track::Code, &format!("Change {i}"), "a", "b").unwrap();
            db.with_conn(|c| {
                c.execute("UPDATE improve_changes SET state = 'waiting' WHERE id = ?1", [&id])?;
                Ok(())
            })
            .unwrap();
        }
        db.improve_propose(Track::Settings, "Still testing", "a", "b").unwrap();
        db.improve_set_running(true).unwrap();
        let card = phone_card(&db);
        assert_eq!(card["running"], true);
        assert_eq!(card["waitingCount"], 7);
        assert_eq!(card["waiting"].as_array().unwrap().len(), PHONE_WAITING);
        assert_eq!(card["waiting"][0]["track"], "code");
        assert!(card["waiting"][0].get("before").is_none(), "no code or settings in the snapshot");
    }
}
