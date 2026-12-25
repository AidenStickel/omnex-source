//! Claude Code sessions and running a planned request: stream, persist, record usage.

use super::*;

// ---------- Claude Code sessions (4.5, N13) ----------

fn chat_turns(db: &Db, conversation_id: &str) -> AppResult<i64> {
    db.with_conn(|c| {
        Ok(c.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1 AND role IN ('user','assistant') AND NOT (role = 'assistant' AND content = '')",
            [conversation_id],
            |r| r.get(0),
        )?)
    })
}

/// Bridge chats are real Claude Code sessions, so they also appear in
/// `claude --resume`. Resume when the session already holds every earlier
/// turn; otherwise start a new session seeded with the transcript.
pub(super) fn cli_session_plan(db: &Db, d: &ProviderDef, conversation_id: &str, has_pending: bool) -> AppResult<Option<providers::CliSession>> {
    if d.api != providers::Api::CliClaude || conversation_id.is_empty() {
        return Ok(None);
    }
    let (sid, turns): (Option<String>, i64) = db.with_conn(|c| {
        use rusqlite::OptionalExtension;
        Ok(c.query_row("SELECT cli_session_id, cli_session_turns FROM conversations WHERE id = ?1", [conversation_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?
            .unwrap_or((None, 0)))
    })?;
    let count = chat_turns(db, conversation_id)?;
    Ok(Some(match sid {
        Some(id) if has_pending && count > 0 && turns == count => providers::CliSession { id, resume: true },
        _ => providers::CliSession { id: crate::storage::new_id(), resume: false },
    }))
}

fn cli_session_save(db: &Db, conversation_id: &str, session: Option<&str>) {
    let turns = chat_turns(db, conversation_id).unwrap_or(0);
    let _ = db.with_conn(|c| {
        c.execute(
            "UPDATE conversations SET cli_session_id = ?2, cli_session_turns = ?3 WHERE id = ?1",
            rusqlite::params![conversation_id, session, turns],
        )?;
        Ok(())
    });
}

/// Opens this chat's Claude Code session in a terminal (`claude --resume`).
#[tauri::command]
pub fn cli_open_session(app: AppHandle, conversation_id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    let sid: Option<String> = db.with_conn(|c| {
        use rusqlite::OptionalExtension;
        Ok(c.query_row("SELECT cli_session_id FROM conversations WHERE id = ?1", [&conversation_id], |r| r.get(0)).optional()?.flatten())
    })?;
    let sid = sid.ok_or_else(|| AppError::Invalid("This chat has no Claude Code session yet. Send a message with \"Claude (your subscription)\" first.".into()))?;
    let d = providers::def("claude-cli").expect("claude-cli");
    providers::cli::open_session(providers::cli::Tool::Claude, &endpoint(&db, d), &sid).map_err(AppError::Invalid)
}

// ---------- running ----------

fn mock_reply(model: &str, prompt: &str, history_len: usize) -> String {
    let persona = match model {
        "mock-claude-style" => "Claude-style mock",
        "mock-chatgpt-style" => "ChatGPT-style mock",
        _ => "slow mock",
    };
    let preview: String = prompt.chars().take(160).collect();
    format!(
        "This is the **{persona}** answering from the Omnex test adapter. No data left your computer.\n\n\
         You wrote: \"{preview}\"\n\nI received {history_len} message(s) of context. \
         Connect Ollama, LM Studio, Claude or ChatGPT in Connections to talk to a real model. \
         Type /error to simulate a provider failure."
    )
}

pub(super) async fn mock_stream(req: &ChatRequest, force_error: bool, cancel: &AtomicBool, on_delta: &mut (dyn FnMut(&str) + Send)) -> Result<Outcome, ProviderError> {
    let prompt = req.messages.last().map(|m| m.text.as_str()).unwrap_or("");
    let reply = mock_reply(&req.model, prompt, req.messages.len());
    let delay = if req.model == "mock-slow" { 140 } else { 30 };
    let words: Vec<&str> = reply.split_inclusive(' ').collect();
    let fail_at = (force_error || prompt.trim_start().starts_with("/error")).then_some(words.len() / 3);
    for (i, w) in words.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            return Ok(Outcome { finish: Finish::Cancelled, usage: Usage::default() });
        }
        if fail_at == Some(i) {
            return Err(ProviderError::Transient("Simulated provider error (HTTP 503 from mock adapter).".into()));
        }
        tokio::time::sleep(Duration::from_millis(delay)).await;
        on_delta(w);
    }
    Ok(Outcome {
        finish: Finish::Complete,
        usage: Usage { input_tokens: Some(pricing::estimate_tokens(prompt)), output_tokens: Some(pricing::estimate_tokens(&reply)) },
    })
}

