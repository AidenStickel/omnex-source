// Hands on screen (spec 2026-12-27-jarvis-next.md, "Hands on screen"): the pure parts with synthetic hands and no
// camera or real windows: mapping across the owner's four monitors and the drawn skeleton, the pinch / tap / grab /
// drop state machine with hysteresis, two-hand resize (clamped), the flick, the fist-crush timing and its unsaved
// question, the both-hands activation and auto-off, pausing and restoring the other gestures and the finger mouse,
// the settings and the voice phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { anchorOf, FOUR_DESK, FOUR_MONITORS, HandMapper, palmLen, rawPx, screenOf, skeleton, toPx, toUnit } from "../../src/lib/camera/handscreen/geo.ts";
import { DEFAULT_ENGINE, HandScreenEngine, isFlick, moved, onDesk, onTabStrip, resized } from "../../src/lib/camera/handscreen/engine.ts";
import { AutoOff, BothPalms, decodeHandScreen, DEFAULT_HANDSCREEN, GATE, pauseOthers, restoreOthers, applyWatch, watchStep } from "../../src/lib/camera/handscreen/activate.ts";
import { askText, UnsavedAsk } from "../../src/lib/camera/handscreen/ask.ts";
import { hsFlag } from "../../src/lib/camera/handscreen/flag.ts";
import { DEFAULT_BOX } from "../../src/lib/camera/mouse/mouseCfg.ts";
import { handInput } from "../../src/lib/camera/mouse/clicks.ts";
import { handPose } from "../../src/lib/camera/gestures.ts";
import { gated, setGate } from "../../src/lib/camera/gestureRun.ts";
import { synthHand } from "../../src/lib/camera/track/synthHand.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";

const BOX = { x0: 1, y0: 0, x1: 0, y1: 1 }; // the whole picture, mirrored
const palm = (cx = 0.5, cy = 0.5) => synthHand({ curl: [0, 0, 0, 0], thumb: "out", cx, cy, scale: 0.15 }).image;
const fist = (cx = 0.5, cy = 0.5) => synthHand({ curl: [1, 1, 1, 1], thumb: "tucked", cx, cy, scale: 0.15 }).image;
const pinchHand = (cx = 0.5, cy = 0.5) => synthHand({ curl: [0.45, 0, 0, 0], thumb: "touch", cx, cy, scale: 0.15 }).image;

// ---------- mapping ----------

test("hands on screen: the four monitors and pixels", () => {
  assert.equal(FOUR_MONITORS.length, 4);
  assert.deepEqual(FOUR_DESK, { x: -1920, y: 0, w: 7680, h: 1080 });
  assert.deepEqual(toPx(FOUR_DESK, { x: 0, y: 0 }), { x: -1920, y: 0 });
  assert.deepEqual(toPx(FOUR_DESK, { x: 1, y: 1 }), { x: 5759, y: 1079 });
  assert.deepEqual(toPx(FOUR_DESK, { x: 9, y: -3 }), { x: 5759, y: 0 }, "clamped");
  const u = toUnit(FOUR_DESK, { x: 1920, y: 540 });
  assert.equal(u.x, 0.5);
  assert.equal(u.y, 0.5);
  // Every monitor is reachable, left to right.
  assert.equal(screenOf({ x: -1000, y: 500 }, FOUR_MONITORS), 0);
  assert.equal(screenOf({ x: 500, y: 500 }, FOUR_MONITORS), 1);
  assert.equal(screenOf({ x: 2500, y: 500 }, FOUR_MONITORS), 2);
  assert.equal(screenOf({ x: 5000, y: 500 }, FOUR_MONITORS), 3);
  assert.equal(screenOf({ x: 9000, y: 500 }, FOUR_MONITORS), 3, "beyond the right edge: the nearest");
  assert.equal(screenOf({ x: 0, y: 0 }, []), -1);
});

