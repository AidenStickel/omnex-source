//! Camera: snap to buttons (owner, 2026-12-29). The hand only has to bring the cursor NEAR a control: the cursor is
//! eased onto the closest button, link, tab, menu item, checkbox or text box, so a pinch lands on target despite
//! 20–40 px of hand jitter. Pure rules here (tested below); snap_live.rs feeds them the controls near the cursor
//! (UI Automation, Windows) and mouse.rs moves and clicks with the result.
//!
//! - Eligible: controls whose EDGE is within the radius (default 40 px) of the raw cursor.
//! - Choice: a control the cursor is inside wins (the smallest one); else the one the hand is moving toward.
//! - Pull: the cursor is eased (never teleported) part of the way to the center: off, light, medium or strong.
//!   A text box isn't pulled to its center; the cursor just stays inside it.
//! - Stickiness: once locked, the lock holds until the raw cursor leaves the control by a margin.
//! - Fast moves (above `fast` px/s) let go mid-move; the snap comes back as the hand slows.
//! - While a button is held (a drag), the offset from the press is kept as it was: no jump, no new lock.
#![cfg_attr(not(windows), allow(dead_code))]

use serde::{Deserialize, Serialize};

use super::mouse::Rect;

/// How strongly the cursor is pulled to a locked control's center.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Pull {
    Off,
    Light,
    #[default]
    Medium,
    Strong,
}

impl Pull {
    /// The part of the way to the center the cursor goes (0 = not at all, 1 = right onto it).
    pub fn amount(self) -> f64 {
        match self {
            Pull::Off => 0.0,
            Pull::Light => 0.45,
            Pull::Medium => 0.8,
            Pull::Strong => 1.0,
        }
    }
    /// How quickly it gets there (ms; about two thirds of the way after this long).
    pub fn ease_ms(self) -> f64 {
        match self {
            Pull::Off | Pull::Medium => 80.0,
            Pull::Light => 110.0,
            Pull::Strong => 55.0,
        }
    }
}

/// How hard a lock is to leave.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Stick {
    Low,
    #[default]
    Medium,
    High,
}

impl Stick {
    /// Pixels the raw cursor may leave a locked control by before it lets go.
    pub fn margin(self) -> f64 {
        match self {
            Stick::Low => 6.0,
            Stick::Medium => 14.0,
            Stick::High => 26.0,
        }
    }
}

/// The settings (the window sends them; `camera.mouse.snap*` keys, src/lib/camera/mouse/mouseCfg.ts).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SnapCfg {
    pub on: bool,
    pub pull: Pull,
    /// Pixels from the cursor to a control's edge (10..120).
    pub radius: f64,
    pub stick: Stick,
    /// Pixels a second above which the pull lets go (it comes back under 60% of it).
    pub fast: f64,
    /// Skip full-screen windows (games, videos).
    pub skip_full: bool,
    /// Programs never snapped in (file names, "game" or "game.exe").
    pub apps: Vec<String>,
}

impl Default for SnapCfg {
    fn default() -> Self {
        SnapCfg { on: true, pull: Pull::Medium, radius: 40.0, stick: Stick::Medium, fast: 1200.0, skip_full: true, apps: Vec::new() }
    }
}

impl SnapCfg {
    /// Out-of-range values brought back in (the settings are typed by hand in the database too).
    pub fn tidy(mut self) -> Self {
        self.radius = if self.radius.is_finite() { self.radius.clamp(10.0, 120.0) } else { 40.0 };
        self.fast = if self.fast.is_finite() { self.fast.clamp(300.0, 6000.0) } else { 1200.0 };
        self.apps = self.apps.iter().map(|a| app_stem(a)).filter(|a| !a.is_empty()).collect();
        self
    }
    /// Whether a program (its path or file name) is on the "never snap" list.
    pub fn excluded(&self, exe: &str) -> bool {
        let e = app_stem(exe);
        !e.is_empty() && self.apps.contains(&e)
    }
}