/// 5.12 (CHAT-23): why a message that can't fit the model's window is blocked.
pub(super) fn over_window_message(tokens: u64, window: u64) -> String {
    format!(
        "This message and its attachments are about {tokens} tokens, {} over what this model can take (~{window}). Remove some attachments, or pick a model with a larger context.",
        tokens.saturating_sub(window)
    )
}

/// 5.12 (CHAT-25): an on-the-fly summary keeps its newest lines within ~6,000 characters.
pub(super) fn cap_summary(text: &str) -> String {
    const MAX: usize = 6_000;
    let mut out: Vec<&str> = Vec::new();
    let mut n = 0;
    for line in text.lines().rev() {
        n += line.chars().count() + 1;
        if n > MAX {
            break;
        }
        out.push(line);
    }
    out.reverse();
    out.join("\n")
}

/// 5.12 (CHAT-12): how often a streaming answer is saved.
const PARTIAL_FLUSH: Duration = Duration::from_secs(3);

/// 5.12 (CHAT-13, CHAT-14): fills tokens the provider did not report from the planned input and the
/// streamed text. Only when something was streamed (a request refused before generating costs nothing).
/// Returns the usage and whether any part of it is an estimate.
pub(super) fn fill_usage(usage: Usage, est_input: u64, streamed: &str) -> (Usage, bool) {
    if streamed.trim().is_empty() || (usage.input_tokens.is_some() && usage.output_tokens.is_some()) {
        return (usage, false);
    }
    let filled = Usage {
        input_tokens: usage.input_tokens.or(Some(est_input)),
        output_tokens: usage.output_tokens.or(Some(pricing::estimate_tokens(streamed))),
    };
    (filled, true)
}

#[allow(dead_code)] // consumed by the automation worker (4.4)
pub struct RunResult {
    pub text: String,
    pub finish: Option<Finish>,
    pub error: Option<ProviderError>,
    pub usage: Usage,
}

