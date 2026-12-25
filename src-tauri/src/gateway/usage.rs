//! Conversation summaries, usage totals, the offline switch and the subscription bridge.

use super::*;

/// Automatic Conversation Summaries (64). `provider_id == "extractive"` builds
/// a deterministic, zero-token summary instead of calling a model.
#[tauri::command]
pub async fn conversation_summarize(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    allow_sensitive: Option<bool>,
) -> AppResult<SummaryResult> {
    let db = app.state::<Db>();
    let msgs: Vec<Message> = db.messages(&conversation_id)?.into_iter().filter(|m| m.role != "system" && !m.content.trim().is_empty()).collect();
    if msgs.is_empty() {
        return Err(AppError::Invalid("Nothing to summarize yet.".into()));
    }
    let covered = msgs.len() as i64;
    let (summary, used_model, usage) = if provider_id == "extractive" {
        (crate::context::extractive_summary(&msgs), "Omnex extractive (no AI)".to_string(), None)
    } else {
        // Newest-first transcript capped at ~60k characters.
        let mut transcript = String::new();
        for m in msgs.iter().rev() {
            let line = format!("{}: {}\n\n", if m.role == "user" { "User" } else { "Assistant" }, m.content.trim());
            if transcript.len() + line.len() > 60_000 {
                break;
            }
            transcript.insert_str(0, &line);
        }
        let system = "You write compact handoff summaries of conversations so another AI model can continue the work. \
                      Use 5-12 bullet points: goals, decisions, facts established, open questions, and next steps. \
                      Never invent details. Output only the bullets.";
        let (text, usage) = one_shot(&app, &conversation_id, &provider_id, &model, system, &transcript, allow_sensitive.unwrap_or(false)).await?;
        let price = providers::def(&provider_id).map(|d| pricing::price(&db, d.id, &model, providers::effective_kind(d, &endpoint(&db, d), &model)));
        let cost = price.flatten().map(|p| pricing::cost(p, usage.input_tokens.unwrap_or(0), usage.output_tokens.unwrap_or(0)));
        (text.trim().to_string(), model.clone(), Some(UsageInfo { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost, estimated: false }))
    };
    if summary.is_empty() {
        return Err(AppError::Invalid("The model returned an empty summary.".into()));
    }
    crate::context::set_summary(&db, &conversation_id, &summary, covered, &used_model)?;
    db.audit("conversation.summarize", &format!("{conversation_id} via {used_model}"))?;
    Ok(SummaryResult { summary, covered, model: used_model, usage })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSummary {
    pub summary: String,
    pub covered: i64,
    pub model: String,
}

#[tauri::command]
pub fn conversation_summary(db: State<'_, Db>, conversation_id: String) -> AppResult<Option<StoredSummary>> {
    Ok(crate::context::summary(&db, &conversation_id)?.map(|(summary, covered, model)| StoredSummary { summary, covered, model }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyTokens {
    /// Local date, YYYY-MM-DD.
    pub day: String,
    pub tokens: i64,
}

/// Token totals per local day for the last `days` days (Bento "Tokens · 7 days" tile).
#[tauri::command]
pub fn usage_daily(db: State<'_, Db>, days: i64) -> AppResult<Vec<DailyTokens>> {
    use chrono::{Duration as CDur, Local, TimeZone};
    let days = days.clamp(1, 90);
    let today = Local::now().date_naive();
    let mut out = Vec::new();
    for i in (0..days).rev() {
        let d = today - CDur::days(i);
        let start = Local.from_local_datetime(&d.and_hms_opt(0, 0, 0).expect("midnight")).single().map(|t| t.timestamp_millis()).unwrap_or(0);
        let end = start + 86_400_000;
        let tokens: i64 = db.with_conn(|c| {
            Ok(c.query_row(
                "SELECT COALESCE(SUM(COALESCE(input_tokens,0) + COALESCE(output_tokens,0)), 0) FROM usage_events WHERE created_at >= ?1 AND created_at < ?2",
                [start, end],
                |r| r.get(0),
            )?)
        })?;
        out.push(DailyTokens { day: d.format("%Y-%m-%d").to_string(), tokens });
    }
    Ok(out)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSummary {
    pub budget: BudgetStatus,
    pub by_model: Vec<crate::storage::UsageRow>,
}

#[tauri::command]
pub fn usage_summary(db: State<'_, Db>) -> AppResult<UsageSummary> {
    let budget = pricing::budget_status(&db)?;
    let by_model = db.usage_by_model(budget.month_start)?;
    Ok(UsageSummary { budget, by_model })
}

/// Emergency Offline Switch (110). Turning it on also stops cloud streams.
#[tauri::command]
pub fn offline_set(app: AppHandle, enabled: bool) -> AppResult<()> {
    let db = app.state::<Db>();
    db.setting_set("offline.enabled", if enabled { "1" } else { "0" })?;
    db.audit("offline.set", if enabled { "on" } else { "off" })?;
    if enabled {
        crate::local_center::cancel_downloads();
        // 5.12 (CHAT-38): only cloud streams; local answers keep running.
        app.state::<Streams>().cancel_cloud();
    }
    let _ = app.emit("omnex://offline-changed", enabled);
    Ok(())
}

// ---------- subscription bridge (4.4.1) ----------

fn cli_tool(provider_id: &str) -> AppResult<(providers::cli::Tool, &'static ProviderDef)> {
    let d = providers::def(provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    let tool = providers::cli::Tool::of(d.api).ok_or_else(|| AppError::Invalid("Not a subscription-bridge provider.".into()))?;
    Ok((tool, d))
}

/// Opens a terminal running the official sign-in (`claude auth login` /
/// `codex login`). The user finishes in their browser; Omnex sees nothing.
#[tauri::command]
pub fn cli_sign_in(app: AppHandle, provider_id: String) -> AppResult<()> {
    let (tool, d) = cli_tool(&provider_id)?;
    let db = app.state::<Db>();
    providers::cli::open_sign_in(tool, &endpoint(&db, d)).map_err(AppError::Invalid)?;
    db.audit("cli.sign_in", d.id)
}

/// Opens a terminal running the official install command (user-initiated).
#[tauri::command]
pub fn cli_install(app: AppHandle, provider_id: String) -> AppResult<String> {
    let (tool, d) = cli_tool(&provider_id)?;
    providers::cli::open_install(tool).map_err(AppError::Invalid)?;
    app.state::<Db>().audit("cli.install", d.id)?;
    Ok(tool.install_command().to_string())
}
