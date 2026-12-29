//! Argus brain part 2 (plan docs/superpowers/plans/2026-12-29-argus-brain-part2.md): the brain's senses and hands
//! beyond Omnex's own abilities, behind ONE command, `argus_do(op, args)`, so the app's command list stays short.
//! Every op is deterministic local code; the brain (src/lib/argus/brain/) decides when to use them.
//! - windows / focus / observe: the open windows, bringing one to the front by title or program, and reading any
//!   window's controls with UI Automation (hands_uia.rs). Clicking and typing go through Argus Hands
//!   (`argus_hands_act`: its banner, its stop keys and its hard limits apply).
//! - look / find: the local vision model on a picture of the window in front (vision.rs), only when names can't help.
//! - web.open / web.read / web.act, steam: websites in the owner's signed-in Chrome (web2.rs) and Steam's own pages.
//! - files.list / files.move / files.mkdir / files.recycle / files.restore: files with undo (files2.rs).
//! - aware.front / aware.glance / aware.clipboard / aware.selection / aware.recent: awareness (aware2.rs).
//! - point.what / point.close / point.move / point.place: pointing + voice (point.rs).
//! - watch.start / watch.finish / watch.state: watch and learn (watch.rs).
//! - apps: the installed apps' names from the Start menu, for app hints.
//!
//! Windows only where it touches the desktop; elsewhere the ops say so. Anything named EverBetter is never listed.

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::hands_uia as uia;
use crate::error::{AppError, AppResult};
use crate::voice3::windows::{blocked, WinInfo};

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// A text argument, trimmed and cut to `max` characters.
pub fn arg(a: &Value, k: &str, max: usize) -> String {
    a.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().chars().take(max).collect()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| err(e.to_string()))?.map_err(err)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Win {
    pub id: isize,
    pub title: String,
    /// The program's file name ("chrome.exe").
    pub exe: String,
}

fn exe_name(path: &str) -> String {
    path.rsplit(['\\', '/']).next().unwrap_or(path).to_string()
}

/// The windows Argus may name: not Omnex's own, not blocked, with a title.
pub fn listable(list: Vec<WinInfo>) -> Vec<Win> {
    list.into_iter()
        .filter(|w| !w.own && !w.title.trim().is_empty() && !blocked(&w.title) && !blocked(&w.exe))
        .map(|w| Win { id: w.id, title: w.title, exe: exe_name(&w.exe) })
        .collect()
}

fn words(s: &str) -> Vec<String> {
    s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_string).collect()
}

/// How well a window fits what was said ("downloads", "the chrome window", "notepad"): 0 = not at all.
pub fn window_score(want: &str, w: &Win) -> u32 {
    let skip = ["the", "a", "my", "window", "app", "program"];
    let want: Vec<String> = words(want).into_iter().filter(|x| !skip.contains(&x.as_str())).collect();
    if want.is_empty() {
        return 0;
    }
    let title = words(&w.title);
    let exe = words(w.exe.trim_end_matches(".exe"));
    let joined = want.join(" ");
    let mut s = 0;
    if title.join(" ") == joined {
        s += 100;
    } else if title.join(" ").contains(&joined) {
        s += 60;
    }
    if exe.join(" ") == joined || exe.first().is_some_and(|e| e.starts_with(&joined) && joined.len() >= 3) {
        s += 50;
    }
    let hit = want.iter().filter(|x| title.contains(x) || exe.contains(x)).count() as u32;
    s + hit * 40 / want.len() as u32
}

/// The window that best fits, when one fits well enough (ties: the first, which is the most recently used).
pub fn best_window<'a>(list: &'a [Win], want: &str) -> Option<&'a Win> {
    let mut best: Option<(&Win, u32)> = None;
    for w in list {
        let s = window_score(want, w);
        if s >= 30 && best.is_none_or(|(_, b)| s > b) {
            best = Some((w, s));
        }
    }
    best.map(|(w, _)| w)
}

fn windows_now() -> Vec<Win> {
    use crate::voice3::windows::Desk;
    listable(crate::voice3::windows::desk().windows())
}

fn find(want: &str) -> Result<Win, String> {
    best_window(&windows_now(), want).cloned().ok_or_else(|| format!("I can't see a window called \"{want}\"."))
}