test("hands on screen: the hand's point maps through the mirrored box across all four monitors", () => {
  // The picture mirrors: the hand on the picture's right is on the left monitor.
  assert.ok(rawPx({ x: 0.95, y: 0.5 }, BOX, 1, FOUR_DESK).x < -1000);
  assert.ok(rawPx({ x: 0.05, y: 0.5 }, BOX, 1, FOUR_DESK).x > 5000);
  const xs = [0.9, 0.65, 0.4, 0.15].map((x) => screenOf(rawPx({ x, y: 0.5 }, BOX, 1, FOUR_DESK), FOUR_MONITORS));
  assert.deepEqual(xs, [0, 1, 2, 3]);
  // The default finger box (before calibrating) also spans every monitor.
  const l = rawPx({ x: DEFAULT_BOX.finger.x0, y: 0.5 }, DEFAULT_BOX.finger, 1, FOUR_DESK);
  const r = rawPx({ x: DEFAULT_BOX.finger.x1, y: 0.5 }, DEFAULT_BOX.finger, 1, FOUR_DESK);
  assert.equal(Math.round(l.x), -1920);
  assert.equal(Math.round(r.x), 5759);
});

test("hands on screen: the anchor is the pinch's middle and the skeleton keeps a hand's size and shape", () => {
  const h = palm(0.4, 0.5);
  const a = anchorOf(h);
  assert.equal(a.x, (h[4].x + h[8].x) / 2);
  const at = { x: 1000, y: 500 };
  const sk = skeleton(h, at, BOX, 95, 16 / 9);
  assert.equal(sk.length, 21);
  // The palm is 95 px long whatever the hand's size in the picture.
  assert.ok(Math.abs(Math.hypot(sk[9].x - sk[0].x, sk[9].y - sk[0].y) - 95) < 1e-6);
  const big = skeleton(synthHand({ curl: [0, 0, 0, 0], thumb: "out", scale: 0.3 }).image, at, BOX, 95, 16 / 9);
  assert.ok(Math.abs(Math.hypot(big[9].x - big[0].x, big[9].y - big[0].y) - 95) < 1e-6);
  // The anchor sits at `at`; mirrored: a joint on the picture's right is drawn on the screen's left.
  const mid = { x: (sk[4].x + sk[8].x) / 2, y: (sk[4].y + sk[8].y) / 2 };
  assert.ok(Math.abs(mid.x - at.x) < 1e-6 && Math.abs(mid.y - at.y) < 1e-6);
  const i = h[17].x > h[5].x ? 17 : 5;
  const j = i === 17 ? 5 : 17;
  assert.ok(sk[i].x < sk[j].x, "mirrored");
  assert.ok(sk[12].y < sk[0].y, "fingers up stay up");
  assert.ok(palmLen(h, 16 / 9) > 0);
});

test("hands on screen: the mapper smooths, holds still in the dead zone and forgets lost hands", () => {
  const m = new HandMapper({ speed: 1, smoothing: 0.5, accel: 1, deadZone: 0.003 });
  const p0 = m.update(1, { x: 0.5, y: 0.5 }, BOX, FOUR_DESK, 0);
  assert.ok(p0);
  // Tiny jitter: the place doesn't move.
  let p = p0;
  for (let t = 33; t < 1000; t += 33) p = m.update(1, { x: 0.5 + (t % 66 ? 0.0004 : -0.0004), y: 0.5 }, BOX, FOUR_DESK, t);
  assert.ok(Math.abs(p.x - p0.x) < 8, `still within a few px (${p.x - p0.x})`);
  // A real move follows.
  for (let t = 1000; t < 1600; t += 33) p = m.update(1, { x: 0.3, y: 0.5 }, BOX, FOUR_DESK, t);
  assert.ok(p.x - p0.x > 1000);
  m.forget(5000);
  const fresh = m.update(1, { x: 0.9, y: 0.5 }, BOX, FOUR_DESK, 5000);
  assert.ok(fresh.x < 0, "a returning hand starts where it is (no glide)");
});

