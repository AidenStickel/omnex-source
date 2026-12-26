//! Tools a running skill can use: its own files and scripts, the work folder (free) and the owner's files
//! (asks first), web search, notes, PDFs and Word files, speaking through the companion, its own memory,
//! questions with buttons, and (always asking first) the camera, the Downloads bar and the Installs page.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use tauri::{Emitter, Manager};

use super::runner::{Ctx, EVENT};

pub fn def(name: &str, desc: &str, props: Value, required: &[&str]) -> Value {
    json!({"type": "function", "function": {"name": name, "description": desc, "parameters": {"type": "object", "properties": props, "required": required}}})
}

const S: &str = "string";

/// (name, description, properties, required)
fn table() -> Vec<(&'static str, &'static str, Value, Vec<&'static str>)> {
    vec![
        ("read_skill_file", "Reads one of this skill's extra files by its path.", json!({"path": {"type": S}}), vec!["path"]),
        ("run_script", "Runs one of this skill's scripts in the work folder (the user approves it first).", json!({"script": {"type": S}, "args": {"type": "array", "items": {"type": S}}}), vec!["script"]),
        ("use_skill", "Loads another skill's instructions to continue the task with it (shown to the user as a plan).", json!({"name": {"type": S}}), vec!["name"]),
        ("list_files", "Lists files in the work folder, or in a folder of the user's (asks first).", json!({"path": {"type": S}}), vec![]),
        ("read_file", "Reads a text file: a name in the work folder, or a full path of the user's (asks first).", json!({"path": {"type": S}}), vec!["path"]),
        ("write_file", "Writes a text file in the work folder (a full path elsewhere asks first).", json!({"path": {"type": S}, "content": {"type": S}}), vec!["path", "content"]),
        ("web_search", "Searches the web; returns titles, links and snippets.", json!({"query": {"type": S}}), vec!["query"]),
        ("fetch_page", "Reads a web page's text.", json!({"url": {"type": S}}), vec!["url"]),
        ("save_note", "Saves a note in Omnex Notes.", json!({"title": {"type": S}, "text": {"type": S}}), vec!["title", "text"]),
        ("make_pdf", "Makes a PDF from markdown in the work folder.", json!({"title": {"type": S}, "markdown": {"type": S}, "file": {"type": S}}), vec!["title", "markdown"]),
        ("make_docx", "Makes a Word document from markdown in the work folder.", json!({"title": {"type": S}, "markdown": {"type": S}, "file": {"type": S}}), vec!["title", "markdown"]),
        ("speak", "Says a short text out loud through the companion.", json!({"text": {"type": S}}), vec!["text"]),
        ("read_notes", "Reads this skill's notes from earlier runs.", json!({}), vec![]),
        ("save_notes", "Replaces this skill's notes for next time (keep them short).", json!({"text": {"type": S}}), vec!["text"]),
        ("ask_user", "Asks the user a question with optional choices and waits for the answer.", json!({"question": {"type": S}, "choices": {"type": "array", "items": {"type": S}}}), vec!["question"]),
        ("camera", "Uses the camera (asks first): photo, scan, qr or look.", json!({"action": {"type": S}}), vec!["action"]),
        ("download", "Downloads a file through the Downloads bar (asks first).", json!({"url": {"type": S}}), vec!["url"]),
        ("install_program", "Offers to install a program the skill needs through the Installs page (asks first).", json!({"program": {"type": S}}), vec!["program"]),
    ]
}

pub fn defs() -> Value {
    Value::Array(table().into_iter().map(|(n, d, p, r)| def(n, d, p, &r)).collect())
}

/// The plain-text tool protocol for models without tool calling.
pub fn text_protocol() -> String {
    let mut s = String::from("Tools: to use one, write a line exactly like `TOOL name {\"arg\": \"value\"}` and stop; the result comes back in the next message. Tools:\n");
    for (n, d, p, _) in table() {
        let args: Vec<String> = p.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default();
        s.push_str(&format!("- {n}({}): {d}\n", args.join(", ")));
    }
    s
}

fn arg<'a>(a: &'a Value, k: &str) -> &'a str {
    a[k].as_str().unwrap_or("").trim()
}

