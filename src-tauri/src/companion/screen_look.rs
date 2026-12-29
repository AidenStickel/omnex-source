//! Companion: screen awareness, "help on ask" (owner's answer 4). "What's this?", "help me here", "explain this
//! error": a screenshot of the window in front (or the whole screen, a setting) goes to the LOCAL vision model, the
//! same one Show-and-ask and Local eyes use (senses_look). The picture stays in memory: it is never written to disk
//! and never sent to a cloud AI. Refused unless "Screen awareness" is "Reactions + help on ask" (the default).

use base64::Engine;
use tauri::AppHandle;
use tauri::Manager;

use crate::error::{AppError, AppResult};
use crate::senses::LookAnswer;

/// The setting that allows a screenshot ("off" / "react" / "help"); missing means the default, "help".
pub const AWARE_KEY: &str = "companion.screenAware";
/// "window" (the window in front, default) or "screen" (its whole screen).
pub const SCOPE_KEY: &str = "companion.screenScope";
/// Pictures are shrunk to at most this wide before the model sees them.
pub const MAX_W: u32 = 1600;

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

/// May it take a screenshot? Only with "Reactions + help on ask".
pub fn help_allowed(setting: Option<&str>) -> bool {
    matches!(setting.map(str::trim), None | Some("") | Some("help"))
}

/// The part of a monitor picture that shows the window: `win` and `mon` are (left, top, right, bottom) in screen
/// px, `img_w` × `img_h` the picture's size (it may be in other px than the screen: scaled to fit). None when the
/// window isn't on that monitor.
pub fn crop_box(win: [f64; 4], mon: [f64; 4], img_w: u32, img_h: u32) -> Option<(u32, u32, u32, u32)> {
    let mw = mon[2] - mon[0];
    let mh = mon[3] - mon[1];
    if mw <= 0.0 || mh <= 0.0 {
        return None;
    }
    let (sx, sy) = (img_w as f64 / mw, img_h as f64 / mh);
    let l = ((win[0].max(mon[0]) - mon[0]) * sx).round().max(0.0);
    let t = ((win[1].max(mon[1]) - mon[1]) * sy).round().max(0.0);
    let r = ((win[2].min(mon[2]) - mon[0]) * sx).round().min(img_w as f64);
    let b = ((win[3].min(mon[3]) - mon[1]) * sy).round().min(img_h as f64);
    (r - l >= 16.0 && b - t >= 16.0).then_some((l as u32, t as u32, (r - l) as u32, (b - t) as u32))
}

/// The size to shrink a picture to (at most `max` wide, same shape).
pub fn fit(w: u32, h: u32, max: u32) -> (u32, u32) {
    if w <= max || w == 0 {
        return (w, h);
    }
    (max, ((h as f64) * (max as f64) / (w as f64)).round().max(1.0) as u32)
}

/// Takes the screenshot (PNG bytes, in memory only).
fn capture(whole_screen: bool) -> AppResult<Vec<u8>> {
    let front = xcap::Window::all().unwrap_or_default().into_iter().find(|w| w.is_focused().unwrap_or(false) && !super::play::own_title(&w.title().unwrap_or_default()));
    let rect = front.as_ref().and_then(|w| super::surfaces::phys_rect(w.id().ok()? as u64));
    let monitor = match (&front, rect) {
        (Some(w), _) if w.current_monitor().is_ok() => w.current_monitor().map_err(|e| err(e.to_string()))?,
        (_, Some(r)) => xcap::Monitor::from_point((r.x + r.w / 2.0) as i32, (r.y + r.h / 2.0) as i32).map_err(|e| err(e.to_string()))?,
        _ => xcap::Monitor::all().map_err(|e| err(e.to_string()))?.into_iter().find(|m| m.is_primary().unwrap_or(false)).ok_or_else(|| err("No screen found."))?,
    };
    let img = monitor.capture_image().map_err(|e| err(format!("Couldn't take a screenshot: {e}")))?;
    let (iw, ih) = img.dimensions();
    let mon = [monitor.x().unwrap_or(0) as f64, monitor.y().unwrap_or(0) as f64, 0.0, 0.0];
    let mon = [mon[0], mon[1], mon[0] + monitor.width().unwrap_or(iw) as f64, mon[1] + monitor.height().unwrap_or(ih) as f64];
    let mut pic = image::DynamicImage::ImageRgba8(img);
    if !whole_screen
        && let Some((x, y, w, h)) = rect.and_then(|r| crop_box([r.x, r.y, r.x + r.w, r.y + r.h], mon, iw, ih))
    {
        pic = pic.crop_imm(x, y, w, h);
    }
    let (w, h) = fit(pic.width(), pic.height(), MAX_W);
    if w != pic.width() {
        pic = pic.resize_exact(w, h, image::imageops::FilterType::Triangle);
    }
    let mut out = std::io::Cursor::new(Vec::new());
    pic.write_to(&mut out, image::ImageFormat::Png).map_err(|e| err(e.to_string()))?;
    Ok(out.into_inner())
}

/// "What's this?" about the window in front (or the screen): the local vision model answers. Never saved.
#[tauri::command]
pub async fn companion_screen_look(app: AppHandle, question: String) -> AppResult<LookAnswer> {
    let (aware, scope) = {
        let db = app.state::<crate::storage::Db>();
        (db.setting_get(AWARE_KEY).ok().flatten(), db.setting_get(SCOPE_KEY).ok().flatten())
    };
    if !help_allowed(aware.as_deref()) {
        return Err(err("Screen help is off. Turn on “Reactions + help on ask” in Companion → Desktop and screen."));
    }
    let whole = scope.as_deref() == Some("screen");
    let png = tauri::async_runtime::spawn_blocking(move || capture(whole)).await.map_err(|e| err(e.to_string()))??;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
    drop(png);
    crate::senses::senses_look(app, question, Some(b64), Some("image/png".into()), None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_screenshot_only_with_reactions_and_help() {
        assert!(help_allowed(None), "the default is reactions + help on ask");
        assert!(help_allowed(Some("help")));
        assert!(!help_allowed(Some("off")));
        assert!(!help_allowed(Some("react")), "app reactions only never takes a screenshot");
        assert!(!help_allowed(Some("junk")));
    }

    #[test]
    fn the_crop_is_the_window_inside_its_monitor() {
        // A 1920 x 1080 monitor at x = 1920, its picture the same size.
        assert_eq!(crop_box([2020.0, 100.0, 2820.0, 700.0], [1920.0, 0.0, 3840.0, 1080.0], 1920, 1080), Some((100, 100, 800, 600)));
        // Hanging off the left edge: cut to the monitor.
        assert_eq!(crop_box([1800.0, 0.0, 2420.0, 500.0], [1920.0, 0.0, 3840.0, 1080.0], 1920, 1080), Some((0, 0, 500, 500)));
        // A picture at half the size scales the box.
        assert_eq!(crop_box([0.0, 0.0, 960.0, 540.0], [0.0, 0.0, 1920.0, 1080.0], 960, 540), Some((0, 0, 480, 270)));
        // On another monitor: nothing to crop.
        assert_eq!(crop_box([0.0, 0.0, 800.0, 600.0], [1920.0, 0.0, 3840.0, 1080.0], 1920, 1080), None);
    }

    #[test]
    fn big_pictures_shrink_to_1600_wide_keeping_their_shape() {
        assert_eq!(fit(3840, 2160, MAX_W), (1600, 900));
        assert_eq!(fit(1200, 800, MAX_W), (1200, 800));
        assert_eq!(fit(0, 0, MAX_W), (0, 0));
    }
}