test("hands on screen: synthetic pinch, open and fist hands read as expected", () => {
  assert.ok(handInput(pinchHand()).pinch < DEFAULT_ENGINE.closeAt, `pinch ${handInput(pinchHand()).pinch}`);
  assert.ok(handInput(palm()).pinch > DEFAULT_ENGINE.openAt, `open ${handInput(palm()).pinch}`);
  assert.equal(handPose(fist()), "fist");
  assert.equal(handPose(palm()), "palm");
});

// ---------- the engine ----------

const WIN = { id: 7, x: 0, y: 100, w: 800, h: 600, title: "notes.txt - Notepad", unsaved: false, browser: false, max: false };
const H = (id, x, y, pinch, extra = {}) => ({ id, at: { x, y }, raw: { x, y }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN, ...extra });
function run(e, frames) {
  const ops = [];
  let views = [];
  for (const [t, hands] of frames) {
    const o = e.step(hands, t);
    ops.push(...o.ops.map((x) => ({ ...x, t })));
    views = o.views;
  }
  return { ops, views };
}

test("hands on screen: a quick pinch clicks where it pinched; a slow or moved pinch doesn't", () => {
  const e = new HandScreenEngine(FOUR_DESK);
  const { ops } = run(e, [[0, [H(1, 400, 300, 0.6)]], [33, [H(1, 400, 300, 0.1)]], [100, [H(1, 402, 301, 0.1)]], [150, [H(1, 402, 301, 0.6)]], [260, [H(1, 402, 301, 0.6)]]]);
  assert.deepEqual(ops.filter((o) => o.op === "click").map((o) => o.at), [{ x: 400, y: 300 }]);
  // Over nothing (no window): no click.
  const e2 = new HandScreenEngine(FOUR_DESK);
  const n = run(e2, [[0, [H(1, 400, 300, 0.1, { hover: null })]], [100, [H(1, 400, 300, 0.6, { hover: null })]], [300, [H(1, 400, 300, 0.6, { hover: null })]]]);
  assert.equal(n.ops.length, 0);
});

test("hands on screen: pinch + drag moves the window; hysteresis and the grace keep it from dropping", () => {
  const e = new HandScreenEngine(FOUR_DESK);
  const f = [[0, [H(1, 400, 300, 0.1)]]];
  // Moves right 3000 px over the next second (onto the third monitor), the pinch wobbling between the thresholds.
  for (let t = 33, k = 0; t <= 1000; t += 33, k++) f.push([t, [H(1, 400 + t * 3, 300, k % 3 === 0 ? 0.33 : 0.15)]]);
  // One noisy open frame (under the grace) doesn't drop it.
  f.push([1033, [H(1, 3500, 300, 0.6)]]);
  f.push([1066, [H(1, 3600, 300, 0.2)]]);
  const { ops, views } = run(e, f);
  const grab = ops.filter((o) => o.op === "grab");
  assert.equal(grab.length, 1);
  assert.equal(grab[0].id, 7);
  const places = ops.filter((o) => o.op === "place");
  assert.ok(places.length > 20);
  const last = places[places.length - 1].rect;
  assert.equal(last.x, 0 + 3600 - 400, "the window moved as far as the hand");
  assert.equal(last.w, 800, "moving never resizes");
  assert.ok(places.every((p) => !p.size));
  assert.equal(views[0].state, "grab");
  assert.ok(!ops.some((o) => o.op === "click"), "a drag is not a click");
  // Let go for real: dropped (no more moves after).
  const d = run(e, [[1100, [H(1, 3600, 300, 0.6)]], [1200, [H(1, 3700, 300, 0.6)]], [1300, [H(1, 3800, 300, 0.6)]]]);
  assert.equal(d.ops.filter((o) => o.op === "place").length, 0);
  assert.equal(d.views[0].state, "idle");
});