/// A path the skill gave: (full path, inside the work folder).
fn resolve(ctx: &Ctx, p: &str) -> Option<(PathBuf, bool)> {
    if p.is_empty() || p == "." {
        return Some((ctx.work.clone(), true));
    }
    if let Some(rel) = crate::skills::safe_rel(&p.replace('\\', "/")) {
        return Some((ctx.work.join(rel), true));
    }
    let full = PathBuf::from(p);
    full.is_absolute().then_some((full, false))
}

async fn owner_ok(ctx: &Ctx, what: &str, path: &Path) -> bool {
    ctx.ask("file", &format!("The skill {} wants to {what} {}. Allow it?", ctx.skill.name, path.display()), &["yes", "no"], json!({"path": path})).await == "yes"
}

fn safe_file_name(name: &str, ext: &str) -> String {
    let base: String = name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' || c == '.' { c } else { '_' }).collect();
    let base = base.trim().trim_matches('.').to_string();
    let base = if base.is_empty() { "output".to_string() } else { base };
    if base.to_lowercase().ends_with(&format!(".{ext}")) { base } else { format!("{base}.{ext}") }
}

/// Runs one tool and returns the text the model sees.
pub async fn handle(ctx: &Ctx, name: &str, a: &Value) -> String {
    match name {
        "read_skill_file" => super::file(&ctx.skill, arg(a, "path")).unwrap_or_else(|e| e),
        "run_script" => run_script(ctx, a).await,
        "use_skill" => use_skill(ctx, arg(a, "name")).await,
        "list_files" => {
            let Some((p, inside)) = resolve(ctx, arg(a, "path")) else { return "Give a file name in the work folder or a full path.".into() };
            if !inside && !owner_ok(ctx, "list the folder", &p).await {
                return "The user said no.".into();
            }
            match std::fs::read_dir(&p) {
                Ok(rd) => rd.flatten().take(200).map(|e| e.file_name().to_string_lossy().to_string()).collect::<Vec<_>>().join("\n"),
                Err(e) => format!("Couldn't list it: {e}"),
            }
        }
        "read_file" => {
            let Some((p, inside)) = resolve(ctx, arg(a, "path")) else { return "Give a file name in the work folder or a full path.".into() };
            if !inside && !owner_ok(ctx, "read", &p).await {
                return "The user said no.".into();
            }
            match std::fs::read(&p) {
                Ok(b) if crate::skills::guard::is_text(&b) => String::from_utf8_lossy(&b[..b.len().min(100 * 1024)]).to_string(),
                Ok(_) => "That isn't a text file.".into(),
                Err(e) => format!("Couldn't read it: {e}"),
            }
        }
        "write_file" => {
            let Some((p, inside)) = resolve(ctx, arg(a, "path")) else { return "Give a file name in the work folder.".into() };
            if !inside && !owner_ok(ctx, "write", &p).await {
                return "The user said no.".into();
            }
            if let Some(par) = p.parent() {
                let _ = std::fs::create_dir_all(par);
            }
            match std::fs::write(&p, a["content"].as_str().unwrap_or("")) {
                Ok(()) => format!("Saved {}.", p.display()),
                Err(e) => format!("Couldn't write it: {e}"),
            }
        }
        "web_search" => {
            if crate::gateway::offline(&ctx.app.state::<crate::storage::Db>()) {
                return "Omnex is in Offline mode, so web search is off.".into();
            }
            match crate::research::search(arg(a, "query")).await {
                Ok(r) => r.iter().take(6).map(|(t, u, s)| format!("- {t} ({u}): {s}")).collect::<Vec<_>>().join("\n"),
                Err(e) => e.to_string(),
            }
        }
        "fetch_page" => {
            let u = arg(a, "url");
            if crate::gateway::offline(&ctx.app.state::<crate::storage::Db>()) || !(u.starts_with("https://") || u.starts_with("http://")) {
                return "Can't read that page (Offline mode, or not a web address).".into();
            }
            crate::research::fetch_page(u).await.map(|t| t.chars().take(12_000).collect()).unwrap_or_else(|| "Couldn't read that page.".into())
        }
        "save_note" => {
            let note = crate::notes::NoteInput { id: None, title: arg(a, "title").chars().take(200).collect(), body: arg(a, "text").to_string(), items: vec![], pinned: false };
            match crate::notes::note_save(ctx.app.clone(), note) {
                Ok(_) => "Saved in Notes.".into(),
                Err(e) => e.to_string(),
            }
        }
        "make_pdf" | "make_docx" => {
            let ext = if name == "make_pdf" { "pdf" } else { "docx" };
            let title = if arg(a, "title").is_empty() { ctx.skill.name.as_str() } else { arg(a, "title") };
            let file = safe_file_name(if arg(a, "file").is_empty() { title } else { arg(a, "file") }, ext);
            let md = a["markdown"].as_str().unwrap_or("");
            let bytes = if ext == "pdf" { Ok(super::pdf::from_markdown(title, md)) } else { crate::docs::docx_bytes(title, md).map_err(|e| e.to_string()) };
            let p = ctx.work.join(&file);
            match bytes.and_then(|b| std::fs::write(&p, b).map_err(|e| e.to_string())) {
                Ok(()) => format!("Made {file} (it moves to the output folder when the skill ends)."),
                Err(e) => format!("Couldn't make it: {e}"),
            }
        }
        "speak" => {
            let _ = ctx.app.emit(EVENT, json!({"runId": ctx.id, "t": "speak", "text": arg(a, "text").chars().take(600).collect::<String>()}));
            "Said it.".into()
        }
        "read_notes" => read_memory(&ctx.app, &ctx.skill.name).unwrap_or_else(|| "No notes yet.".into()),
        "save_notes" => write_memory(&ctx.app, &ctx.skill.name, arg(a, "text")),
        "ask_user" => {
            let choices: Vec<String> = a["choices"].as_array().into_iter().flatten().filter_map(|c| c.as_str().map(str::to_string)).take(6).collect();
            let refs: Vec<&str> = choices.iter().map(String::as_str).collect();
            ctx.ask("question", arg(a, "question"), &refs, json!({"free": true})).await
        }
        "camera" | "download" | "install_program" => {
            let (kind, what) = match name {
                "camera" => ("camera", format!("use the camera ({})", arg(a, "action"))),
                "download" => ("download", format!("download {}", arg(a, "url"))),
                _ => ("install", format!("install {} through the Installs page", arg(a, "program"))),
            };
            // The window does the work after a yes and answers with what happened (a photo comes back as
            // `photo:<base64 png>` and is saved in the work folder). Downloads run here, on the Downloads bar.
            let ans = ctx.ask(kind, &format!("The skill {} wants to {what}. Allow it?", ctx.skill.name), &["yes", "no"], a.clone()).await;
            if ans == "no" {
                return "The user said no.".into();
            }
            if name == "download" {
                return download(ctx, arg(a, "url")).await;
            }
            if let Some(b64) = ans.strip_prefix("photo:") {
                use base64::Engine;
                let file = format!("photo-{}.png", chrono::Local::now().format("%H%M%S"));
                return match base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|e| e.to_string()).and_then(|b| std::fs::write(ctx.work.join(&file), b).map_err(|e| e.to_string())) {
                    Ok(()) => format!("Took a photo: {file} in the work folder."),
                    Err(e) => format!("Couldn't save the photo: {e}"),
                };
            }
            ans
        }
        other => format!("There's no tool called {other}."),
    }
}

