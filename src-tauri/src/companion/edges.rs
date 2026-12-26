//! Companion: the window edges it can sit on. From the open windows in z-order (front first), each window's top
//! edge minus the parts covered by windows in front of it. Pure, so it is tested without a desktop.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// A free strip along a top edge, in the same units as the rects.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Edge {
    pub x0: f64,
    pub x1: f64,
    pub y: f64,
}

/// Removes `cut` from every interval in `parts`.
fn subtract(parts: Vec<(f64, f64)>, cut: (f64, f64)) -> Vec<(f64, f64)> {
    let mut out = Vec::new();
    for (a, b) in parts {
        if cut.1 <= a || cut.0 >= b {
            out.push((a, b));
            continue;
        }
        if cut.0 > a {
            out.push((a, cut.0));
        }
        if cut.1 < b {
            out.push((cut.1, b));
        }
    }
    out
}

/// Visible top edges at least `min_w` wide, front windows first. Windows smaller than 120 × 60 are skipped.
pub fn visible_edges(front_first: &[Rect], min_w: f64) -> Vec<Edge> {
    let mut out = Vec::new();
    for (i, r) in front_first.iter().enumerate() {
        if r.w < 120.0 || r.h < 60.0 {
            continue;
        }
        let y = r.y;
        let mut parts = vec![(r.x, r.x + r.w)];
        for f in &front_first[..i] {
            // A window in front covers the edge where it spans the edge's line.
            if f.y <= y && f.y + f.h > y {
                parts = subtract(parts, (f.x, f.x + f.w));
            }
        }
        out.extend(parts.into_iter().filter(|(a, b)| b - a >= min_w).map(|(x0, x1)| Edge { x0, x1, y }));
    }
    out
}

/// Scales physical pixels to the companion window's logical pixels.
pub fn to_logical(e: &[Edge], scale: f64) -> Vec<Edge> {
    let s = if scale > 0.0 { scale } else { 1.0 };
    e.iter().map(|e| Edge { x0: e.x0 / s, x1: e.x1 / s, y: e.y / s }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn r(x: f64, y: f64, w: f64, h: f64) -> Rect {
        Rect { x, y, w, h }
    }

    #[test]
    fn an_uncovered_window_gives_its_whole_top_edge() {
        assert_eq!(visible_edges(&[r(100.0, 200.0, 800.0, 600.0)], 40.0), vec![Edge { x0: 100.0, x1: 900.0, y: 200.0 }]);
    }

    #[test]
    fn a_window_in_front_cuts_the_edge_in_two() {
        let front = r(400.0, 100.0, 200.0, 300.0); // spans y = 200
        let back = r(100.0, 200.0, 800.0, 600.0);
        let e = visible_edges(&[front, back], 40.0);
        assert!(e.contains(&Edge { x0: 100.0, x1: 400.0, y: 200.0 }));
        assert!(e.contains(&Edge { x0: 600.0, x1: 900.0, y: 200.0 }));
        assert!(e.contains(&Edge { x0: 400.0, x1: 600.0, y: 100.0 }), "the front window's own edge");
    }

    #[test]
    fn a_window_behind_never_cuts_and_a_window_below_the_line_never_cuts() {
        let back = r(100.0, 200.0, 800.0, 600.0);
        let lower = r(300.0, 500.0, 200.0, 200.0); // in front but below y = 200
        let e = visible_edges(&[lower, back], 40.0);
        assert!(e.contains(&Edge { x0: 100.0, x1: 900.0, y: 200.0 }));
    }

    #[test]
    fn narrow_strips_and_tiny_windows_are_dropped() {
        let front = r(130.0, 100.0, 760.0, 300.0); // leaves 30 px either side
        let back = r(100.0, 200.0, 800.0, 600.0);
        let e = visible_edges(&[front, back, r(0.0, 0.0, 50.0, 50.0)], 40.0);
        assert_eq!(e, vec![Edge { x0: 130.0, x1: 890.0, y: 100.0 }]);
    }

    #[test]
    fn logical_pixels_divide_by_the_scale() {
        let e = to_logical(&[Edge { x0: 150.0, x1: 300.0, y: 450.0 }], 1.5);
        assert_eq!(e, vec![Edge { x0: 100.0, x1: 200.0, y: 300.0 }]);
    }
}