test("hands on screen: a just-grabbed window glows, a hand lost briefly keeps its grab", () => {
  const e = new HandScreenEngine(FOUR_DESK);
  const a = run(e, [[0, [H(1, 400, 300, 0.1)]], [300, [H(1, 450, 300, 0.1)]]]);
  assert.equal(a.views[0].state, "grab");
  assert.equal(a.views[0].flash, true);
  run(e, [[500, []]]);
  const b = run(e, [[650, [H(1, 500, 300, 0.1)]]]);
  assert.equal(b.views[0].state, "grab", "a 200 ms gap keeps it");
  assert.equal(b.views[0].flash, false);
  // Held for up to holdMs (0.9 s) since the last sight (hands 2, step 1.5); after that it is let go.
  run(e, [[1600, []]]);
  const c = run(e, [[1700, [H(1, 500, 300, 0.1)]]]);
  assert.notEqual(c.views[0].state, "grab", "a long gap lets go");
});

test("hands on screen: a pinch on a browser's tab strip drags with the real mouse", () => {
  const br = { ...WIN, id: 9, browser: true, y: 0 };
  assert.equal(onTabStrip(br, { x: 300, y: 20 }, 44), true);
  assert.equal(onTabStrip(br, { x: 300, y: 200 }, 44), false);
  assert.equal(onTabStrip({ ...br, browser: false }, { x: 300, y: 20 }, 44), false);
  const e = new HandScreenEngine(FOUR_DESK);
  const { ops } = run(e, [[0, [H(1, 300, 20, 0.1, { hover: br })]], [300, [H(1, 500, 60, 0.1, { hover: br })]], [400, [H(1, 900, 200, 0.1, { hover: br })]], [500, [H(1, 900, 200, 0.6, { hover: br })]], [600, [H(1, 900, 200, 0.6, { hover: br })]]]);
  assert.deepEqual(ops.map((o) => o.op), ["down", "drag", "drag", "up"]);
  assert.deepEqual(ops[0].at, { x: 300, y: 20 });
});

test("hands on screen: two hands resize the window they both pinch, clamped", () => {
  const e = new HandScreenEngine(FOUR_DESK);
  const f = [
    [0, [H(1, 200, 400, 0.1), H(2, 600, 400, 0.6)]],
    [300, [H(1, 200, 400, 0.1), H(2, 600, 400, 0.1)]],
    [600, [H(1, 200, 400, 0.1), H(2, 600, 400, 0.1)]],
  ];
  // Pull apart sideways, from 400 px to 800 px apart.
  for (let t = 640; t <= 1000; t += 40) f.push([t, [H(1, 200 - (t - 600) / 2, 400, 0.1), H(2, 600 + (t - 600) / 2, 400, 0.1)]]);
  const { ops, views } = run(e, f);
  assert.equal(ops.filter((o) => o.op === "grab").length, 1, "the second hand doesn't grab again");
  assert.ok(views.every((v) => v.state === "resize"));
  const last = ops.filter((o) => o.op === "place" && o.size).pop().rect;
  assert.equal(last.w, 1200, "the edges follow the hands: 400 px wider");
  assert.equal(last.h, 600, "height unchanged by a sideways pull");
  // The math: never under the minimum, never off the desk.
  const tiny = resized({ x: 100, y: 100, w: 800, h: 600 }, { x: 0, y: 0 }, { x: 800, y: 800 }, { x: 390, y: 390 }, { x: 410, y: 410 }, FOUR_DESK, 320, 200);
  assert.deepEqual([tiny.w, tiny.h], [320, 200]);
  const huge = resized({ x: 100, y: 100, w: 800, h: 600 }, { x: 0, y: 0 }, { x: 100, y: 100 }, { x: -5000, y: -5000 }, { x: 5000, y: 5000 }, FOUR_DESK, 320, 200);
  assert.ok(huge.w <= 7680 && huge.h <= 1080);
  assert.ok(huge.x >= -1920 && huge.y >= 0 && huge.x + huge.w <= 5760 && huge.y + huge.h <= 1080, "on the desk");
  const edge = onDesk({ x: 5500, y: 900, w: 800, h: 600 }, FOUR_DESK);
  assert.deepEqual(edge, { x: 4960, y: 480, w: 800, h: 600 });
  assert.deepEqual(moved({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5 }, { x: 25, y: -5 }), { x: 20, y: -10, w: 10, h: 10 });
  // One hand lets go: back to moving with the other.
  const g = run(e, [[1100, [H(1, 0, 400, 0.6), H(2, 800, 400, 0.1)]], [1200, [H(1, 0, 400, 0.6), H(2, 800, 400, 0.1)]], [1300, [H(1, 0, 400, 0.6), H(2, 900, 450, 0.1)]]]);
  assert.equal(g.views.find((v) => v.id === 2).state, "grab");
  const mv = g.ops.filter((o) => o.op === "place").pop();
  assert.equal(mv.size, false);
  assert.equal(mv.rect.w, 1200, "keeps the new size");
});