/// Downloads a file into the work folder, shown on the Downloads bar (at most 500 MB).
async fn download(ctx: &Ctx, url: &str) -> String {
    if !(url.starts_with("https://") || url.starts_with("http://")) || crate::gateway::offline(&ctx.app.state::<crate::storage::Db>()) {
        return "Can't download that (Offline mode, or not a web address).".into();
    }
    let name = safe_file_name(url.rsplit('/').next().unwrap_or("download").split('?').next().unwrap_or("download"), "bin");
    let name = name.strip_suffix(".bin").filter(|n| n.contains('.')).map(str::to_string).unwrap_or(name);
    let id = crate::dltrack::commands::downloads_begin("file".into(), "installs".into(), url.into(), format!("{} (skill {})", name, ctx.skill.name), None).await.ok();
    let res: Result<u64, String> = async {
        let mut resp = crate::providers::http().get(url).timeout(std::time::Duration::from_secs(1800)).send().await.map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("the server said {}", resp.status()));
        }
        let total = resp.content_length();
        let mut f = std::fs::File::create(ctx.work.join(&name)).map_err(|e| e.to_string())?;
        let mut done = 0u64;
        while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
            if ctx.stopped() {
                return Err("stopped".into());
            }
            done += chunk.len() as u64;
            if done > 500 * 1024 * 1024 {
                return Err("bigger than 500 MB".into());
            }
            std::io::Write::write_all(&mut f, &chunk).map_err(|e| e.to_string())?;
            if let Some(id) = &id {
                crate::dltrack::commands::downloads_report(id.clone(), done, total);
            }
        }
        Ok(done)
    }
    .await;
    if let Some(id) = id {
        crate::dltrack::commands::downloads_end(id, res.is_ok(), res.as_ref().err().cloned());
    }
    match res {
        Ok(n) => format!("Downloaded {name} ({} KB) into the work folder.", n / 1024),
        Err(e) => format!("The download failed: {e}"),
    }
}

