// Hands on screen, flick and snap (owner, 2026-12-29: "trying to get something to go full screen again once i let
// go after dragging it around feels impossible", "Flicking isn't very responsive"). Flicks measured against the
// monitor's height and evaluated as the fingers open; flick up maximizes; edge drops (top, sides, corners) with a
// preview; a maximized window let go where it was grabbed goes full screen again; a quick double pinch on a title
// bar toggles. Run: node --test tests/ui/handsSnap.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK, FOUR_MONITORS } from "../../src/lib/camera/handscreen/geo.ts";
import { FLICK_SENS, flickOf } from "../../src/lib/camera/handscreen/flick.ts";
import { EDGE, EdgeWatch, onTitle, snapRect, zoneAt } from "../../src/lib/camera/handscreen/snapzone.ts";
import { makeTrace, path } from "../fixtures/hands-traces.mjs";
import { replay } from "../fixtures/hands-replay.mjs";

// Work areas: a 40 px taskbar at the bottom of every monitor.
const WORK = FOUR_MONITORS.map((m) => ({ ...m, h: m.h - 40 }));
const C = { ...DEFAULT_ENGINE };
const WIN = { id: 7, x: 300, y: 200, w: 800, h: 500, title: "notes.txt - Notepad", unsaved: false, browser: false, max: false };
const MAXED = { ...WIN, id: 8, x: -8, y: -8, w: 1936, h: 1040, max: true };
const H = (x, y, pinch = 0.1, extra = {}) => ({ id: 1, at: { x, y }, raw: { x, y }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN, side: "Right", ...extra });

function rig(ms = 33, cfg = {}) {
  const e = new HandScreenEngine(FOUR_DESK, { ...DEFAULT_ENGINE, ...cfg });
  e.screens = FOUR_MONITORS;
  e.work = WORK;
  const g = { e, ms, t: 0, ops: [], views: [] };
  g.step = (...hands) => {
    const o = e.step(hands, g.t);
    g.ops.push(...o.ops.map((x) => ({ ...x, t: g.t })));
    g.views = o.views;
    g.t += ms;
  };
  g.run = (n, f) => {
    for (let i = 0; i < n; i++) g.step(...f(i));
  };
  g.of = (op) => g.ops.filter((o) => o.op === op);
  return g;
}
/** Grab at (x, y) on `win`: pinch, hold still past the tap time. */
const grab = (g, x, y, win = WIN) => g.run(Math.ceil(320 / g.ms) + 1, () => [H(x, y, 0.1, { hover: win })]);
const open = (g, x, y, n = Math.ceil(170 / g.ms)) => g.run(n, () => [H(x, y, 0.9)]);

// ---------- the flick itself ----------

test("flick: measured against the monitor's height, in ms, at 30 and 60 checks a second", () => {
  for (const fps of [30, 60]) {
    const dt = 1000 / fps;
    // A wrist flick: 200 px (a fifth of the screen) in 130 ms.
    const fast = Array.from({ length: Math.round(130 / dt) + 1 }, (_, i) => ({ t: i * dt, x: 500, y: 300 + (200 * i * dt) / 130 }));
    const end = fast.at(-1).t;
    assert.equal(flickOf(fast, end, 1080, C, dt), 1, `${fps} fps down`);
    assert.equal(flickOf(fast.map((s) => ({ ...s, y: 1000 - s.y })), end, 1080, C, dt), -1, `${fps} fps up`);
    // A brisk drag: 600 px/s (about half a screen a second) never counts, however long.
    const drag = Array.from({ length: 30 }, (_, i) => ({ t: i * dt, x: 500, y: 100 + 0.6 * i * dt }));
    assert.equal(flickOf(drag, drag.at(-1).t, 1080, C, dt), 0, `${fps} fps drag`);
  }
  // Mostly sideways is the throw to the next monitor, not a flick.
  assert.equal(flickOf([{ t: 0, x: 0, y: 300 }, { t: 100, x: 400, y: 450 }], 100, 1080, C), 0);
  // A taller monitor needs a longer flick.
  const f = [{ t: 0, x: 0, y: 300 }, { t: 100, x: 0, y: 450 }];
  assert.equal(flickOf(f, 100, 1080, C), 1);
  assert.equal(flickOf(f, 100, 2160, C), 0);
});