/// Streams `plan` into the stored assistant message, persists the result and
/// usage, and reports events to `sink`. Used by chat and automation.
pub async fn run(app: &AppHandle, plan: Plan, conversation_id: String, message_id: String, stream_id: String, sink: Sink) -> RunResult {
    let _account_guard=crate::accounts::request_guard();
    let db = app.state::<Db>();
    let streams = app.state::<Streams>();
    let cancel = streams.register_kind(&stream_id, &conversation_id, plan.kind == Kind::Cloud);
    let started_at = Instant::now();
    sink(ChatEvent::Started { stream_id: stream_id.clone(), message_id: message_id.clone() });
    let _ = app.emit(CONVERSATION_UPDATED, serde_json::json!({ "conversationId": conversation_id }));

    let mut text = String::new();
    let mut thought = String::new();
    let result = {
        let sink2 = sink.clone();
        // 5.12 (CHAT-12): the partial answer is saved every few seconds, so closing or crashing the app
        // mid-reply keeps what arrived (startup marks it "Interrupted").
        let mut last_flush = Instant::now();
        let db2 = &db;
        let mid = message_id.as_str();
        let mut on_delta = |t: &str| {
            let (is_reasoning, t) = providers::split_reasoning(t);
            if is_reasoning {
                thought.push_str(t);
                sink2(ChatEvent::Reasoning { text: t.to_string() });
            } else {
                text.push_str(t);
                sink2(ChatEvent::Delta { text: t.to_string() });
                if last_flush.elapsed() >= PARTIAL_FLUSH {
                    last_flush = Instant::now();
                    let _ = db2.message_set_partial(mid, &text);
                }
            }
        };
        if plan.def.kind == Kind::Mock {
            let force = db.setting_get("dev.mockError").ok().flatten().as_deref() == Some("1");
            mock_stream(&plan.request, force, &cancel, &mut on_delta).await
        } else {
            match key_for(&db,plan.def) {
                Ok(key) => providers::stream_chat(plan.def, &plan.endpoint, key.as_deref(), &plan.request, &cancel, &mut on_delta).await,
                Err(e) => Err(ProviderError::Auth(e.to_string())),
            }
        }
    };

    let (status, err_text, finish, error, usage) = match result {
        Ok(o) => {
            let (status, err) = match o.finish {
                Finish::Complete => ("complete", None),
                Finish::Length => ("complete", Some("Stopped at the output limit; the answer may be incomplete.".to_string())),
                Finish::Refusal => ("error", Some("The model declined this request.".to_string())),
                Finish::Cancelled => ("cancelled", None),
            };
            (status, err, Some(o.finish), None, o.usage)
        }
        Err(e) => ("error", Some(e.message()), None, Some(e), Usage::default()),
    };
    // 5.12 (CHAT-13, CHAT-14): a cloud stream that errors, is stopped, or reports no usage still cost money.
    let (usage, estimated) = if plan.kind == Kind::Cloud && !providers::is_subscription(plan.def) {
        fill_usage(usage, plan.preflight.est_input_tokens, &format!("{thought}{text}"))
    } else {
        (usage, false)
    };
    let _ = db.finish_message(&message_id, &text, status, err_text.as_deref());
    if !thought.trim().is_empty() {
        let _ = db.message_set_reasoning(&message_id, thought.trim());
    }
    if status == "complete" {
        crate::actions::after_reply(app, &conversation_id, &message_id, &text);
    }

    // Keep the Claude Code session link (N13). A failed resume starts fresh next time.
    if let Some(s) = &plan.request.session {
        match (finish, &error) {
            (Some(Finish::Complete) | Some(Finish::Length), None) => cli_session_save(&db, &conversation_id, Some(&s.id)),
            (_, Some(_)) if s.resume => cli_session_save(&db, &conversation_id, None),
            _ => {}
        }
    }
    // Usage limits (N11): remember when the provider says it resets.
    if let Some(e) = &error
        && crate::limits::is_limit(e)
    {
        crate::limits::record(&db, plan.def.id, e);
    }

    // Usage + cost (provider-reported tokens; estimates fill gaps, see fill_usage).
    let price = pricing::price(&db, plan.def.id, &plan.request.model, plan.kind);
    let cost = match (price, usage.input_tokens, usage.output_tokens) {
        (Some(p), i, o) if i.is_some() || o.is_some() => Some(pricing::cost(p, i.unwrap_or(0), o.unwrap_or(0))),
        (Some(p), _, _) if plan.kind != Kind::Cloud => Some(pricing::cost(p, 0, 0)),
        _ => None,
    };
    let sent_anything = finish.is_some() || !text.is_empty() || usage.input_tokens.is_some();
    if sent_anything {
        let kind = match plan.kind {
            _ if providers::is_subscription(plan.def) => "plan",
            Kind::Cloud => "cloud",
            Kind::Local => "local",
            Kind::Mock => "mock",
        };
        let account = crate::accounts::selected_id(plan.def.id);
        let _ = db.record_usage(&message_id, &conversation_id, plan.def.id, &plan.request.model, kind, usage.input_tokens, usage.output_tokens, cost, account.as_deref());
        // 5.9 (N90): soft budgets warn at 80% and 100%.
        if cost.is_some_and(|c| c > 0.0) {
            crate::rotation::after_usage(&db);
        }
    }
    // Model Performance Scoring (59): one run record per answer, keyed by the message id.
    if status != "cancelled" {
        crate::scoring::record_quiet(
            &db,
            &crate::scoring::RunRecord {
                id: message_id.clone(),
                provider_id: plan.def.id.to_string(),
                model: plan.request.model.clone(),
                mode: "chat".into(),
                latency_ms: started_at.elapsed().as_millis() as i64,
                input_tokens: usage.input_tokens,
                output_tokens: usage.output_tokens,
                cost_usd: cost,
                ok: status == "complete",
                error: err_text.clone().filter(|_| status == "error"),
            },
        );
    }
    let _ = db.audit("chat.stream", &format!("{}/{} {status}", plan.def.id, plan.request.model));
    streams.remove(&stream_id);
    sink(ChatEvent::Finished {
        status: status.into(),
        error: err_text,
        usage: Some(UsageInfo { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost, estimated }),
    });
    let _ = app.emit(CONVERSATION_UPDATED, serde_json::json!({ "conversationId": conversation_id }));
    RunResult { text, finish, error, usage }
}