async fn run_script(ctx: &Ctx, a: &Value) -> String {
    if ctx.dry {
        return "Scripts don't run during a test.".into();
    }
    let args: Vec<String> = a["args"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(str::to_string)).collect();
    let mode = ctx.app.state::<crate::storage::Db>().setting_get("localSkills.scripts").ok().flatten().unwrap_or_else(|| "ask".into());
    let dir = PathBuf::from(&ctx.skill.dir);
    let mut p = match super::plan::plan(&ctx.skill.name, &dir, arg(a, "script"), &args, &super::docs_dir(), &ctx.stamp, &mode, ctx.skill.trusted) {
        Ok(p) => p,
        Err(e) => return e,
    };
    if p.ask {
        let ans = ctx.ask("script", &format!("Run this script from {}?\n{}\nIt runs in {} and stops after {} s.", ctx.skill.name, p.display, p.work.display(), p.timeout_s), &["yes", "no"], json!({"command": p.display, "work": p.work})).await;
        if ans != "yes" {
            return "The user said no, so the script didn't run.".into();
        }
    }
    ctx.log("script", &p.display);
    p.timeout_s = p.timeout_s.min(super::plan::TIMEOUT.as_secs());
    let plan = p.clone();
    let r = tokio::task::spawn_blocking(move || super::plan::run(&plan, &dir)).await.unwrap_or_default();
    let status = if r.timed_out { "timed out".to_string() } else { format!("exit code {}", r.code.map(|c| c.to_string()).unwrap_or_else(|| "?".into())) };
    ctx.log("script", &format!("{status} in {} ms", r.ms));
    format!("{status}\nstdout:\n{}\nstderr:\n{}\nfiles made: {}", r.stdout, r.stderr, if r.outputs.is_empty() { "none".into() } else { r.outputs.join(", ") })
}

async fn use_skill(ctx: &Ctx, name: &str) -> String {
    let n = name.trim().to_lowercase();
    let Some(s) = super::find(&n).filter(|s| s.enabled && !s.blocked) else { return format!("There's no usable skill called {n}.") };
    if n == ctx.skill.name {
        return "That's the skill already in use.".into();
    }
    if !ctx.chain_ok.load(std::sync::atomic::Ordering::SeqCst) {
        let plan = format!("{} → {}", ctx.skill.name, s.name);
        let ans = ctx.ask("plan", &format!("Plan: {plan}. Let the skill use other skills for this task?"), &["yes", "no"], json!({"plan": [ctx.skill.name, s.name]})).await;
        if ans != "yes" {
            return "The user said no to adding skills. Finish with the current skill.".into();
        }
        ctx.chain_ok.store(true, std::sync::atomic::Ordering::SeqCst);
    }
    ctx.log("info", &format!("Plan: then {}", s.name));
    let text = if s.weight.heavy { super::short_text(&s) } else { super::body(&s) };
    format!("Instructions of the skill {}:\n{}", s.name, text)
}

// ------------------------------------------------------------------ skill memory

fn memory_path(app: &tauri::AppHandle, skill: &str) -> PathBuf {
    let _ = app;
    super::state_dir().join("memory").join(format!("{skill}.md"))
}