test("flick: the tracker's guesses count for the distance, but never alone", () => {
  // The camera saw the start of the flick, then lost the blurred hand: the guesses carry it on.
  const seen = [{ t: 0, x: 0, y: 300 }, { t: 33, x: 0, y: 340 }, { t: 66, x: 0, y: 380 }, { t: 100, x: 0, y: 440, p: true }, { t: 133, x: 0, y: 500, p: true }];
  assert.equal(flickOf(seen, 133, 1080, C), 1);
  assert.equal(flickOf(seen.filter((s) => !s.p), 133, 1080, C), 0, "without the guesses it is too short");
  // Guesses after a still hand don't make a flick.
  const still = [{ t: 0, x: 0, y: 300 }, { t: 33, x: 0, y: 300 }, { t: 66, x: 0, y: 700, p: true }, { t: 100, x: 0, y: 900, p: true }];
  assert.equal(flickOf(still, 100, 1080, C), 0);
  // One real sight is not enough.
  assert.equal(flickOf([{ t: 0, x: 0, y: 300 }, { t: 33, x: 0, y: 600, p: true }, { t: 66, x: 0, y: 800, p: true }], 66, 1080, C), 0);
});

test("flick: sensitivity low / medium / high", () => {
  const f = [{ t: 0, x: 0, y: 300 }, { t: 60, x: 0, y: 340 }, { t: 120, x: 0, y: 420 }];
  const at = (s) => flickOf(f, 120, 1080, { ...C, ...FLICK_SENS[s] });
  assert.deepEqual([at("low"), at("medium"), at("high")], [0, 0, 1]);
  assert.deepEqual(FLICK_SENS.medium, { flickDist: DEFAULT_ENGINE.flickDist, flickSpeed: DEFAULT_ENGINE.flickSpeed });
});

// ---------- the engine: flicks ----------

for (const ms of [33, 17]) {
  test(`engine ${ms} ms: flick down minimizes (back where it was), flick up maximizes on the window's monitor`, () => {
    const d = rig(ms);
    grab(d, 500, 300);
    d.run(Math.round(130 / ms), (i) => [H(500, 300 + ((i + 1) * ms * 220) / 130)]);
    open(d, 500, 520);
    assert.equal(d.of("minimize").length, 1);
    assert.deepEqual(d.of("minimize")[0].back, { x: 300, y: 200, w: 800, h: 500 });
    const u = rig(ms);
    grab(u, 500, 700);
    u.run(Math.round(130 / ms), (i) => [H(500, 700 - ((i + 1) * ms * 220) / 130)]);
    open(u, 500, 480);
    const s = u.of("snap");
    assert.equal(s.length, 1);
    assert.equal(s[0].kind, "max");
    assert.equal(s[0].why, "flick");
    assert.deepEqual(s[0].area, WORK[1]);
    assert.ok(s[0].from, "where it was, for the flash");
  });
}

test("engine: a flick whose fingers open at its end still counts", () => {
  const g = rig();
  grab(g, 500, 300);
  // Under the mid-hold speed, over the let-go one: 1.3 screen heights a second, then the fingers open.
  g.run(4, (i) => [H(500, 300 + (i + 1) * 47)]);
  assert.equal(g.of("minimize").length, 0, "not yet");
  open(g, 500, 300 + 5 * 47);
  assert.equal(g.of("minimize").length, 1);
});

test("engine: flick up off keeps the window where the drag put it; a maximized window minimized comes back maximized", () => {
  const g = rig(33, { flickUp: false });
  grab(g, 500, 700);
  g.run(5, (i) => [H(500, 700 - (i + 1) * 60)]);
  open(g, 500, 400);
  assert.equal(g.of("snap").length, 0);
  const m = rig();
  grab(m, 500, 300, MAXED);
  m.run(4, (i) => [H(500, 300 + (i + 1) * 60, 0.1, { hover: MAXED })]);
  assert.deepEqual(m.of("minimize")[0].max, WORK[1]);
});

test("engine: slow drags up and down never flick", () => {
  const g = rig();
  grab(g, 500, 900);
  g.run(40, (i) => [H(500, 900 - i * 20)]);
  g.run(40, (i) => [H(500, 100 + i * 20)]);
  open(g, 500, 900);
  assert.equal(g.of("minimize").length + g.of("snap").length, 0);
});

// ---------- realistic replays (the tracker, mapper and engine) ----------

const vflick = (seed, dy, ms, after, fps) => {
  const open0 = 900 + ms + after;
  return makeTrace({ seed, fps, ms: open0 + 600, hands: [{ at: path([[0, 0.5, 0.45], [900, 0.5, 0.45], [900 + ms, 0.5, 0.45 + dy, "line"], [1100 + ms, 0.5, 0.45 + dy * 1.1, "line"]]), pose: (t) => (t >= 400 && t < open0 ? "pinch" : "open") }] });
};
const W2 = { id: 7, x: 300, y: 150, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };

// Measured on these traces with the flick before this change: 0 of 120 counted (all down; up did nothing at all).
test("replays: a wrist flick (8 to 10% of the picture in 0.12 to 0.15 s), let go as it ends or a moment later, counts at 30 and 60 fps", () => {
  let n = 0;
  let hit = 0;
  for (const fps of [30, 60])
    for (const seed of [1, 2, 3, 4, 5])
      for (const after of [0, 30, 80])
        for (const [dy, ms] of [[0.08, 120], [0.1, 150], [-0.08, 120], [-0.1, 150]]) {
        const r = replay(vflick(seed, dy, ms, after, fps), undefined, W2);
        n++;
        const ok = dy > 0 ? r.ops.some((o) => o.op === "minimize") : r.ops.some((o) => o.op === "snap" && o.why === "flick");
        if (ok) hit++;
      }
  assert.ok(hit >= n * 0.85, `${hit} of ${n} flicks counted`);
  // Too small or too slow: 6.5% of the picture in 0.12 s rarely counts (about an eighth of the screen, under speed).
  const small = [1, 2, 3, 4, 5].filter((seed) => replay(vflick(seed, 0.065, 120, 30, 30), undefined, W2).ops.some((o) => o.op === "minimize")).length;
  assert.ok(small <= 1, `${small} small flicks counted`);
});

test("replays: slow and brisk vertical drags never flick, let go after they stop", () => {
  for (const fps of [30, 60])
    for (const seed of [1, 2, 3])
      for (const [dy, ms] of [[0.2, 2100], [-0.2, 2100], [0.25, 700], [-0.25, 700]]) {
        const stop = 900 + ms;
        const tr = makeTrace({ seed, fps, ms: stop + 900, hands: [{ at: path([[0, 0.5, 0.5 - dy / 2], [900, 0.5, 0.5 - dy / 2], [stop, 0.5, 0.5 + dy / 2]]), pose: (t) => (t >= 400 && t < stop + 250 ? "pinch" : "open") }] });
        const r = replay(tr, undefined, W2);
        assert.ok(!r.ops.some((o) => o.op === "minimize" || o.op === "snap"), `${fps} ${seed} ${dy} ${ms}`);
      }
});

// ---------- edge drops ----------

test("zones: top of any monitor fills it, sides halve it, corners quarter it, from the work area", () => {
  assert.deepEqual(snapRect(WORK[1], "left"), { x: 0, y: 0, w: 960, h: 1040 });
  assert.deepEqual(snapRect(WORK[1], "br"), { x: 960, y: 520, w: 960, h: 520 });
  const z = (x, y) => zoneAt({ x, y }, FOUR_MONITORS, WORK);
  assert.deepEqual(z(900, 10).zone, { kind: "max", mon: 1, area: WORK[1], rect: WORK[1] });
  assert.equal(z(4500, 55).zone.kind, "max", "a generous band");
  assert.equal(z(4500, 70), null);
  assert.equal(z(-1915, 500).zone.kind, "left");
  assert.equal(z(-1915, 500).inner, false, "the desk's outer edge");
  assert.equal(z(5755, 500).zone.kind, "right");
  assert.equal(z(1900, 500).zone.kind, "right");
  assert.equal(z(1900, 500).inner, true, "between two monitors");
  assert.equal(z(5755, 5).zone.kind, "tr");
  assert.equal(z(-1915, 1075).zone.kind, "bl");
  assert.equal(z(900, 500), null);
  assert.ok(EDGE.topPx >= 60);
});

test("zones: an edge between monitors needs the hand to slow there; passing through doesn't", () => {
  const w = new EdgeWatch({ x: 500, y: 500 }, FOUR_MONITORS, WORK);
  assert.equal(w.update({ x: 1910, y: 500 }, 3000, 0, FOUR_MONITORS, WORK), null, "fast");
  assert.equal(w.update({ x: 1910, y: 500 }, 100, 50, FOUR_MONITORS, WORK), null, "slowed, not long enough");
  assert.equal(w.update({ x: 1912, y: 500 }, 100, 50 + EDGE.dwellMs, FOUR_MONITORS, WORK).kind, "right");
  // A zone it grabbed in counts only once it has left it.
  const t = new EdgeWatch({ x: 900, y: 20 }, FOUR_MONITORS, WORK);
  assert.equal(t.update({ x: 950, y: 20 }, 50, 0, FOUR_MONITORS, WORK), null);
  assert.equal(t.update({ x: 950, y: 300 }, 50, 100, FOUR_MONITORS, WORK), null);
  assert.equal(t.update({ x: 950, y: 20 }, 50, 200, FOUR_MONITORS, WORK).kind, "max");
});

