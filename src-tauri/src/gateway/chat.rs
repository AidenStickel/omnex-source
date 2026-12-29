//! Chat commands: preflight, send, research, regenerate, cancel.

use super::*;

// ---------- chat commands ----------

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Privacy {
    #[default]
    Check,
    Allow,
    Redact,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendResult {
    pub stream_id: String,
    pub before: Vec<Message>,
    pub assistant_message: Message,
    /// 5.14 (N187): the library passages this answer was given (shown under it with Read buttons).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub library: Vec<crate::library::Passage>,
}

const MAX_PROMPT_CHARS: usize = 100_000;

fn clean_input(content: &str, privacy: Privacy) -> AppResult<String> {
    let c = content.trim().to_string();
    if c.chars().count() > MAX_PROMPT_CHARS {
        return Err(AppError::Invalid("Message is too long.".into()));
    }
    Ok(if privacy == Privacy::Redact { firewall::redact(&c) } else { c })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn chat_preflight(
    app: AppHandle,
    conversation_id: Option<String>,
    provider_id: String,
    model: String,
    content: String,
    attachment_ids: Vec<String>,
    privacy: Option<Privacy>,
) -> AppResult<Preflight> {
    let content = clean_input(&content, privacy.unwrap_or_default())?;
    // A brand-new chat has no history yet: plan against an empty conversation.
    let conv = conversation_id.unwrap_or_default();
    attachments::warm_docs(&app.state::<Db>(), &conv, &attachment_ids).await; // N195 (CHAT-24)
    let plan = build_plan(&app, &conv, &provider_id, &model, Some(Pending { text: &content, attachment_ids: &attachment_ids }))?;
    Ok(plan.preflight)
}

/// 5.6: runs a web search for this turn and stashes the sources for build_plan.
/// The query leaves this computer, so the offline switch, offline-only
/// projects and the privacy firewall all apply first.
pub async fn research_for(app: &AppHandle, conversation_id: &str, content: &str, privacy: Privacy) -> AppResult<usize> {
    let db = app.state::<Db>();
    if offline(&db) {
        return Err(AppError::Invalid("Web research is off while offline mode is on.".into()));
    }
    if crate::context::project_offline_only(&db, conversation_id)? {
        return Err(AppError::Invalid("This project is offline-only, so web research is off.".into()));
    }
    if privacy == Privacy::Check && !firewall::scan(content).is_empty() {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This message contains sensitive data, so it wasn't sent to the web search. Review it before sending.".into()));
    }
    let sources = crate::research::web(content).await?;
    let n = sources.len();
    let _ = db.audit("research.web", &format!("{n} sources"));
    crate::research::stash(conversation_id, sources);
    Ok(n)
}

/// 5.8 (N59): deep research. The AI plans several searches, Omnex runs them and reads the pages, and the
/// answer is a cited report. Same offline, project and privacy rules as web research.
pub async fn deep_research_for(app: &AppHandle, conversation_id: &str, provider_id: &str, model: &str, content: &str, privacy: Privacy) -> AppResult<usize> {
    research_for(app, conversation_id, content, privacy).await?; // checks the rules and gets the first sources
    let first = crate::research::peek(conversation_id).unwrap_or_default();
    let planner = "You plan web research. Reply with ONLY 3 to 5 web search queries that together cover the user's question from different angles (facts, recent news, comparisons, criticism), one per line, no numbering, no other text.";
    let queries = match one_shot(app, conversation_id, provider_id, model, planner, content, privacy == Privacy::Allow).await {
        Ok((reply, _)) => crate::research::plan_queries(&reply, content),
        Err(_) => vec![],
    };
    let batches = futures_util::future::join_all(queries.iter().map(|q| crate::research::web(q))).await;
    let mut all = vec![first];
    all.extend(batches.into_iter().filter_map(Result::ok));
    let merged = crate::research::merge(all, 12);
    let n = merged.len();
    let _ = app.state::<Db>().audit("research.deep", &format!("{} searches, {n} sources", queries.len() + 1));
    crate::research::stash(conversation_id, merged);
    crate::research::mark_deep(conversation_id);
    Ok(n)
}

async fn start(app: AppHandle, conversation_id: String, plan: Plan, pending: Option<(String, Vec<String>)>, on_event: Channel<ChatEvent>) -> AppResult<SendResult> {
    if let Some(reason) = &plan.preflight.blocked {
        return Err(AppError::Invalid(reason.clone()));
    }
    let db = app.state::<Db>();
    let (text, atts) = match &pending {
        Some((t, a)) => (Some(t.as_str()), a.as_slice()),
        None => (None, &[][..]),
    };
    let ex = db.begin_exchange(&conversation_id, text, atts, plan.def.id, &plan.request.model)?;
    let stream_id = crate::storage::new_id();
    let (sid, mid, cid, app2) = (stream_id.clone(), ex.assistant.id.clone(), conversation_id.clone(), app.clone());
    let sink: Sink = Arc::new(move |e| {
        let _ = on_event.send(e);
    });
    tauri::async_runtime::spawn(async move {
        run(&app2, plan, cid, mid, sid, sink).await;
    });
    Ok(SendResult { stream_id, before: ex.before, assistant_message: ex.assistant, library: vec![] })
}

/// 5.4 Omnex Mobile: starts a chat turn for the phone (live link or relay)
/// through the same path as the desktop composer, so the privacy firewall,
/// budget, offline switch, limits and usage records all apply. Returns
/// (stream id, assistant message id); events go to `sink`.
#[allow(clippy::too_many_arguments)]
pub fn begin_chat(app: &AppHandle, conversation_id: &str, provider_id: &str, model: &str, content: &str, privacy: Privacy, attachment_ids: &[String], sink: Sink) -> AppResult<(String, String)> {
    let content = clean_input(content, privacy)?;
    if content.is_empty() && attachment_ids.is_empty() {
        return Err(AppError::Invalid("Message is empty.".into()));
    }
    let plan = build_plan(app, conversation_id, provider_id, model, Some(Pending { text: &content, attachment_ids }));
    crate::research::clear(conversation_id);
    let plan = plan?;
    if plan.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This message contains sensitive data. Choose Redact or Send anyway.".into()));
    }
    if let Some(reason) = &plan.preflight.blocked {
        return Err(AppError::Invalid(reason.clone()));
    }
    plan.remember_consent(conversation_id, privacy);
    let db = app.state::<Db>();
    let ex = db.begin_exchange(conversation_id, Some(&content), attachment_ids, plan.def.id, &plan.request.model)?;
    let stream_id = crate::storage::new_id();
    let (sid, mid, cid, app2) = (stream_id.clone(), ex.assistant.id.clone(), conversation_id.to_string(), app.clone());
    tauri::async_runtime::spawn(async move {
        run(&app2, plan, cid, mid, sid, sink).await;
    });
    Ok((stream_id, ex.assistant.id))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn chat_send(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    content: String,
    attachment_ids: Vec<String>,
    privacy: Option<Privacy>,
    web: Option<bool>,
    deep: Option<bool>,
    research_id: Option<String>,
    library: Option<bool>,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    let privacy = privacy.unwrap_or_default();
    let content = clean_input(&content, privacy)?;
    if content.is_empty() && attachment_ids.is_empty() {
        return Err(AppError::Invalid("Message is empty.".into()));
    }
    let (deep, web) = (deep.unwrap_or(false), web.unwrap_or(false));
    if deep || web {
        // 5.12 (CHAT-21): research can take a minute, so it can be stopped (chat_cancel with research_id).
        let streams = app.state::<Streams>();
        let stop_id = research_id.filter(|id| !id.trim().is_empty()).unwrap_or_else(crate::storage::new_id);
        let flag = streams.register(&stop_id, &conversation_id);
        let research = async {
            if deep {
                crate::research::clear(&conversation_id);
                deep_research_for(&app, &conversation_id, &provider_id, &model, &content, privacy).await.map(|_| ())
            } else {
                research_for(&app, &conversation_id, &content, privacy).await.map(|_| ())
            }
        };
        let r = or_stopped(&flag, research).await;
        streams.remove(&stop_id);
        if r.is_err() {
            crate::research::clear(&conversation_id);
        }
        r?;
    }
    // 5.14 (N187): the Library switch. Searched on this PC, so it works offline and in offline-only projects.
    let found = if library.unwrap_or(false) && !content.trim().is_empty() { crate::library::search_for(&app, &content).await } else { vec![] };
    crate::library::stash(&conversation_id, found.clone());
    attachments::warm_docs(&app.state::<Db>(), &conversation_id, &attachment_ids).await; // N195 (CHAT-24)
    // N207: a home model that can't see gets a clear message instead of the picture.
    check_local_pictures(&app, &provider_id, &model, &attachment_ids).await?;
    let plan = build_plan(&app, &conversation_id, &provider_id, &model, Some(Pending { text: &content, attachment_ids: &attachment_ids }));
    crate::research::clear(&conversation_id);
    crate::library::clear(&conversation_id);
    let plan = plan?;
    if plan.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This message contains sensitive data. Review it before sending.".into()));
    }
    if plan.preflight.blocked.is_none() {
        plan.remember_consent(&conversation_id, privacy);
    }
    let mut sent = start(app, conversation_id, plan, Some((content, attachment_ids)), on_event).await?;
    sent.library = found;
    Ok(sent)
}

/// 5.12 (CHAT-21): what a stopped research step returns (the composer shows it as a notice).
pub const STOPPED: &str = "STOPPED: Research stopped before the answer started.";

/// Runs the future until it finishes or the flag is set (checked every 200 ms; the future is dropped then,
/// which also drops its open web requests).
pub(super) async fn or_stopped<T>(flag: &AtomicBool, fut: impl std::future::Future<Output = AppResult<T>>) -> AppResult<T> {
    let mut fut = std::pin::pin!(fut);
    loop {
        tokio::select! {
            r = &mut fut => return r,
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if flag.load(Ordering::SeqCst) {
                    return Err(AppError::Invalid(STOPPED.into()));
                }
            }
        }
    }
}