test("hands on screen: a fast downward flick minimizes; a slow move down doesn't", () => {
  assert.equal(isFlick([{ t: 0, y: 100 }, { t: 50, y: 200 }, { t: 100, y: 400 }], 100, DEFAULT_ENGINE), true);
  assert.equal(isFlick([{ t: 0, y: 100 }, { t: 100, y: 200 }], 100, DEFAULT_ENGINE), false, "too short");
  assert.equal(isFlick([{ t: 0, y: 100 }, { t: 150, y: 260 }], 150, DEFAULT_ENGINE), false, "too slow");
  assert.equal(isFlick([{ t: 0, y: 400 }, { t: 100, y: 100 }], 100, DEFAULT_ENGINE), false, "upward");
  const e = new HandScreenEngine(FOUR_DESK);
  const f = [[0, [H(1, 400, 300, 0.1)]], [300, [H(1, 420, 300, 0.1)]], [333, [H(1, 430, 310, 0.1)]]];
  for (let t = 366, y = 310; t <= 500; t += 33) f.push([t, [H(1, 430, (y += 120), 0.1)]]);
  const { ops } = run(e, f);
  const min = ops.find((o) => o.op === "minimize");
  assert.ok(min, "minimized");
  assert.deepEqual(min.back, { x: 0, y: 100, w: 800, h: 600 }, "it comes back where it was before the grab");
  const slow = new HandScreenEngine(FOUR_DESK);
  const s = [[0, [H(1, 400, 300, 0.1)]]];
  for (let t = 33; t <= 1500; t += 33) s.push([t, [H(1, 400, 300 + t * 0.4, 0.1)]]);
  assert.ok(!run(slow, s).ops.some((o) => o.op === "minimize"));
  const off = new HandScreenEngine(FOUR_DESK, { ...DEFAULT_ENGINE, flick: false });
  assert.ok(!run(off, f).ops.some((o) => o.op === "minimize"), "the flick setting off");
});