test("engine: dragging to the top shows the preview, letting go there maximizes on that monitor", () => {
  const g = rig();
  grab(g, 500, 400);
  g.run(10, (i) => [H(500 + i * 300, 400 - i * 40)]);
  g.run(4, () => [H(3200, 20)]);
  const v = g.views[0];
  assert.equal(v.snap.kind, "max");
  assert.deepEqual(v.snap.rect, WORK[2]);
  open(g, 3200, 20);
  const s = g.of("snap");
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].kind, s[0].why], ["max", "edge"]);
  assert.deepEqual(s[0].area, WORK[2]);
});

test("engine: a quick move across monitors is not a half; slowing at the inner edge is; the setting turns it off", () => {
  const g = rig();
  grab(g, 1000, 500);
  g.run(12, (i) => [H(1000 + i * 150, 500)]);
  open(g, 2650, 500);
  assert.equal(g.of("snap").length, 0);
  const h = rig();
  grab(h, 1000, 500);
  h.run(6, (i) => [H(1000 + i * 150, 500)]);
  h.run(12, () => [H(1905, 500)]);
  assert.equal(h.views[0].snap?.kind, "right");
  open(h, 1905, 500);
  assert.deepEqual(h.of("snap").map((o) => [o.kind, o.area.x]), [["right", 0]]);
  const off = rig(33, { edges: false });
  grab(off, 500, 400);
  off.run(10, (i) => [H(500, 400 - i * 40)]);
  off.run(4, () => [H(500, 20)]);
  open(off, 500, 20);
  assert.equal(off.of("snap").length, 0);
});

// ---------- full screen again ----------

test("engine: a maximized window grabbed and let go where it was goes back to full screen; moved away it stays", () => {
  const g = rig();
  grab(g, 900, 400, MAXED);
  g.run(3, () => [H(915, 405, 0.1, { hover: MAXED })]);
  open(g, 915, 405);
  assert.deepEqual(g.of("snap").map((o) => [o.kind, o.why, o.area.x]), [["max", "place", 0]]);
  const m = rig();
  grab(m, 900, 400, MAXED);
  m.run(12, (i) => [H(900 + i * 25, 400 + i * 12, 0.1, { hover: MAXED })]);
  open(m, 1200, 544);
  assert.equal(m.of("snap").length, 0);
  const off = rig(33, { inPlace: false });
  grab(off, 900, 400, MAXED);
  open(off, 900, 400);
  assert.equal(off.of("snap").length, 0);
});

test("engine: a quick double pinch on a title bar toggles full screen; in the page it clicks twice", () => {
  const tap = (g, x, y, win) => {
    g.run(2, () => [H(x, y, 0.1, { hover: win })]);
    g.run(4, () => [H(x, y, 0.9, { hover: win })]);
  };
  const g = rig();
  tap(g, 600, 215, WIN);
  tap(g, 604, 216, WIN);
  assert.equal(g.of("click").length, 1, "the first tap clicks the title bar");
  assert.deepEqual(g.of("snap").map((o) => [o.kind, o.why]), [["max", "title"]]);
  const m = rig();
  tap(m, 900, 10, MAXED);
  tap(m, 905, 12, MAXED);
  assert.deepEqual(m.of("snap").map((o) => o.kind), ["restore"]);
  const p = rig();
  tap(p, 600, 500, WIN);
  tap(p, 604, 500, WIN);
  assert.equal(p.of("click").length, 2);
  assert.equal(p.of("snap").length, 0);
  // The caption buttons (close!) never toggle.
  assert.equal(onTitle(WIN, { x: WIN.x + WIN.w - 20, y: 210 }), false);
  assert.equal(onTitle(WIN, { x: 600, y: 215 }), true);
  const off = rig(33, { dblTitle: false });
  tap(off, 600, 215, WIN);
  tap(off, 604, 216, WIN);
  assert.equal(off.of("click").length, 2);
});

test("engine: a held window dropped by voice waits for the hand to open before grabbing again", () => {
  const g = rig();
  grab(g, 500, 300);
  g.e.drop(7);
  g.run(20, (i) => [H(500 + i * 10, 300)]);
  assert.equal(g.of("grab").length, 1);
  assert.equal(g.views[0].state, "none");
});