#[tauri::command]
pub async fn chat_regenerate(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    privacy: Option<Privacy>,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    let privacy = privacy.unwrap_or_default();
    // 5.12 (CHAT-02): Redact changes only a new message, and Retry has none; it must never turn into
    // "send everything as it is".
    if privacy == Privacy::Redact {
        return Err(AppError::Invalid("Redact works on a new message only. To retry, choose Send anyway or use a local model.".into()));
    }
    // Plan first, without the answer it replaces, so a blocked request or a privacy question
    // (5.12, CHAT-20: Cancel in the privacy dialog) never deletes the old answer.
    let db = app.state::<Db>();
    attachments::warm_docs(&db, &conversation_id, &[]).await; // N195 (CHAT-24)
    let msgs = db.messages(&conversation_id)?;
    let last_answer = msgs.iter().rev().find(|m| m.role != "system").filter(|m| m.role == "assistant").map(|m| m.id.clone());
    let probe = build_plan_skipping(&app, &conversation_id, &provider_id, &model, None, last_answer.as_deref())?;
    if let Some(reason) = probe.preflight.blocked {
        return Err(AppError::Invalid(reason));
    }
    if probe.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This conversation contains sensitive data. Review it before sending.".into()));
    }
    db.pop_last_assistant(&conversation_id)?;
    let plan = build_plan(&app, &conversation_id, &provider_id, &model, None)?;
    if plan.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This conversation contains sensitive data. Review it before sending.".into()));
    }
    if plan.preflight.blocked.is_none() {
        plan.remember_consent(&conversation_id, privacy);
    }
    start(app, conversation_id, plan, None, on_event).await
}

#[tauri::command]
pub fn chat_cancel(streams: State<'_, Streams>, stream_id: String) -> bool {
    streams.cancel(&stream_id)
}