/// This skill's notes: its own small file (default), or Omnex's main memory when the setting says so.
pub fn read_memory(app: &tauri::AppHandle, skill: &str) -> Option<String> {
    let db = app.state::<crate::storage::Db>();
    if db.setting_get("localSkills.memory").ok().flatten().as_deref() == Some("omnex") {
        let tag = format!("[skill {skill}]");
        let lines: Vec<String> = db.memories(None, true).ok()?.into_iter().filter(|m| m.content.starts_with(&tag)).map(|m| m.content).collect();
        return (!lines.is_empty()).then(|| lines.join("\n"));
    }
    std::fs::read_to_string(memory_path(app, skill)).ok()
}

pub fn write_memory(app: &tauri::AppHandle, skill: &str, text: &str) -> String {
    let text: String = text.chars().take(4000).collect();
    let db = app.state::<crate::storage::Db>();
    if db.setting_get("localSkills.memory").ok().flatten().as_deref() == Some("omnex") {
        return match db.memory_upsert(None, None, "note", &format!("[skill {skill}] {text}"), "local", Some("skill")) {
            Ok(_) => "Saved to Omnex's memory.".into(),
            Err(e) => e.to_string(),
        };
    }
    let p = memory_path(app, skill);
    if let Some(par) = p.parent() {
        let _ = std::fs::create_dir_all(par);
    }
    match std::fs::write(&p, text) {
        Ok(()) => "Saved the notes.".into(),
        Err(e) => format!("Couldn't save the notes: {e}"),
    }
}

pub fn clear_memory(app: &tauri::AppHandle, skill: &str) {
    let _ = std::fs::remove_file(memory_path(app, skill));
}

// ------------------------------------------------------------------ programs a skill needs

/// A program on PATH (with Windows' PATHEXT).
pub fn on_path(prog: &str) -> bool {
    let Some(path) = std::env::var_os("PATH") else { return false };
    let exts: Vec<String> = if cfg!(windows) { std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT".into()).split(';').map(|e| e.to_lowercase()).collect() } else { vec![String::new()] };
    std::env::split_paths(&path).any(|d| exts.iter().any(|e| d.join(format!("{prog}{e}")).is_file()) || d.join(prog).is_file())
}

fn has(id: &str) -> bool {
    match id {
        "python" => on_path("python") || on_path("python3") || on_path("py"),
        "browser" => {
            on_path("chrome") || on_path("msedge") || on_path("chromium") || on_path("google-chrome") || {
                let pf = [std::env::var_os("ProgramFiles"), std::env::var_os("ProgramFiles(x86)")];
                pf.iter().flatten().any(|p| {
                    let p = PathBuf::from(p);
                    p.join("Google/Chrome/Application/chrome.exe").is_file() || p.join("Microsoft/Edge/Application/msedge.exe").is_file()
                }) || Path::new("/Applications/Google Chrome.app").exists()
            }
        }
        other => on_path(other),
    }
}

/// The programs from `needs` that aren't on this computer.
pub fn missing(needs: &[String]) -> Vec<String> {
    needs.iter().filter(|n| !has(n)).cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tools_are_listed_for_both_protocols() {
        let d = defs();
        let names: Vec<&str> = d.as_array().unwrap().iter().map(|t| t["function"]["name"].as_str().unwrap()).collect();
        for n in ["use_skill", "read_skill_file", "run_script", "write_file", "web_search", "save_note", "make_pdf", "speak", "ask_user", "camera", "download", "install_program"] {
            assert!(names.contains(&n), "{n}");
        }
        let t = text_protocol();
        assert!(t.contains("TOOL name") && t.contains("- run_script(script, args)"));
    }

    #[test]
    fn output_file_names() {
        assert_eq!(safe_file_name("My Report", "pdf"), "My Report.pdf");
        assert_eq!(safe_file_name("a/b:c.PDF", "pdf"), "a_b_c.PDF");
        assert_eq!(safe_file_name("..", "docx"), "output.docx");
    }

    #[test]
    fn missing_programs() {
        assert!(missing(&["surely-not-a-real-program-omnex".into()]) == vec!["surely-not-a-real-program-omnex".to_string()]);
    }
}