test("hands on screen: fist-crush needs a still, closed fist held 0.4 s over a window, once", () => {
  const F = (t, extra = {}) => [t, [H(1, 400, 300, 0.2, { pose: "fist", ...extra })]];
  const e = new HandScreenEngine(FOUR_DESK);
  const a = run(e, [F(0), F(200), F(380)]);
  assert.equal(a.ops.length, 0, "not yet");
  assert.ok(a.views[0].prog > 0.9 && a.views[0].prog < 1);
  assert.equal(a.views[0].state, "fist");
  const b = run(e, [F(420), F(600), F(900)]);
  assert.deepEqual(b.ops.map((o) => o.op), ["crush"]);
  assert.equal(b.ops[0].win.id, 7);
  // A fist closing passes through a pinch: no click.
  const e2 = new HandScreenEngine(FOUR_DESK);
  const c = run(e2, [[0, [H(1, 400, 300, 0.1)]], [60, [H(1, 400, 300, 0.1, { pose: "fist" })]], [120, [H(1, 400, 300, 0.5, { pose: "fist" })]], [600, [H(1, 400, 300, 0.5, { pose: "fist" })]]]);
  assert.ok(!c.ops.some((o) => o.op === "click"));
  assert.deepEqual(c.ops.map((o) => o.op), ["crush"]);
  // A moving fist restarts the hold; a fist over nothing or with crush off does nothing.
  const e3 = new HandScreenEngine(FOUR_DESK);
  const mv = run(e3, [F(0), F(200, { palm: { x: 0.6, y: 0.5 } }), F(500, { palm: { x: 0.6, y: 0.5 } })]);
  assert.equal(mv.ops.length, 0, "restarted at 200");
  assert.equal(run(new HandScreenEngine(FOUR_DESK), [F(0, { hover: null }), F(600, { hover: null })]).ops.length, 0);
  assert.equal(run(new HandScreenEngine(FOUR_DESK, { ...DEFAULT_ENGINE, crush: false }), [F(0), F(600)]).ops.length, 0);
  // During a grab, a curled hand never crushes.
  const e4 = new HandScreenEngine(FOUR_DESK);
  const g = run(e4, [[0, [H(1, 400, 300, 0.1)]], [300, [H(1, 450, 300, 0.1)]], [400, [H(1, 450, 300, 0.1, { pose: "fist" })]], [900, [H(1, 450, 300, 0.1, { pose: "fist" })]]]);
  assert.ok(!g.ops.some((o) => o.op === "crush"));
});

test("hands on screen: the unsaved-work question takes thumbs up, a second fist or an open hand", () => {
  assert.match(askText("*todo.txt - Notepad"), /Unsaved work in “\*todo\.txt - Notepad”/);
  assert.ok(askText("x".repeat(80)).includes("…"));
  const steps = (a, seq) => {
    for (const [t, p] of seq) {
      const r = a.update(p, t);
      if (r) return r;
    }
    return null;
  };
  assert.equal(steps(new UnsavedAsk(0), [[0, "fist"], [100, "thumbsUp"], [400, "thumbsUp"], [650, "thumbsUp"]]), "save");
  // The crushing fist still held doesn't answer; it has to open first.
  assert.equal(steps(new UnsavedAsk(0), [[0, "fist"], [300, "fist"], [900, "fist"]]), null);
  assert.equal(steps(new UnsavedAsk(0), [[0, "fist"], [100, "other"], [200, "fist"], [650, "fist"]]), "close");
  assert.equal(steps(new UnsavedAsk(0), [[0, "palm"], [300, "palm"], [600, "palm"]]), "cancel");
  assert.equal(steps(new UnsavedAsk(0), [[0, null], [8000, null]]), "cancel", "waiting cancels");
});

// ---------- on and off ----------

test("hands on screen: both open hands held about a second turn it on, once per hold", () => {
  const b = new BothPalms();
  const two = () => [palm(0.3, 0.5), palm(0.7, 0.5)];
  let fired = 0;
  for (let t = 0; t <= 1500; t += 50) if (b.update(two(), handPose, t)) fired++;
  assert.equal(fired, 1);
  assert.ok(!b.update(two(), handPose, 1600));
  // One hand, or two hands not both open, never.
  const c = new BothPalms();
  for (let t = 0; t <= 2000; t += 50) assert.ok(!c.update([palm()], handPose, t));
  for (let t = 3000; t <= 5000; t += 50) assert.ok(!c.update([palm(0.3), fist(0.7)], handPose, t));
  // A short dropout keeps the hold.
  const d = new BothPalms();
  let at = -1;
  for (let t = 0; t <= 1500; t += 50) if (d.update(t === 500 ? [] : two(), handPose, t) && at < 0) at = t;
  assert.equal(at, 1000, "one missed frame doesn't restart it");
  // Moving the hands restarts it.
  const m = new BothPalms();
  let at2 = -1;
  for (let t = 0; t <= 2500; t += 50) if (m.update(t < 650 ? two() : [palm(0.3, 0.7), palm(0.7, 0.7)], handPose, t) && at2 < 0) at2 = t;
  assert.equal(at2, 1650, "restarted by the move");
  // The loop's watcher follows the setting and gestures being on.
  applyWatch({ "camera.handScreen.gesture": "0" });
  assert.equal(watchStep(two(), handPose, true, 0), false);
  applyWatch({});
  let w = false;
  for (let t = 10000; t <= 11200; t += 50) w = watchStep(two(), handPose, true, t) || w;
  assert.equal(w, true);
  let g = false;
  for (let t = 20000; t <= 21200; t += 50) g = watchStep(two(), handPose, false, t) || g;
  assert.equal(g, false, "not while gestures are off");
});

