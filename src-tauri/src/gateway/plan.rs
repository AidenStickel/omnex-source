//! Planning (preflight): budget, privacy firewall and the context sent to the model.

use super::*;

// ---------- planning (preflight) ----------

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ContextSummary {
    pub messages_sent: usize,
    pub messages_dropped: usize,
    pub text_attachments: usize,
    pub images: usize,
    pub system_chars: usize,
    pub context_tokens: u64,
    pub memories: usize,
    pub doc_chunks: usize,
    pub summary_used: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preflight {
    pub provider_label: String,
    pub kind: Kind,
    pub model: String,
    pub est_input_tokens: u64,
    pub est_cost_usd: Option<f64>,
    pub price_known: bool,
    pub budget: BudgetStatus,
    pub findings: Vec<Finding>,
    pub blocked: Option<String>,
    pub needs_consent: bool,
    pub context: ContextSummary,
    pub warnings: Vec<String>,
}

pub struct Plan {
    pub def: &'static ProviderDef,
    pub endpoint: String,
    pub kind: Kind,
    pub request: ChatRequest,
    pub preflight: Preflight,
    /// 5.12 (CHAT-19): keys of every sensitive match in the outgoing text (see firewall::approve).
    pub sensitive_keys: Vec<String>,
}

impl Plan {
    /// 5.12 (CHAT-19): the person agreed (Send anyway or Redact) to what this plan sends; later messages
    /// in the chat only ask about new sensitive data.
    pub fn remember_consent(&self, conversation_id: &str, privacy: Privacy) {
        if privacy != Privacy::Check {
            firewall::approve(conversation_id, &self.sensitive_keys);
        }
    }
}

/// New user input not yet stored.
pub struct Pending<'a> {
    pub text: &'a str,
    pub attachment_ids: &'a [String],
}

fn attachment_block(name: &str, text: &str) -> String {
    format!("\n\n<attachment name=\"{}\">\n{}\n</attachment>", name.replace('"', "'"), text)
}

/// Builds the outgoing request from conversation history (+ optional new
/// input) under the model's context budget, newest messages first.
pub fn build_plan(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    pending: Option<Pending<'_>>,
) -> AppResult<Plan> {
    build_plan_skipping(app, conversation_id, provider_id, model, pending, None)
}