/// "C:\\Games\\Game.EXE" → "game".
pub fn app_stem(s: &str) -> String {
    let name = s.trim().rsplit(['\\', '/']).next().unwrap_or("").to_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).trim().to_string()
}

/// A control the cursor may snap to (physical px on the virtual desktop). `text` = a text box.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Ctl {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub text: bool,
}

impl Ctl {
    pub fn center(&self) -> (f64, f64) {
        (self.x as f64 + self.w as f64 / 2.0, self.y as f64 + self.h as f64 / 2.0)
    }
    pub fn area(&self) -> i64 {
        self.w as i64 * self.h as i64
    }
    /// Distance from a point to the box's edge (0 inside).
    pub fn edge_dist(&self, p: (f64, f64)) -> f64 {
        let dx = (self.x as f64 - p.0).max(p.0 - (self.x + self.w) as f64).max(0.0);
        let dy = (self.y as f64 - p.1).max(p.1 - (self.y + self.h) as f64).max(0.0);
        dx.hypot(dy)
    }
    /// The nearest point at least `inset` px inside the box.
    pub fn clamp_in(&self, p: (f64, f64), inset: f64) -> (f64, f64) {
        let ix = inset.min(self.w as f64 / 2.0);
        let iy = inset.min(self.h as f64 / 2.0);
        (p.0.clamp(self.x as f64 + ix, (self.x + self.w) as f64 - ix), p.1.clamp(self.y as f64 + iy, (self.y + self.h) as f64 - iy))
    }
}

/// UI Automation kinds (hands_uia::kind_name) that snap: Some(true) = a text box, Some(false) = pulled to its center.
pub fn snap_kind(kind: &str) -> Option<bool> {
    match kind {
        "edit" => Some(true),
        "button" | "splitbutton" | "link" | "hyperlink" | "tabitem" | "menuitem" | "checkbox" | "radio" | "listitem" | "treeitem" | "dataitem" | "combobox" | "headeritem" => Some(false),
        _ => None,
    }
}

/// A control worth snapping to, or None: a snapping kind, enabled, not a close button (a slip there loses work),
/// at least 6 px across, at most `max_area` (a quarter of a screen: panes and documents aren't targets) and on a
/// screen.
#[allow(clippy::too_many_arguments)]
pub fn usable(kind: &str, close: bool, enabled: bool, x: i32, y: i32, w: i32, h: i32, max_area: i64, desk: Option<Rect>) -> Option<Ctl> {
    let text = snap_kind(kind)?;
    if !enabled || close || w < 6 || h < 6 || (w as i64 * h as i64) > max_area {
        return None;
    }
    if let Some(d) = desk
        && (x + w <= d.x || y + h <= d.y || x >= d.x + d.w || y >= d.y + d.h)
    {
        return None;
    }
    Some(Ctl { x, y, w, h, text })
}

/// Speeds under this (px/s) say nothing about where the hand is going.
const AIM_MIN_SPEED: f64 = 40.0;

/// The control to lock onto from the raw cursor `p`, moving at `vel` px/s: the smallest one it is inside, else the
/// best of those within `radius` of their edge, where moving toward one counts for it and away against it.
pub fn pick(ctls: &[Ctl], p: (f64, f64), vel: (f64, f64), radius: f64) -> Option<Ctl> {
    if let Some(c) = ctls.iter().filter(|c| c.edge_dist(p) == 0.0).min_by_key(|c| c.area()) {
        return Some(*c);
    }
    let speed = vel.0.hypot(vel.1);
    let score = |c: &Ctl| {
        let d = c.edge_dist(p);
        let (cx, cy) = c.center();
        let (tx, ty) = (cx - p.0, cy - p.1);
        let cd = tx.hypot(ty);
        let toward = if speed >= AIM_MIN_SPEED && cd > 0.0 { (vel.0 * tx + vel.1 * ty) / (speed * cd) } else { 0.0 };
        d * (1.0 - 0.6 * toward) + 0.05 * cd
    };
    ctls.iter().filter(|c| c.edge_dist(p) <= radius).min_by(|a, b| score(a).total_cmp(&score(b))).copied()
}

