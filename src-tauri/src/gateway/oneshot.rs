//! One-shot calls: writing style, memory suggestions and the shared one_shot helpers.

use super::*;

// ---------- 5.8 (N62): a writing style from your own sample ----------

/// Describes the writing style of a sample, as instructions an AI can follow.
#[tauri::command]
pub async fn style_from_sample(app: AppHandle, provider_id: String, model: String, sample: String) -> AppResult<String> {
    let sample: String = sample.chars().take(8000).collect();
    if sample.trim().len() < 80 {
        return Err(AppError::Invalid("Paste a longer sample (a few paragraphs you wrote).".into()));
    }
    let system = "You describe writing styles. Reply with ONLY 3 to 6 short imperative sentences an AI can follow to write in this style (tone, sentence length, structure, vocabulary, formatting). No preamble, no quotes from the sample.";
    let (text, _) = one_shot(&app, "", &provider_id, &model, system, &format!("Writing sample:\n{sample}"), false).await?;
    Ok(text.trim().chars().take(2000).collect())
}

// ---------- 5.8 (N53): memory suggestions from a chat ----------

/// Facts from this chat worth remembering across chats, for you to review (nothing is saved here).
#[tauri::command]
pub async fn memory_suggest(app: AppHandle, conversation_id: String, provider_id: String, model: String) -> AppResult<Vec<String>> {
    let db = app.state::<Db>();
    if db.conversation_flags(&conversation_id)?.0 {
        return Err(AppError::Invalid("Temporary chats don't make memories.".into()));
    }
    let msgs = db.messages(&conversation_id)?;
    let mut text = String::new();
    for m in msgs.iter().rev().filter(|m| m.role != "system").take(24).collect::<Vec<_>>().into_iter().rev() {
        let body: String = m.content.chars().take(1500).collect();
        text.push_str(&format!("{}: {}

", if m.role == "user" { "User" } else { "AI" }, body));
    }
    if text.trim().is_empty() {
        return Ok(vec![]);
    }
    let system = "You pick what an assistant should remember about the user across chats. From the conversation, list up to 6 durable facts: the user's preferences, decisions, requirements, projects and context. Skip one-off details and anything sensitive (passwords, keys, health, money details). One short fact per line, no numbering. Reply NONE if nothing is worth remembering.";
    // 5.12 (CHAT-04): the real chat id, so an offline-only project applies.
    let (reply, _) = one_shot(&app, &conversation_id, &provider_id, &model, system, &text, false).await?;
    Ok(reply
        .lines()
        .map(|l| l.trim().trim_start_matches(|c: char| "-*0123456789.) ".contains(c)).trim().to_string())
        .filter(|l| l.len() > 3 && !l.eq_ignore_ascii_case("none"))
        .take(6)
        .collect())
}

// ---------- conversation summaries (64) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SummaryResult {
    pub summary: String,
    pub covered: i64,
    pub model: String,
    pub usage: Option<UsageInfo>,
}

/// One non-streamed request through the same policy checks as chat
/// (offline switch, project offline mode, API key, budget, privacy firewall).
pub async fn one_shot(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    system: &str,
    user_text: &str,
    allow_sensitive: bool,
) -> AppResult<(String, Usage)> {
    let r = one_shot_detailed(app, conversation_id, provider_id, model, Some(system), user_text, allow_sensitive)
        .await
        .map_err(|e| AppError::Invalid(e.message()))?;
    Ok((r.text, r.usage))
}

/// Why a one-shot request did not produce an answer.
#[derive(Debug, Clone)]
pub enum CallError {
    /// Omnex refused before sending (offline, budget, privacy, unknown model...).
    Policy(String),
    /// The provider failed; the variant tells whether a fallback may help.
    Provider(ProviderError),
}

impl CallError {
    pub fn message(&self) -> String {
        match self {
            CallError::Policy(m) => m.clone(),
            CallError::Provider(e) => e.message(),
        }
    }
}

/// Result of `one_shot_detailed`.
pub struct OneShot {
    pub text: String,
    pub usage: Usage,
    pub cost_usd: Option<f64>,
    pub latency_ms: i64,
}

/// `one_shot` with classified errors, cost and latency (used by Multi-AI, 4.9).
/// Same policy order as chat: offline switch, project offline-only, budget,
/// privacy firewall, API key.
pub async fn one_shot_detailed(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    system: Option<&str>,
    user_text: &str,
    allow_sensitive: bool,
) -> Result<OneShot, CallError> {
    one_shot_inner(app, conversation_id, provider_id, model, system, user_text, allow_sensitive, vec![], "", None).await
}

/// Voice control: one quick request with thinking off and a short answer (local models answer in about a
/// second this way). Same policy checks as `one_shot`.
pub async fn one_shot_fast(app: &AppHandle, provider_id: &str, model: &str, system: &str, user_text: &str, max_tokens: u32) -> AppResult<String> {
    let r = one_shot_inner(app, "", provider_id, model, Some(system), user_text, false, vec![], "off", Some(max_tokens)).await.map_err(|e| AppError::Invalid(e.message()))?;
    Ok(r.text)
}

/// N207: counts the pending pictures and refuses them for a home model that can't see.
pub(super) async fn check_local_pictures(app: &AppHandle, provider_id: &str, model: &str, attachment_ids: &[String]) -> AppResult<()> {
    if attachment_ids.is_empty() {
        return Ok(());
    }
    let db = app.state::<Db>();
    let pictures = attachment_ids.iter().filter(|id| db.attachment_pending(id).ok().flatten().is_some_and(|a| a.info.kind == "image")).count();
    crate::senses::check_pictures(&db, provider_id, model, pictures).await
}

/// N207: a picture question to a home model with thinking off and a short answer (local eyes).
pub async fn one_shot_images_fast(app: &AppHandle, provider_id: &str, model: &str, system: &str, user_text: &str, images: Vec<ImagePart>, max_tokens: u32) -> AppResult<String> {
    let r = one_shot_inner(app, "", provider_id, model, Some(system), user_text, false, images, "off", Some(max_tokens)).await.map_err(|e| AppError::Invalid(e.message()))?;
    Ok(r.text)
}

/// 5.11: a one-shot request with pictures (browser tasks send a screenshot when the AI asks to look).
/// Same policy checks as `one_shot`. 5.12 (BRW-01): `allow_sensitive` is the browser's own consent
/// (Browser → Setup → Private details); otherwise the browser redacts findings before calling.
pub async fn one_shot_images(app: &AppHandle, provider_id: &str, model: &str, system: &str, user_text: &str, images: Vec<ImagePart>, allow_sensitive: bool) -> AppResult<String> {
    let r = one_shot_inner(app, "", provider_id, model, Some(system), user_text, allow_sensitive, images, "", None).await.map_err(|e| AppError::Invalid(e.message()))?;
    Ok(r.text)
}

#[allow(clippy::too_many_arguments)]
async fn one_shot_inner(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    system: Option<&str>,
    user_text: &str,
    allow_sensitive: bool,
    images: Vec<ImagePart>,
    thinking: &str,
    max_tokens: Option<u32>,
) -> Result<OneShot, CallError> {
    let _account_guard=crate::accounts::request_guard();
    let db = app.state::<Db>();
    let pol = |m: &str| CallError::Policy(m.to_string());
    let d = providers::def(provider_id).ok_or_else(|| pol("Unknown provider."))?;
    if model.trim().is_empty() {
        return Err(pol("Choose a model first."));
    }
    if d.kind == Kind::Mock && !providers::mock_models().iter().any(|m| m.id == model) {
        return Err(pol("Unknown mock model."));
    }
    let ep = endpoint(&db, d);
    let kind = providers::effective_kind(d, &ep, model);
    if kind == Kind::Cloud {
        if offline(&db) {
            return Err(pol("Offline mode is on. Use a local model."));
        }
        if crate::context::project_offline_only(&db, conversation_id).map_err(|e| pol(&e.to_string()))? {
            return Err(pol("This project is set to offline only. Use a local model."));
        }
        let b = pricing::budget_status(&db).map_err(|e| pol(&e.to_string()))?;
        let outgoing = format!("{}\n{}", system.unwrap_or(""), user_text);
        if !providers::is_subscription(d)
            && let Some(limit) = b.limit_usd
        {
            if b.spent_usd >= limit {
                return Err(pol("Monthly budget reached."));
            }
            // 5.12 (CHAT-37): the same estimated-cost check as chat (build_plan).
            let est_input = pricing::estimate_tokens(&outgoing) + images.len() as u64 * 1_600;
            if let Some(c) = pricing::price(&db, d.id, model, kind).map(|p| pricing::cost(p, est_input, 500))
                && b.spent_usd + c > limit
            {
                return Err(pol(&format!("This request (~${c:.4}) would exceed the monthly budget (${:.2} left).", limit - b.spent_usd)));
            }
        }
        if firewall_on(&db) && !allow_sensitive && !firewall::scan(&outgoing).is_empty() {
            return Err(pol("PRIVACY_CONSENT_REQUIRED: The conversation contains sensitive data. Use a local model or allow it."));
        }
    }
    if d.needs_key && !key_for(&db,d).map(|s|s.is_some()).unwrap_or(false) {
        return Err(pol(&format!("No API key saved for {}. Add one in Connections.", d.label)));
    }
    let req = ChatRequest {
        model: model.into(),
        system: system.filter(|s| !s.trim().is_empty()).map(str::to_string),
        messages: vec![ChatMessage { role: Role::User, text: user_text.into(), images }],
        max_tokens: max_tokens.unwrap_or_else(|| max_output(d, model).min(4_096).max(if d.api == providers::Api::Anthropic { 4_096 } else { 0 })),
        session: None,
        thinking: thinking.to_string(),
    };
    let cancel = AtomicBool::new(false);
    let mut text = String::new();
    let started = Instant::now();
    let outcome = if d.kind == Kind::Mock {
        let force = db.setting_get("dev.mockError").ok().flatten().as_deref() == Some("1");
        let mut sink = |t: &str| if !providers::split_reasoning(t).0 { text.push_str(t) };
        mock_stream(&req, force, &cancel, &mut sink).await
    } else {
        let key = key_for(&db,d).map_err(|e| CallError::Provider(ProviderError::Auth(e.to_string())))?;
        let mut sink = |t: &str| if !providers::split_reasoning(t).0 { text.push_str(t) };
        providers::stream_chat(d, &ep, key.as_deref(), &req, &cancel, &mut sink).await
    };
    let latency_ms = started.elapsed().as_millis() as i64;
    let outcome = match outcome {
        Ok(o) => o,
        Err(e) => {
            if crate::limits::is_limit(&e) {
                crate::limits::record(&db, d.id, &e);
            }
            return Err(CallError::Provider(e));
        }
    };
    let price = pricing::price(&db, d.id, model, kind);
    let cost = price.map(|p| pricing::cost(p, outcome.usage.input_tokens.unwrap_or(0), outcome.usage.output_tokens.unwrap_or(0)));
    let kind_s = match kind {
        _ if providers::is_subscription(d) => "plan",
        Kind::Cloud => "cloud",
        Kind::Local => "local",
        Kind::Mock => "mock",
    };
    db.with_conn(|c| {
        c.execute(
            "INSERT INTO usage_events (conversation_id, provider_id, model, kind, input_tokens, output_tokens, cost_usd, priced, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            rusqlite::params![
                conversation_id,
                d.id,
                model,
                kind_s,
                outcome.usage.input_tokens.map(|x| x as i64),
                outcome.usage.output_tokens.map(|x| x as i64),
                cost,
                cost.is_some() as i64,
                crate::storage::now_ms()
            ],
        )?;
        Ok(())
    })
    .map_err(|e| pol(&e.to_string()))?;
    // 5.12 (CHAT-37): soft budgets warn at 80% and 100% for one-shot requests too.
    if cost.is_some_and(|c| c > 0.0) {
        crate::rotation::after_usage(&db);
    }
    if outcome.finish == Finish::Refusal {
        return Err(pol("The model declined this request."));
    }
    Ok(OneShot { text, usage: outcome.usage, cost_usd: cost, latency_ms })
}