/// `build_plan` that leaves out one stored message (Retry plans without the answer it replaces).
pub fn build_plan_skipping(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    pending: Option<Pending<'_>>,
    skip_message: Option<&str>,
) -> AppResult<Plan> {
    let db = app.state::<Db>();
    // 2026-12-28: Smart pick is resolved in the window per message; one that still arrives runs on the local smart model.
    let (provider_id, model) = &providers::resolve_smart(provider_id, model, |k| db.setting_get(k).ok().flatten(), true);
    let (provider_id, model) = (provider_id.as_str(), model.as_str());
    let d = providers::def(provider_id).ok_or_else(|| AppError::Invalid(providers::unknown_message(provider_id)))?;
    if model.trim().is_empty() {
        return Err(AppError::Invalid("Choose a model first.".into()));
    }
    let ep = endpoint(&db, d);
    let kind = providers::effective_kind(d, &ep, model);
    let model_ctx = cached_context(app, d, model);
    let speed = providers::tuning::current().speed;
    let max_tokens = if providers::is_local_compat(d.id) { local_answer_cap(model_ctx, &speed) } else { max_output(d, model) };
    let ollama_ctx = if d.api == providers::Api::Ollama { providers::tuning::ollama_ctx_for(model) } else { 0 };
    let (ctx_tokens, reserve) = plan_window(d.api, model_ctx, max_tokens, &speed, ollama_ctx);
    let mut system: Option<String> = crate::context::system_prompt(&db, conversation_id, kind)?;
    // 5.12 (CHAT-40): temporary chats send no memories (context::system_prompt), so none are counted.
    let temporary = !conversation_id.is_empty() && db.conversation_flags(conversation_id)?.0;
    let memories_used = if temporary {
        0
    } else if conversation_id.is_empty() {
        db.memories(None, true)?.iter().filter(|m| crate::context::allowed(m, kind)).count()
    } else {
        let pid = db.project_of_conversation(conversation_id)?.map(|p| p.id);
        db.memories(pid.as_deref(), true)?.iter().filter(|m| crate::context::allowed(m, kind)).count()
    };
    // Knowledge base (65): relevant excerpts for the newest user text.
    let query_text = match &pending {
        Some(p) => p.text.to_string(),
        None => db.messages(conversation_id)?.iter().rev().find(|m| m.role == "user").map(|m| m.content.clone()).unwrap_or_default(),
    };
    // Local AI skills: names and descriptions, or the full skill after `/skill-name` (home models only).
    if kind == Kind::Local
        && let Some(block) = crate::local_skills::chat_block(&db, conversation_id, &query_text, &format!("{provider_id}::{model}"), system.as_deref().unwrap_or(""))
    {
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    let kb = crate::context::knowledge_for(&db, conversation_id, kind, &query_text)?;
    if !kb.is_empty() {
        let block = crate::knowledge::context_block(&kb);
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    // Brain: voice commands, fixes and skills the system prompt doesn't carry yet, cut to this model's window.
    let brain_model = crate::brain::switch::ModelRef { provider_id: provider_id.into(), model: model.into() };
    if let Some(block) = crate::brain::chat_block(&db, conversation_id, kind, &brain_model, ctx_tokens, &query_text) {
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    // 5.14 (N187): passages from the offline library, when the Library switch is on for this message.
    if let Some(lib) = crate::library::peek(conversation_id).filter(|p| !p.is_empty()) {
        let block = crate::context::library_block(&lib);
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    // 5.9: what the person shared from their phone for this message (phonectx.rs).
    if let Some(block) = crate::phonectx::peek(conversation_id) {
        system = Some(match system {
            Some(s) => format!("{s}

{block}"),
            None => block,
        });
    }
    // 5.9: the code runner guide, when Code & files is on for this chat (runner.rs).
    if crate::runner::on(&db, conversation_id) {
        system = Some(match system {
            Some(s) => format!("{s}

{}", crate::runner::GUIDE),
            None => crate::runner::GUIDE.to_string(),
        });
    }
    // 5.6: web research results for this turn (see research.rs).
    if let Some(web) = crate::research::peek(conversation_id).filter(|w| !w.is_empty()) {
        let mut block = crate::research::context_block(&web);
        if crate::research::is_deep(conversation_id) {
            block.push_str("\n\n");
            block.push_str(crate::research::DEEP_REPORT);
        }
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    let mut summary = ContextSummary {
        context_tokens: ctx_tokens,
        system_chars: system.as_ref().map_or(0, |s| s.len()),
        memories: memories_used,
        doc_chunks: kb.len(),
        ..Default::default()
    };
    let window = ctx_tokens.saturating_sub(reserve);
    let system_tokens = pricing::estimate_tokens(system.as_deref().unwrap_or(""));
    let mut budget_left = window.saturating_sub(system_tokens);
    // 5.12 (CHAT-23, CHAT-29): set when the message can't be sent as it is (blocks the request).
    let mut too_big: Option<String> = None;
    let claude_images = matches!(d.api, providers::Api::Anthropic | providers::Api::CliClaude);
    // N207: home models get large pictures shrunk too (senses.rs).
    let local_images = kind == Kind::Local;
    let fit = |media_type: String, base64: String, name: &str, too_big: &mut Option<String>| -> Option<ImagePart> {
        if !claude_images && !local_images {
            return Some(ImagePart { media_type, base64 });
        }
        let fitted = if claude_images { attachments::fit_image_for_claude(&media_type, &base64) } else { attachments::fit_image(&media_type, &base64, crate::senses::LOCAL_IMAGE_BYTES, "a home model") };
        match fitted {
            Ok(Some((m, b))) => Some(ImagePart { media_type: m, base64: b }),
            Ok(None) => Some(ImagePart { media_type, base64 }),
            Err(e) => {
                too_big.get_or_insert(format!("{name}: {e}"));
                None
            }
        }
    };

    // Collect candidate turns oldest → newest.
    let history: Vec<Message> = db.messages(conversation_id)?;
    let mut turns: Vec<(Role, String, Vec<String>)> = Vec::new(); // role, text, attachment message id
    let mut turn_msgs: Vec<&Message> = Vec::new(); // the stored message of each turn
    for m in history.iter().filter(|m| Some(m.id.as_str()) != skip_message) {
        let role = match m.role.as_str() {
            "user" => Role::User,
            "assistant" => Role::Assistant,
            _ => continue,
        };
        if role == Role::Assistant && (m.content.trim().is_empty() || m.status == "streaming") {
            continue;
        }
        let atts = if m.attachments.is_empty() { vec![] } else { vec![m.id.clone()] };
        turns.push((role, m.content.clone(), atts));
        turn_msgs.push(m);
    }

    let mut pending_atts = Vec::new();
    let mut new_user: Option<ChatMessage> = None;
    if let Some(p) = &pending {
        for id in p.attachment_ids {
            let row = db.attachment_pending(id)?.ok_or_else(|| AppError::Invalid("Attachment not found or already sent.".into()))?;
            pending_atts.push(row);
        }
        let mut text = p.text.to_string();
        let mut images = Vec::new();
        for a in &pending_atts {
            match attachments::load(&a.path, &a.info.name, &a.info.kind, &a.info.mime)? {
                Loaded::Text { name, text: t } => {
                    text.push_str(&attachment_block(&name, &t));
                    summary.text_attachments += 1;
                }
                Loaded::Image { media_type, base64 } => {
                    if let Some(img) = fit(media_type, base64, &a.info.name, &mut too_big) {
                        images.push(img);
                        summary.images += 1;
                    }
                }
            }
        }
        if text.trim().is_empty() && !images.is_empty() {
            text = "(image attached)".into();
        }
        let cost = pricing::estimate_tokens(&text) + images.len() as u64 * 1_600;
        // 5.12 (CHAT-23): the new message alone must fit, or the provider rejects it after the upload.
        if cost > budget_left {
            too_big.get_or_insert(over_window_message(system_tokens + cost, window));
        }
        budget_left = budget_left.saturating_sub(cost);
        new_user = Some(ChatMessage { role: Role::User, text, images });
    }

    // Newest-first fill. The latest stored user turn keeps its images when there is no pending input.
    let mut picked: Vec<ChatMessage> = Vec::new();
    let latest_user_idx = turns.iter().rposition(|t| t.0 == Role::User);
    for (i, (role, text, att_ids)) in turns.iter().enumerate().rev() {
        let mut full = text.clone();
        let mut images = Vec::new();
        for mid in att_ids {
            for a in db.attachments_for_message(mid)? {
                match attachments::load(&a.path, &a.info.name, &a.info.kind, &a.info.mime) {
                    Ok(Loaded::Text { name, text: t }) => {
                        full.push_str(&attachment_block(&name, &t));
                        summary.text_attachments += 1;
                    }
                    Ok(Loaded::Image { media_type, base64 }) if new_user.is_none() && Some(i) == latest_user_idx => {
                        if let Some(img) = fit(media_type, base64, &a.info.name, &mut too_big) {
                            images.push(img);
                            summary.images += 1;
                        }
                    }
                    Ok(Loaded::Image { .. }) => full.push_str("\n[image attached earlier]"),
                    Err(_) => full.push_str(&format!("\n[attachment {} is missing]", a.info.name)),
                }
            }
        }
        let cost = pricing::estimate_tokens(&full) + images.len() as u64 * 1_600;
        if cost > budget_left && (!picked.is_empty() || new_user.is_some()) {
            summary.messages_dropped = i + 1;
            break;
        }
        if cost > budget_left {
            // Retry: the latest message itself is over the window.
            too_big.get_or_insert(over_window_message(system_tokens + cost, window));
        }
        budget_left = budget_left.saturating_sub(cost);
        picked.push(ChatMessage { role: *role, text: full, images });
    }
    picked.reverse();
    if let Some(u) = new_user {
        picked.push(u);
    }
    while picked.first().is_some_and(|m| m.role == Role::Assistant) {
        picked.remove(0);
        summary.messages_dropped += 1;
    }
    if picked.is_empty() || picked.last().map(|m| m.role) != Some(Role::User) {
        return Err(AppError::Invalid("Nothing to send.".into()));
    }
    summary.messages_sent = picked.len();

    // Context Transfer (63): when older turns don't fit, carry the stored summary.
    // 5.12 (CHAT-25): only when it covers every dropped message; otherwise a zero-token extractive
    // summary of the dropped messages is made for this request.
    let mut summary_note = None;
    if summary.messages_dropped > 0 {
        let dropped_n = summary.messages_dropped;
        let (text, covered, model_name) = match crate::context::summary(&db, conversation_id)? {
            Some((t, c, m)) if c >= dropped_n as i64 => (t, c, m),
            older => {
                let dropped: Vec<Message> = turn_msgs.iter().take(dropped_n).map(|m| (*m).clone()).collect();
                if let Some((_, c, _)) = older {
                    summary_note = Some(format!("The saved summary covers {c} messages but {dropped_n} were dropped, so Omnex summarized the dropped ones itself (no AI). Summarize again to update it."));
                }
                (cap_summary(&crate::context::extractive_summary(&dropped)), dropped.len() as i64, "Omnex extractive (no AI)".to_string())
            }
        };
        let block = format!("Summary of the earlier conversation ({covered} messages, written by {model_name}):\n{text}");
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
        summary.summary_used = true;
        summary.system_chars = system.as_ref().map_or(0, |s| s.len());
    }

    // ---- estimates and policy ----
    let outgoing: String = system.iter().cloned().chain(picked.iter().map(|m| m.text.clone())).collect::<Vec<_>>().join("\n");
    let est_input = pricing::estimate_tokens(&outgoing) + summary.images as u64 * 1_600;
    let price = pricing::price(&db, d.id, model, kind);
    let est_cost = price.map(|p| pricing::cost(p, est_input, 500));
    let budget = pricing::budget_status(&db)?;
    let mut warnings = Vec::new();
    let mut blocked = None;

    if kind == Kind::Cloud && offline(&db) {
        blocked = Some("Offline mode is on. Cloud models are blocked; use a local model or turn offline mode off.".to_string());
    }
    if blocked.is_none() && kind == Kind::Cloud && crate::context::project_offline_only(&db, conversation_id)? {
        blocked = Some("This project is set to offline only. Use a local model.".to_string());
    }
    if blocked.is_none() {
        blocked = too_big;
    }
    if blocked.is_none() && d.needs_key && !key_for(&db,d).map(|s|s.is_some()).unwrap_or(false) {
        blocked = Some(format!("No API key saved for {}. Add one in Connections.", d.label));
    }
    if providers::is_subscription(d) {
        warnings.push(format!("Runs through {} using your plan's usage limits; no per-request cost.", d.label));
    } else if blocked.is_none() && kind == Kind::Cloud {
        if let Some(limit) = budget.limit_usd {
            if budget.spent_usd >= limit {
                blocked = Some(format!("Monthly budget reached (${:.2} of ${:.2}). Raise it in Settings to continue.", budget.spent_usd, limit));
            } else if let Some(c) = est_cost
                && budget.spent_usd + c > limit
            {
                blocked = Some(format!("This request (~${c:.4}) would exceed the monthly budget (${:.2} left).", limit - budget.spent_usd));
            }
        }
        if price.is_none() {
            warnings.push(format!("No price is set for {model}, so its cost can't be counted toward the budget. Add one in Settings → Spending."));
        }
    }
    if kind == Kind::Cloud && d.kind == Kind::Local {
        warnings.push("This local server is sending the request to a cloud-hosted model.".into());
    }
    if summary.messages_dropped > 0 {
        warnings.push(format!("{} older messages don't fit this model's context and won't be sent.", summary.messages_dropped));
    }
    warnings.extend(summary_note);
    let (findings, sensitive_keys) = if kind == Kind::Cloud && firewall_on(&db) { firewall::scan_unapproved(conversation_id, &outgoing) } else { (vec![], vec![]) };
    if !findings.is_empty() {
        // 5.8.4 (N110): counted in Account health (the matches themselves are never logged).
        let _ = db.audit("privacy.firewall", &format!("{} finding(s)", findings.len()));
    }
    let needs_consent = !findings.is_empty();

    let session = cli_session_plan(&db, d, conversation_id, pending.is_some())?;
    if let Some(s) = &session
        && s.resume
    {
        // The CLI session already holds the history: send only the new message.
        picked.drain(..picked.len().saturating_sub(1));
    }
    let thinking = db.conversation_flags(conversation_id)?.2;
    let request = ChatRequest { model: model.to_string(), system, messages: picked, max_tokens, session, thinking };
    Ok(Plan {
        def: d,
        endpoint: ep,
        kind,
        request,
        preflight: Preflight {
            provider_label: d.label.into(),
            kind,
            model: model.into(),
            est_input_tokens: est_input,
            est_cost_usd: est_cost,
            price_known: price.is_some(),
            budget,
            findings,
            blocked,
            needs_consent,
            context: summary,
            warnings,
        },
        sensitive_keys,
    })
}