/// The brain's senses and hands (Argus brain part 2). `op` picks what to do; `args` carries its inputs.
#[tauri::command]
pub async fn argus_do(app: AppHandle, op: String, args: Option<Value>) -> AppResult<Value> {
    let a = args.unwrap_or_else(|| json!({}));
    match op.as_str() {
        "windows" => blocking(|| Ok(json!(windows_now()))).await,
        "focus" => {
            let want = arg(&a, "name", 120);
            blocking(move || {
                use crate::voice3::windows::Desk;
                let w = find(&want)?;
                crate::voice3::windows::desk().focus(w.id)?;
                Ok(json!(w))
            })
            .await
        }
        "observe" => {
            let want = arg(&a, "window", 120);
            blocking(move || {
                let obs = if want.is_empty() { uia::observe()? } else { uia::observe_window(find(&want)?.id)? };
                Ok(json!(obs))
            })
            .await
        }
        "look" => super::vision::look(&app, &arg(&a, "question", 300), false, arg(&a, "area", 10) == "screen").await.map_err(err),
        "find" => super::vision::look(&app, &arg(&a, "what", 120), true, false).await.map_err(err),
        "web.open" | "web.read" | "web.act" => {
            let real = app.state::<crate::storage::Db>().setting_get(super::web2::REAL_WORLD_KEY).ok().flatten().unwrap_or_else(|| "checkout".into());
            super::web2::web(&op[4..], &a, &real).await.map_err(err)
        }
        "files.list" | "files.move" | "files.mkdir" | "files.recycle" | "files.restore" => {
            let sub = op[6..].to_string();
            blocking(move || super::files2::files(&sub, &a)).await
        }
        "aware.front" => blocking(|| {
            let (_, title, exe, _) = uia::front();
            Ok(json!({ "title": title, "exe": exe_name(&exe) }))
        })
        .await,
        "aware.glance" | "aware.clipboard" | "aware.selection" | "aware.recent" => {
            if op == "aware.glance" {
                let sense = crate::companion::companion_sense().await?;
                if sense.game || sense.fullscreen {
                    return Ok(json!({ "skipped": true }));
                }
            }
            let sub = op[6..].to_string();
            blocking(move || super::aware2::aware(&sub, &a)).await
        }
        "point.what" | "point.close" | "point.move" | "point.place" => {
            let sub = op[6..].to_string();
            blocking(move || super::point::point(&sub, &a)).await
        }
        "watch.start" => {
            let _ = app.state::<crate::storage::Db>().audit("argus.watch", "start");
            blocking(|| super::watch::start().map(|_| json!({ "ok": true }))).await
        }
        "watch.finish" => blocking(|| super::watch::finish().map(|(steps, skipped)| json!({ "steps": steps, "skipped": skipped }))).await,
        "watch.state" => Ok(json!({ "watching": super::watch::watching() })),
        "apps" => blocking(|| Ok(json!(crate::actions::start_menu_apps().into_iter().map(|(n, _)| n).filter(|n| !blocked(n)).collect::<Vec<_>>()))).await,
        "steam" => {
            use tauri_plugin_opener::OpenerExt;
            let uri = super::web2::steam_uri(&arg(&a, "what", 20), &arg(&a, "name", 80)).ok_or_else(|| err("That Steam page isn't on Argus's list."))?;
            app.opener().open_url(uri, None::<&str>).map_err(|e| err(e.to_string()))?;
            Ok(json!({ "ok": true }))
        }
        _ => Err(err("Unknown request.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(id: isize, title: &str, exe: &str) -> Win {
        Win { id, title: title.into(), exe: exe.into() }
    }

    #[test]
    fn windows_are_found_by_title_or_program() {
        let list = vec![w(1, "Downloads - File Explorer", "explorer.exe"), w(2, "Inbox - Gmail - Google Chrome", "chrome.exe"), w(3, "notes.txt - Notepad", "notepad.exe")];
        assert_eq!(best_window(&list, "downloads").map(|x| x.id), Some(1));
        assert_eq!(best_window(&list, "the chrome window").map(|x| x.id), Some(2));
        assert_eq!(best_window(&list, "gmail").map(|x| x.id), Some(2));
        assert_eq!(best_window(&list, "Notepad").map(|x| x.id), Some(3));
        assert_eq!(best_window(&list, "spotify"), None);
        assert_eq!(best_window(&list, "the window"), None, "no real words");
    }

    #[test]
    fn omnex_untitled_and_blocked_windows_are_never_listed() {
        let mk = |id, title: &str, exe: &str, own| WinInfo { id, title: title.into(), exe: exe.into(), pid: 1, own };
        let out = listable(vec![mk(1, "Omnex", "omnex.exe", true), mk(2, "", "x.exe", false), mk(3, "EverBetter portal", "chrome.exe", false), mk(4, "Paint", r"C:\Windows\mspaint.exe", false)]);
        assert_eq!(out, vec![w(4, "Paint", "mspaint.exe")]);
        assert_eq!(arg(&json!({"name": "  hi  "}), "name", 10), "hi");
    }
}