/// One step's answer: where the cursor goes, and the control it is locked on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Step {
    pub x: i32,
    pub y: i32,
    pub target: Option<Ctl>,
}

/// How quickly a leftover offset goes away after the lock lets go (ms).
const RELEASE_MS: f64 = 45.0;
/// The speed estimate looks back about this far (ms).
const VEL_MS: f64 = 60.0;

/// The snap state across cursor moves.
#[derive(Default, Debug)]
pub struct Snapper {
    /// Output minus raw (eased).
    offset: (f64, f64),
    prev: Option<(f64, f64, f64)>,
    vel: (f64, f64),
    target: Option<Ctl>,
    fast: bool,
    /// The offset kept while a button is held.
    grip: Option<(f64, f64)>,
    last: Option<(f64, f64)>,
}

impl Snapper {
    pub fn reset(&mut self) {
        *self = Snapper::default();
    }

    pub fn target(&self) -> Option<Ctl> {
        self.target
    }

    /// Moving too fast to snap (the pull let go).
    pub fn is_fast(&self) -> bool {
        self.fast
    }

    /// Speed estimate (px/s).
    pub fn speed(&self) -> f64 {
        self.vel.0.hypot(self.vel.1)
    }

    /// One cursor move: the raw pixel at `t_ms`, the controls near it, the settings, and whether a button is held.
    pub fn step(&mut self, raw: (i32, i32), t_ms: f64, ctls: &[Ctl], cfg: &SnapCfg, held: bool) -> Step {
        let r = (raw.0 as f64, raw.1 as f64);
        let dt = self.prev.map(|p| t_ms - p.2).filter(|d| d.is_finite() && *d > 0.0);
        match (self.prev, dt) {
            (Some(p), Some(dt)) if dt < 250.0 => {
                let inst = ((r.0 - p.0) * 1000.0 / dt, (r.1 - p.1) * 1000.0 / dt);
                let a = 1.0 - (-dt / VEL_MS).exp();
                self.vel = (self.vel.0 + (inst.0 - self.vel.0) * a, self.vel.1 + (inst.1 - self.vel.1) * a);
            }
            (Some(_), None) => {}
            _ => self.vel = (0.0, 0.0),
        }
        self.prev = Some((r.0, r.1, t_ms));
        let speed = self.speed();
        if speed > cfg.fast {
            self.fast = true;
        } else if speed < cfg.fast * 0.6 {
            self.fast = false;
        }
        let dt = dt.unwrap_or(0.0).min(100.0);
        if !cfg.on {
            self.target = None;
            self.offset = (0.0, 0.0);
            self.grip = None;
        } else if held {
            let g = *self.grip.get_or_insert(self.offset);
            self.target = None;
            self.offset = g;
        } else if self.fast {
            self.grip = None;
            self.target = None;
            self.offset = (0.0, 0.0);
        } else {
            self.grip = None;
            let margin = cfg.stick.margin();
            let keep = self.target.filter(|c| ctls.contains(c) && c.edge_dist(r) <= margin);
            self.target = keep.or_else(|| pick(ctls, r, self.vel, cfg.radius));
            let want = match self.target {
                Some(c) if cfg.pull != Pull::Off => {
                    let to = if c.text { c.clamp_in(r, 3.0) } else { let (cx, cy) = c.center(); let k = cfg.pull.amount(); (r.0 + (cx - r.0) * k, r.1 + (cy - r.1) * k) };
                    (to.0 - r.0, to.1 - r.1)
                }
                _ => (0.0, 0.0),
            };
            let ms = if self.target.is_some() { cfg.pull.ease_ms() } else { RELEASE_MS };
            let a = 1.0 - (-dt / ms).exp();
            self.offset = (self.offset.0 + (want.0 - self.offset.0) * a, self.offset.1 + (want.1 - self.offset.1) * a);
            if self.offset.0.hypot(self.offset.1) < 0.5 && want == (0.0, 0.0) {
                self.offset = (0.0, 0.0);
            }
        }
        let out = (r.0 + self.offset.0, r.1 + self.offset.1);
        self.last = Some(out);
        Step { x: out.0.round() as i32, y: out.1.round() as i32, target: self.target }
    }

