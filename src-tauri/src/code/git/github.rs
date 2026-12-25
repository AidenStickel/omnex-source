//! GitHub through the `gh` CLI: pull requests, checks and review comments.

use super::*;

/// Opens a pull request from the worktree's current branch and returns its
/// URL. The branch must already be pushed (see [`push`]).
pub fn pr_create(
    worktree: &Path,
    title: &str,
    body: &str,
    base_branch: Option<&str>,
    draft: bool,
) -> AppResult<String> {
    let title = title.trim();
    if title.is_empty() {
        return Err(AppError::Invalid("Give the pull request a title.".into()));
    }
    let Some(head_branch) = branch(worktree) else {
        return Err(AppError::Invalid("This worktree is not on a branch, so there is nothing to open a pull request from.".into()));
    };
    if let Some(base) = base_branch {
        check_arg(base, "base branch")?;
    }
    // `--flag=value` keeps a title that starts with "-" from reading as a flag.
    let title_arg = format!("--title={title}");
    let head_arg = format!("--head={head_branch}");
    let base_arg = base_branch.map(|b| format!("--base={b}"));
    let mut args = vec!["pr", "create", title_arg.as_str(), "--body-file", "-", head_arg.as_str()];
    if let Some(base) = &base_arg {
        args.push(base);
    }
    if draft {
        args.push("--draft");
    }
    let out = gh(worktree, &args, Some(body.as_bytes()))?;
    let url = out.lines().rev().map(str::trim).find(|l| l.starts_with("http")).unwrap_or(out.trim());
    Ok(url.to_string())
}

fn run_id_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"/actions/runs/(\d+)").expect("valid regex"))
}

/// State of a check run from its status and conclusion.
fn run_state(status: &str, conclusion: &str) -> &'static str {
    if !status.is_empty() && !status.eq_ignore_ascii_case("COMPLETED") {
        return "pending";
    }
    match conclusion.to_ascii_uppercase().as_str() {
        "SUCCESS" => "pass",
        "NEUTRAL" | "SKIPPED" | "STALE" => "skipped",
        "" => "pending",
        _ => "fail",
    }
}

/// State of a commit status context.
fn context_state(state: &str) -> &'static str {
    match state.to_ascii_uppercase().as_str() {
        "SUCCESS" => "pass",
        "FAILURE" | "ERROR" => "fail",
        _ => "pending",
    }
}

/// Maps a `statusCheckRollup` array (CheckRun and StatusContext entries) to checks.
pub fn parse_checks(rollup: &Value) -> Vec<Check> {
    let Some(items) = rollup.as_array() else { return Vec::new() };
    items
        .iter()
        .filter(|item| item.is_object())
        .map(|item| {
            let text = |k: &str| item.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
            let is_context = item["__typename"].as_str() == Some("StatusContext")
                || (item.get("context").is_some() && item.get("name").is_none());
            let (name, status, url) = if is_context {
                (text("context"), context_state(&text("state")), text("targetUrl"))
            } else {
                (text("name"), run_state(&text("status"), &text("conclusion")), text("detailsUrl"))
            };
            let url = (!url.is_empty()).then_some(url);
            let run_id = url
                .as_deref()
                .and_then(|u| run_id_re().captures(u))
                .and_then(|c| c.get(1))
                .and_then(|m| m.as_str().parse().ok());
            Check {
                name: if name.is_empty() { "Unnamed check".into() } else { name },
                status: status.into(),
                url,
                run_id,
            }
        })
        .collect()
}

/// Builds [`PrInfo`] from `gh pr view --json` output.
pub(super) fn pr_info(v: &Value) -> PrInfo {
    let text = |k: &str| v[k].as_str().unwrap_or_default().to_string();
    PrInfo {
        number: v["number"].as_u64().unwrap_or(0),
        url: text("url"),
        state: text("state"),
        is_draft: v["isDraft"].as_bool().unwrap_or(false),
        checks: parse_checks(&v["statusCheckRollup"]),
        mergeable: v["mergeable"].as_str().filter(|s| !s.is_empty()).map(str::to_string),
        review_comments: v["comments"].as_array().map_or(0, |a| count(a.len())),
    }
}

