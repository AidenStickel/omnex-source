//! Companion: the few settings Rust reads (the page writes them as `companion.*` keys): on at launch, sprite
//! size → window size, the saved position kept on screen. Pure.

pub const ON_KEY: &str = "companion.on";
pub const SIZE_KEY: &str = "companion.size";
pub const POS_KEY: &str = "companion.pos";

/// On only when the page switched it on.
pub fn is_on(raw: Option<&str>) -> bool {
    matches!(raw, Some("1") | Some("true"))
}

/// Sprite height (48–256 px, default 96).
pub fn size(raw: Option<&str>) -> f64 {
    raw.and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite()).map(|v| v.clamp(48.0, 256.0)).unwrap_or(96.0)
}

/// Window size for a sprite size: the 48-cell stage at the whole-number scale, plus room for the bubble.
pub fn window_size(sprite: f64) -> (f64, f64) {
    let scale = (sprite / 24.0).round().clamp(2.0, 10.0);
    let stage = 48.0 * scale;
    (stage.max(300.0), stage + 170.0)
}

/// The saved foot position {"x":…,"y":…}.
pub fn parse_pos(raw: Option<&str>) -> Option<(f64, f64)> {
    let v: serde_json::Value = serde_json::from_str(raw?).ok()?;
    let x = v.get("x")?.as_f64()?;
    let y = v.get("y")?.as_f64()?;
    (x.is_finite() && y.is_finite()).then_some((x, y))
}

/// Keeps a window of `w` × `h` at (x, y) inside the area (left, top, right, bottom).
pub fn clamp_window(x: f64, y: f64, w: f64, h: f64, area: (f64, f64, f64, f64)) -> (f64, f64) {
    let (l, t, r, b) = area;
    (x.min(r - w).max(l), y.min(b - h).max(t))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_and_ranges() {
        assert!(!is_on(None));
        assert!(!is_on(Some("0")));
        assert!(is_on(Some("1")));
        assert_eq!(size(None), 96.0);
        assert_eq!(size(Some("9000")), 256.0);
        assert_eq!(size(Some("x")), 96.0);
    }

    #[test]
    fn window_fits_the_stage_and_the_bubble() {
        assert_eq!(window_size(96.0), (300.0, 192.0 + 170.0));
        assert_eq!(window_size(256.0), (480.0, 480.0 + 170.0));
        assert_eq!(window_size(48.0).0, 300.0);
    }

    #[test]
    fn saved_position_parses_and_stays_on_screen() {
        assert_eq!(parse_pos(Some(r#"{"x":10.5,"y":20}"#)), Some((10.5, 20.0)));
        assert_eq!(parse_pos(Some("nope")), None);
        assert_eq!(parse_pos(None), None);
        assert_eq!(clamp_window(5000.0, -50.0, 300.0, 400.0, (0.0, 0.0, 1920.0, 1040.0)), (1620.0, 0.0));
    }
}