    /// A button went down with the cursor moved to `at` (the click point): the drag keeps that offset.
    pub fn pressed(&mut self, at: (i32, i32)) {
        if let Some(p) = self.prev {
            self.offset = (at.0 as f64 - p.0, at.1 as f64 - p.1);
            self.grip = Some(self.offset);
            self.last = Some((at.0 as f64, at.1 as f64));
        }
    }

    /// Where a click goes: a locked control's center (a text box: the cursor's place, kept inside it), else None
    /// (click where the cursor is).
    pub fn click_point(&self) -> Option<(i32, i32)> {
        let c = self.target?;
        let p = if c.text { c.clamp_in(self.last.unwrap_or(c.center()), 3.0) } else { c.center() };
        Some((p.0.round() as i32, p.1.round() as i32))
    }
}

/// Where a one-off tap (hands on screen) at `p` goes with these controls: the chosen control's center (a text box:
/// the tap kept inside it), else `p` itself.
pub fn tap_point(ctls: &[Ctl], p: (i32, i32), cfg: &SnapCfg) -> (i32, i32) {
    if !cfg.on {
        return p;
    }
    let f = (p.0 as f64, p.1 as f64);
    match pick(ctls, f, (0.0, 0.0), cfg.radius) {
        Some(c) if c.text => {
            let q = c.clamp_in(f, 3.0);
            (q.0.round() as i32, q.1.round() as i32)
        }
        Some(c) => {
            let (cx, cy) = c.center();
            (cx.round() as i32, cy.round() as i32)
        }
        None => p,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const B: Ctl = Ctl { x: 100, y: 100, w: 80, h: 30, text: false };
    fn cfg() -> SnapCfg {
        SnapCfg::default()
    }
    /// Steps a Snapper `n` frames 16 ms apart at one raw point; returns the last step.
    fn hold(s: &mut Snapper, at: (i32, i32), t0: f64, n: usize, ctls: &[Ctl], c: &SnapCfg) -> (Step, f64) {
        let mut last = s.step(at, t0, ctls, c, false);
        let mut t = t0;
        for _ in 1..n {
            t += 16.0;
            last = s.step(at, t, ctls, c, false);
        }
        (last, t)
    }

    #[test]
    fn defaults_and_tidying() {
        let c = cfg();
        assert!(c.on && c.skip_full);
        assert_eq!((c.pull, c.stick, c.radius), (Pull::Medium, Stick::Medium, 40.0));
        let t = SnapCfg { radius: 9999.0, fast: f64::NAN, apps: vec!["C:\\Games\\Doom.EXE".into(), "  ".into(), "steam".into()], ..cfg() }.tidy();
        assert_eq!(t.radius, 120.0);
        assert_eq!(t.fast, 1200.0);
        assert_eq!(t.apps, vec!["doom", "steam"]);
        assert!(t.excluded("D:/x/DOOM.exe") && t.excluded("steam") && !t.excluded("chrome.exe") && !t.excluded(""));
        // The window sends camelCase JSON; missing keys keep their defaults.
        let j: SnapCfg = serde_json::from_str(r#"{"on":false,"pull":"strong","skipFull":false}"#).unwrap();
        assert_eq!((j.on, j.pull, j.skip_full, j.radius), (false, Pull::Strong, false, 40.0));
    }

    #[test]
    fn distance_is_measured_to_the_edge_not_the_center() {
        assert_eq!(B.edge_dist((120.0, 110.0)), 0.0, "inside");
        assert_eq!(B.edge_dist((90.0, 115.0)), 10.0, "left of it");
        assert_eq!(B.edge_dist((140.0, 165.0)), 35.0, "below it");
        assert!((B.edge_dist((70.0, 60.0)) - 50.0).abs() < 1e-9, "a corner: 30-40-50");
        // A wide control 35 px below its edge is eligible even though its center is far away.
        let wide = Ctl { x: 0, y: 0, w: 600, h: 20, text: false };
        assert_eq!(pick(&[wide], (580.0, 55.0), (0.0, 0.0), 40.0), Some(wide));
        assert_eq!(pick(&[wide], (580.0, 61.0), (0.0, 0.0), 40.0), None, "41 px from the edge: too far");
    }

    #[test]
    fn inside_wins_then_the_smallest() {
        let row = Ctl { x: 0, y: 90, w: 400, h: 50, text: false };
        let near = Ctl { x: 200, y: 145, w: 60, h: 20, text: false };
        assert_eq!(pick(&[row, B, near], (120.0, 110.0), (0.0, 0.0), 40.0), Some(B), "the checkbox inside a list row");
        assert_eq!(pick(&[row, near], (210.0, 138.0), (0.0, 0.0), 40.0), Some(row), "inside beats a control 7 px away");
    }

    #[test]
    fn the_control_you_move_toward_wins_over_the_nearest() {
        // Two buttons, the cursor between them: 10 px from A's edge, 16 px from C's.
        let a = Ctl { x: 0, y: 0, w: 50, h: 30, text: false };
        let c = Ctl { x: 76, y: 0, w: 50, h: 30, text: false };
        let p = (60.0, 15.0);
        assert_eq!(pick(&[a, c], p, (0.0, 0.0), 40.0), Some(a), "standing still: the nearest");
        assert_eq!(pick(&[a, c], p, (300.0, 0.0), 40.0), Some(c), "moving right: the one ahead");
        assert_eq!(pick(&[a, c], p, (-300.0, 0.0), 40.0), Some(a));
        assert_eq!(pick(&[a, c], p, (20.0, 0.0), 40.0), Some(a), "a drift too slow to mean anything");
    }

    #[test]
    fn the_cursor_eases_onto_the_center_without_teleporting() {
        let mut s = Snapper::default();
        let c = cfg();
        let first = s.step((95, 112), 0.0, &[B], &c, false);
        assert_eq!(first.target, Some(B), "locked at once");
        assert_eq!((first.x, first.y), (95, 112), "but no jump on the first frame");
        let second = s.step((95, 112), 16.0, &[B], &c, false);
        assert!(second.x > 95 && second.x < 130, "part of the way: {}", second.x);
        let (end, _) = hold(&mut s, (95, 112), 32.0, 40, &[B], &c);
        // Medium pulls 80% of the way to the center (140, 115).
        assert_eq!((end.x, end.y), (131, 114));
        let mut strong = Snapper::default();
        let (e2, _) = hold(&mut strong, (95, 112), 0.0, 40, &[B], &SnapCfg { pull: Pull::Strong, ..c.clone() });
        assert_eq!((e2.x, e2.y), (140, 115), "strong: right onto the center");
        let mut light = Snapper::default();
        let (e3, _) = hold(&mut light, (95, 112), 0.0, 60, &[B], &SnapCfg { pull: Pull::Light, ..c.clone() });
        assert_eq!((e3.x, e3.y), (115, 113), "light: about half way");
        let mut off = Snapper::default();
        let (e4, _) = hold(&mut off, (95, 112), 0.0, 40, &[B], &SnapCfg { pull: Pull::Off, ..c });
        assert_eq!((e4.x, e4.y, e4.target), (95, 112, Some(B)), "off: no pull, but still locked for the click");
        assert_eq!(off.click_point(), Some((140, 115)));
    }

    #[test]
    fn a_lock_holds_until_the_cursor_leaves_by_the_margin() {
        let mut s = Snapper::default();
        let c = cfg();
        let other = Ctl { x: 100, y: 145, w: 80, h: 30, text: false };
        let (_, t) = hold(&mut s, (140, 120), 0.0, 10, &[B, other], &c);
        assert_eq!(s.target(), Some(B));
        // 13 px below B (and 12 px above the other button): medium stickiness (14 px) keeps B.
        let (st, t) = hold(&mut s, (140, 143), t + 16.0, 30, &[B, other], &c);
        assert_eq!(st.target, Some(B));
        let (st, _) = hold(&mut s, (140, 146), t + 16.0, 30, &[B, other], &c);
        assert_eq!(st.target, Some(other), "out by more than the margin: the next one");
        let mut low = Snapper::default();
        let lc = SnapCfg { stick: Stick::Low, ..c };
        let (_, t) = hold(&mut low, (140, 120), 0.0, 10, &[B, other], &lc);
        let (st, _) = hold(&mut low, (140, 143), t + 16.0, 30, &[B, other], &lc);
        assert_eq!(st.target, Some(other), "low stickiness lets go sooner");
    }

    #[test]
    fn fast_moves_let_go_and_slowing_down_snaps_again() {
        let mut s = Snapper::default();
        let c = cfg();
        let (_, mut t) = hold(&mut s, (20, 115), 0.0, 10, &[B], &c);
        assert_eq!(s.target(), None, "80 px away: nothing");
        // 40 px a frame = 2,500 px/s, passing right over the button.
        let mut x = 20;
        let mut freed = false;
        for _ in 0..6 {
            t += 16.0;
            x += 40;
            let st = s.step((x, 115), t, &[B], &c, false);
            if st.target.is_none() && s.speed() > c.fast {
                freed = true;
                assert_eq!(st.x, x, "no pull while fast");
            }
        }
        assert!(freed, "a fast pass doesn't stick");
        // The hand stops just right of the button: once slow again, it snaps.
        let (st, _) = hold(&mut s, (190, 115), t + 16.0, 30, &[B], &c);
        assert_eq!(st.target, Some(B));
    }

    #[test]
    fn text_boxes_keep_the_cursor_inside_but_dont_pull_to_center() {
        let edit = Ctl { x: 0, y: 0, w: 300, h: 24, text: true };
        let mut s = Snapper::default();
        let c = cfg();
        let (st, t) = hold(&mut s, (40, 10), 0.0, 20, &[edit], &c);
        assert_eq!((st.x, st.y, st.target), (40, 10, Some(edit)), "inside: left alone (no pull to x 150)");
        let (st, _) = hold(&mut s, (40, 32), t + 16.0, 40, &[edit], &c);
        assert_eq!((st.x, st.y), (40, 21), "just below: kept 3 px inside");
        assert_eq!(s.click_point(), Some((40, 21)), "the click goes where the cursor is, inside the box");
    }

    #[test]
    fn a_held_button_keeps_the_offset_and_never_locks() {
        let mut s = Snapper::default();
        let c = cfg();
        let (st, mut t) = hold(&mut s, (95, 112), 0.0, 40, &[B], &c);
        let off = st.x - 95;
        assert!(off > 20);
        for i in 1..20 {
            t += 16.0;
            let st = s.step((95 + i * 10, 112), t, &[B], &c, true);
            assert_eq!(st.target, None, "dragging: no lock");
            assert_eq!(st.x - (95 + i * 10), off, "the cursor moves with the hand from where it was pressed (no jump)");
        }
        // A press moved onto the click point: the drag carries on from there.
        let mut p = Snapper::default();
        let (_, t2) = hold(&mut p, (95, 112), 0.0, 40, &[B], &c);
        p.pressed((140, 115));
        let st2 = p.step((105, 112), t2 + 16.0, &[B], &c, true);
        assert_eq!((st2.x, st2.y), (150, 115));
        // Let go away from anything: the leftover offset eases away.
        let (st, _) = hold(&mut s, (600, 400), t + 16.0, 30, &[B], &c);
        assert_eq!((st.x, st.y, st.target), (600, 400, None));
    }

    #[test]
    fn off_or_no_controls_means_the_raw_cursor() {
        let mut s = Snapper::default();
        let off = SnapCfg { on: false, ..cfg() };
        let (st, _) = hold(&mut s, (95, 112), 0.0, 20, &[B], &off);
        assert_eq!((st.x, st.y, st.target), (95, 112, None));
        assert_eq!(s.click_point(), None);
        // The control vanishes (the page changed, or the program is excluded): the lock goes too.
        let mut s = Snapper::default();
        let (_, t) = hold(&mut s, (95, 112), 0.0, 20, &[B], &cfg());
        let (st, _) = hold(&mut s, (95, 112), t + 16.0, 30, &[], &cfg());
        assert_eq!((st.x, st.y, st.target), (95, 112, None));
    }

    #[test]
    fn which_controls_count() {
        let d = Some(Rect { x: 0, y: 0, w: 1920, h: 1080 });
        let q = 1920 * 1080 / 4;
        assert!(usable("button", false, true, 10, 10, 80, 24, q, d).is_some());
        assert_eq!(usable("edit", false, true, 10, 10, 200, 24, q, d).map(|c| c.text), Some(true));
        assert!(usable("pane", false, true, 10, 10, 80, 24, q, d).is_none(), "panes aren't targets");
        assert!(usable("document", false, true, 10, 10, 80, 24, q, d).is_none());
        assert!(usable("button", false, false, 10, 10, 80, 24, q, d).is_none(), "disabled");
        assert!(usable("button", true, true, 10, 10, 80, 24, q, d).is_none(), "close buttons never pull");
        assert!(usable("listitem", false, true, 0, 0, 1200, 600, q, d).is_none(), "bigger than a quarter screen");
        assert!(usable("link", false, true, 0, 0, 4, 20, q, d).is_none(), "too thin");
        assert!(usable("link", false, true, 2000, 10, 40, 20, q, d).is_none(), "off every screen");
        assert!(usable("link", false, true, -30, 10, 40, 20, q, d).is_some(), "partly on screen");
    }

    #[test]
    fn a_tap_goes_to_the_nearest_control() {
        let c = cfg();
        let edit = Ctl { x: 0, y: 200, w: 300, h: 24, text: true };
        assert_eq!(tap_point(&[B, edit], (95, 112), &c), (140, 115));
        assert_eq!(tap_point(&[B, edit], (50, 230), &c), (50, 221), "a text box: kept inside, not centered");
        assert_eq!(tap_point(&[B, edit], (600, 600), &c), (600, 600), "nothing near: where it was");
        assert_eq!(tap_point(&[B], (95, 112), &SnapCfg { on: false, ..c }), (95, 112));
    }

    #[test]
    fn a_step_is_cheap() {
        // 150 controls (the most the reader keeps), 2,000 steps: well under a millisecond each.
        let ctls: Vec<Ctl> = (0..150).map(|i| Ctl { x: (i % 15) * 90, y: (i / 15) * 40, w: 80, h: 30, text: i % 7 == 0 }).collect();
        let mut s = Snapper::default();
        let c = cfg();
        let t0 = std::time::Instant::now();
        for i in 0..2000 {
            let _ = s.step((300 + (i % 50), 200 + (i % 13)), i as f64 * 16.0, &ctls, &c, false);
        }
        let per = t0.elapsed().as_secs_f64() * 1e6 / 2000.0;
        println!("snap step: {per:.2} µs");
        assert!(per < 500.0, "{per} µs a step");
    }
}