/// Reads one pull request with its checks.
pub fn pr_view(worktree: &Path, number_or_url: &str) -> AppResult<PrInfo> {
    check_arg(number_or_url, "pull request")?;
    let out = gh(
        worktree,
        &[
            "pr",
            "view",
            number_or_url,
            "--json",
            "number,url,state,isDraft,mergeable,statusCheckRollup,reviewDecision,comments",
        ],
        None,
    )?;
    let v: Value = serde_json::from_str(&out)
        .map_err(|_| AppError::Invalid("GitHub sent a reply that Omnex could not read.".into()))?;
    Ok(pr_info(&v))
}

/// Marks a draft pull request as ready for review.
pub fn pr_ready(worktree: &Path, n: &str) -> AppResult<()> {
    check_arg(n, "pull request")?;
    gh(worktree, &["pr", "ready", n], None).map(|_| ())
}

/// Squash-merges a pull request and deletes its branch; with `auto` the merge
/// waits for required checks.
pub fn pr_merge(worktree: &Path, n: &str, auto: bool) -> AppResult<()> {
    check_arg(n, "pull request")?;
    let mut args = vec!["pr", "merge", n, "--squash", "--delete-branch"];
    if auto {
        args.push("--auto");
    }
    match gh(worktree, &args, None) {
        Ok(_) => Ok(()),
        Err(e) => {
            // gh merges first and tidies local branches after; in a worktree the
            // tidy step can fail although the merge itself went through.
            let merged = !auto
                && gh(worktree, &["pr", "view", n, "--json", "state", "--jq", ".state"], None)
                    .is_ok_and(|s| s.trim() == "MERGED");
            if merged { Ok(()) } else { Err(e) }
        }
    }
}

/// 5.12: closes a pull request without merging and deletes its branch on GitHub (Discard).
pub fn pr_close(worktree: &Path, n: &str) -> AppResult<()> {
    check_arg(n, "pull request")?;
    gh(worktree, &["pr", "close", n, "--delete-branch"], None).map(|_| ())
}

/// The last 150 lines of the failed steps' logs of a workflow run.
pub fn failed_log(worktree: &Path, run_id: u64) -> AppResult<String> {
    let out = gh(worktree, &["run", "view", &run_id.to_string(), "--log-failed"], None)?;
    let lines: Vec<&str> = out.lines().collect();
    let start = lines.len().saturating_sub(150);
    Ok(lines[start..].join("\n"))
}

fn pull_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"/pull/(\d+)").expect("valid regex"))
}

/// Pull request number from "12", "#12" or a pull request URL.
pub fn pr_number(s: &str) -> Option<u64> {
    let t = s.trim().trim_start_matches('#');
    if let Ok(n) = t.parse() {
        return Some(n);
    }
    pull_re().captures(t)?.get(1)?.as_str().parse().ok()
}

/// Maps the REST `pulls/<n>/comments` array to review comments.
pub(super) fn review_comments(v: &Value) -> Vec<ReviewComment> {
    let Some(items) = v.as_array() else { return Vec::new() };
    items
        .iter()
        .filter(|c| c.is_object())
        .map(|c| ReviewComment {
            id: c["id"].as_u64().unwrap_or(0),
            author: c["user"]["login"].as_str().unwrap_or("unknown").to_string(),
            body: c["body"].as_str().unwrap_or_default().to_string(),
            path: c["path"].as_str().map(str::to_string),
            line: c["line"].as_u64().or_else(|| c["original_line"].as_u64()),
            url: c["html_url"].as_str().unwrap_or_default().to_string(),
        })
        .collect()
}

/// Inline review comments of a pull request (first 100).
pub fn pr_review_comments(worktree: &Path, n: &str) -> AppResult<Vec<ReviewComment>> {
    let Some(number) = pr_number(n) else {
        return Err(AppError::Invalid("That pull request number is not valid.".into()));
    };
    let endpoint = format!("repos/{{owner}}/{{repo}}/pulls/{number}/comments?per_page=100");
    let out = gh(worktree, &["api", &endpoint], None)?;
    let v: Value = serde_json::from_str(&out)
        .map_err(|_| AppError::Invalid("GitHub sent a reply that Omnex could not read.".into()))?;
    Ok(review_comments(&v))
}