test("hands on screen: no hands for a few seconds turns it off", () => {
  const a = new AutoOff();
  a.reset(0);
  assert.equal(a.update(true, 1000, 4000), false);
  assert.equal(a.update(false, 3000, 4000), false);
  assert.equal(a.left(3000, 4000), 2);
  assert.equal(a.update(false, 5000, 4000), true);
  assert.equal(a.update(true, 5100, 4000), false, "a hand back resets it");
});

test("hands on screen: other gestures and the finger mouse pause, then come back as they were", async () => {
  let mouse = true;
  const calls = [];
  const deps = { setGate, mouseOn: () => mouse, stopMouse: () => (calls.push("stop"), (mouse = false)), startMouse: () => (calls.push("start"), (mouse = true)) };
  const p = await pauseOthers(deps);
  assert.deepEqual(p, { mouse: true });
  assert.equal(gated("swipeLeft", "nextTrack"), true, "swipes pause");
  assert.equal(gated("sign:pinch", "argusLook"), true, "the pinch that moves Argus pauses");
  assert.equal(gated("pointLeft", "argusLeft"), true, "the points that move Argus pause");
  assert.equal(mouse, false);
  await restoreOthers(deps, p);
  assert.equal(gated("swipeLeft", "nextTrack"), false);
  assert.equal(mouse, true, "the finger mouse is back");
  assert.deepEqual(calls, ["stop", "start"]);
  // Mouse off before: it stays off after.
  const q = await pauseOthers(deps.mouseOn() ? { ...deps, mouseOn: () => false } : deps);
  await restoreOthers({ ...deps, mouseOn: () => false, startMouse: () => calls.push("again") }, q);
  assert.ok(!calls.includes("again"));
  setGate(GATE, null);
});

test("hands on screen: settings decode with sensible defaults", () => {
  assert.deepEqual(decodeHandScreen({}), DEFAULT_HANDSCREEN);
  const c = decodeHandScreen({ "camera.handScreen.gesture": "0", "camera.handScreen.autoOffSecs": "99", "camera.handScreen.size": "large", "camera.handScreen.flick": "false", "camera.handScreen.tap": "1" });
  assert.equal(c.gesture, false);
  assert.equal(c.autoOffSecs, 30, "clamped");
  assert.equal(c.size, "large");
  assert.equal(c.flick, false);
  assert.equal(c.tap, true);
  assert.equal(decodeHandScreen({ "camera.handScreen.size": "huge" }).size, "medium");
});

test("hands on screen: voice phrases, and 'hands off' only while it's on", () => {
  installCameraVoice();
  for (const s of ["hands on", "show my hands", "turn on hands on screen", "show my hands on the screen"]) assert.deepEqual(matchCommand(s)?.args, { op: "hands", arg: "on" }, s);
  for (const s of ["hide my hands", "turn off hands on screen", "stop hand control"]) assert.deepEqual(matchCommand(s)?.args, { op: "hands", arg: "off" }, s);
  hsFlag.on = true;
  assert.deepEqual(matchCommand("hands off")?.args, { op: "hands", arg: "off" });
  hsFlag.on = false;
  const r = matchCommand("hands off");
  assert.ok(!r || r.args?.op !== "hands", "while it's off, Argus's own 'hands off' answers");
});
