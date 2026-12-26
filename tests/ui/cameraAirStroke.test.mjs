// Camera Part 6: air-drawn gestures everywhere. The everyday air pen (track/airStroke.ts): when a drawing starts and
// ends, that random hand motion doesn't fire, each shape's default and changed action with the context rules (asking,
// tour), the sensitivity as a confidence gate, Try-it runs nothing, and mouse mode pauses them.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { AirStroke, AIR_IDS, builtLike, DEFAULT_AIR, judge } from "../../src/lib/camera/track/airStroke.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";
import { decodeGestures, drawGate, DRAW_GATE, encodeGestures, hide, setAction, setOn, setSens } from "../../src/lib/camera/gestureCfg.ts";
import { catalog, defaultText, doesText, DRAW_IDS, SIGN_IDS } from "../../src/lib/camera/gestureList.ts";
import { airWatch, drawAction, onTry, route, setGate, setTryIt } from "../../src/lib/camera/gestureRun.ts";
import { Pen, recognize } from "../../src/lib/camera/games/airDraw.ts";

const DEF = () => decodeGestures({}, SIGN_IDS);
const CTX = { asking: false, tour: false, minScore: 0.55 };

// ---------- drawings (as you see them, 0..1 of the picture) ----------

/** Points along a polyline through `ctrl` (a 0..1 box), placed at (ox, oy) with size k, a little wobbly. */
function poly(ctrl, n, { k = 0.25, ox = 0.35, oy = 0.35, wob = 0.006, rnd = seeded(5) } = {}) {
  const segs = ctrl.length - 1;
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * segs;
    const s = Math.min(segs - 1, Math.floor(t));
    const u = t - s;
    const x = ctrl[s][0] + (ctrl[s + 1][0] - ctrl[s][0]) * u;
    const y = ctrl[s][1] + (ctrl[s + 1][1] - ctrl[s][1]) * u;
    return { x: ox + k * x + (rnd() - 0.5) * wob, y: oy + k * y + (rnd() - 0.5) * wob };
  });
}
const ring = (n, a0 = -Math.PI / 2) => Array.from({ length: n }, (_, i) => [0.5 + 0.5 * Math.cos(a0 + (i * 2 * Math.PI) / (n - 1)), 0.5 + 0.5 * Math.sin(a0 + (i * 2 * Math.PI) / (n - 1))]);
const SHAPES = {
  check: [poly([[0, 0.55], [0.35, 0.95], [1, 0]], 16)],
  x: [poly([[0, 0], [1, 1]], 10), poly([[1, 0], [0, 1]], 10)],
  circle: [poly(ring(24), 24)],
  arrow: [poly([[0, 0.5], [1, 0.5], [0.72, 0.25], [1, 0.5], [0.72, 0.75]], 22)],
};

/** Draws strokes through the state machine like a person: hold the pen still, draw, lift between strokes, lift and
 *  wait at the end. Returns every output and the time. */
function drawWith(a, strokes, { t = 0, armMs = 300, dt = 50, still = true } = {}) {
  const outs = [];
  const step = (down, tip) => {
    outs.push(a.step(down, tip, t));
    t += dt;
  };
  for (let i = 0; i * dt < armMs; i++) step(true, still ? strokes[0][0] : { x: strokes[0][0].x + i * 0.02, y: strokes[0][0].y });
  strokes.forEach((s, si) => {
    for (const p of s) step(true, p);
    if (si < strokes.length - 1) {
      for (let i = 0; i < 4; i++) step(false, s[s.length - 1]);
      for (let i = 0; i * dt < 60; i++) step(true, strokes[si + 1][0]);
    }
  });
  const last = strokes[strokes.length - 1];
  for (let i = 0; i * dt < DEFAULT_AIR.doneMs + 200; i++) step(false, last[last.length - 1]);
  return { outs, t, shape: outs.find((o) => o.shape)?.shape ?? null, rejected: outs.find((o) => o.rejected)?.rejected ?? "" };
}

test("each air shape is read, and is built like that shape", () => {
  for (const [name, strokes] of Object.entries(SHAPES)) {
    const r = judge(strokes, []);
    assert.equal(r.shape?.name, name, `${name}: ${r.rejected}`);
    assert.ok(r.shape.score >= 0.55, `${name} scores ${r.shape.score}`);
  }
  // A check drawn starting on the right reads too.
  assert.equal(judge([poly([[1, 0.55], [0.65, 0.95], [0, 0]], 16)], []).shape?.name, "check");
  // Built like it: an open hook is not a circle, one long stroke is not an X, a V with equal arms is not a check.
  assert.equal(builtLike("circle", [poly(ring(24).slice(0, 14), 14)], 0.25, 0.25), false);
  assert.equal(builtLike("x", [poly([[0, 0], [1, 1], [1, 0], [0, 1]], 20)], 0.25, 0.25), false);
  assert.equal(builtLike("check", [poly([[0, 0], [0.5, 1], [1, 0]], 16)], 0.25, 0.25), false);
  assert.deepEqual(AIR_IDS, DRAW_IDS, "the four ids the gesture manager lists");
});

test("a drawing starts only after the pen is held still, and ends when the pen stays up", () => {
  const a = new AirStroke();
  // Pen down: armed, not drawing yet.
  assert.equal(a.step(true, { x: 0.4, y: 0.4 }, 0).state, "armed");
  assert.equal(a.step(true, { x: 0.401, y: 0.4 }, 100).state, "armed");
  assert.equal(a.busy(100), false, "nothing waits while the pen is just held");
  assert.equal(a.step(true, { x: 0.401, y: 0.401 }, 260).state, "drawing", "held still for armMs: the drawing starts");
  assert.equal(a.busy(260), false, "not busy until the pen moves");
  a.step(true, { x: 0.43, y: 0.42 }, 300);
  a.step(true, { x: 0.46, y: 0.45 }, 350);
  assert.equal(a.busy(350), true, "the pen moved: other gestures wait");

  // Moving at once (a swipe with the pen sign) never starts a drawing, until the pen lifts and comes down again.
  const b = new AirStroke();
  b.step(true, { x: 0.3, y: 0.4 }, 0);
  assert.equal(b.step(true, { x: 0.36, y: 0.4 }, 50).state, "void");
  for (let t = 100; t < 2000; t += 50) assert.notEqual(b.step(true, { x: 0.3 + t / 10000, y: 0.4 }, t).state, "drawing");
  assert.equal(b.step(false, null, 2000).state, "idle", "lifting the pen resets it");
  assert.equal(b.step(true, { x: 0.5, y: 0.5 }, 2050).state, "armed");

  // A whole check: shape on pen-up after doneMs, never before; a short grace after.
  const c = new AirStroke();
  const r = drawWith(c, SHAPES.check);
  assert.equal(r.shape?.name, "check");
  const at = r.outs.findIndex((o) => o.shape);
  const liftAt = 6 + SHAPES.check[0].length;
  assert.ok((at - liftAt) * 50 >= DEFAULT_AIR.doneMs - 50, "it waits for the pen to stay up");
  assert.equal(c.state, "idle");
  assert.equal(c.busy(r.t), true, "gestures keep waiting a moment after");
  assert.equal(c.busy(r.t + DEFAULT_AIR.graceMs + 10), false);

  // An X in two strokes: the second stroke needs no new pause.
  assert.equal(drawWith(new AirStroke(), SHAPES.x).shape?.name, "x");
  // The hand leaving the picture is the pen lifting.
  const d = new AirStroke();
  let t = 0;
  for (; t < 300; t += 50) d.step(true, SHAPES.circle[0][0], t);
  for (const p of SHAPES.circle[0]) d.step(true, p, (t += 50));
  let gone = null;
  for (let i = 0; i < 30 && !gone; i++) gone = d.step(false, null, (t += 50)).shape;
  assert.equal(gone?.name, "circle");
});

test("strokes must be deliberate: too small, too straight, too long or too many strokes do nothing", () => {
  assert.equal(drawWith(new AirStroke(), [poly([[0, 0.55], [0.35, 0.95], [1, 0]], 10, { k: 0.04 })]).rejected, "small");
  assert.equal(drawWith(new AirStroke(), [poly([[0, 0.5], [1, 0.52]], 12)]).rejected, "straight", "a swipe is not a shape");
  // Wandering for more than maxMs with the pen down.
  const a = new AirStroke();
  let t = 0;
  for (; t < 300; t += 50) a.step(true, { x: 0.4, y: 0.4 }, t);
  let out = null;
  for (let i = 0; t < DEFAULT_AIR.maxMs + 1000 && !out; t += 50, i++) {
    const o = a.step(true, { x: 0.4 + 0.1 * Math.sin(i / 3), y: 0.4 + 0.1 * Math.cos(i / 4) }, t);
    if (o.rejected) out = o;
  }
  assert.equal(out?.rejected, "long");
  assert.equal(a.state, "void", "still pointing: it waits for the pen to lift");
  const many = [0, 1, 2, 3].map((i) => poly([[0, 0], [1, 1]], 6, { ox: 0.2 + i * 0.1 }));
  assert.equal(drawWith(new AirStroke(), many).rejected, "strokes");
});

test("a hand gesture that wins cancels a drawing that hadn't moved; the pen must lift first", () => {
  const a = new AirStroke();
  for (let t = 0; t <= 400; t += 50) a.step(true, { x: 0.4, y: 0.4 }, t);
  assert.equal(a.state, "drawing");
  a.cancel(450);
  assert.equal(a.state, "void");
  assert.equal(a.step(true, { x: 0.5, y: 0.5 }, 500).state, "void");
  assert.equal(a.step(false, null, 550).state, "idle");
});

/** The hands as the tracker gives them: a pointing hand (the pen down) or an open one at a place. */
function hand(sign, cx, cy, rnd) {
  const curl = sign === "point" ? [0.08, 0.92, 0.92, 0.92] : sign === "fist" ? [0.92, 0.92, 0.92, 0.92] : [0.08, 0.08, 0.08, 0.08];
  const h = synthHand({ curl, thumb: sign === "palm" ? "out" : "tucked", scale: 0.14, cx, cy, aspect: 16 / 9, noise: 0.004, rnd });
  return Object.assign(h.image, { world: h.world });
}

test("the real pen: a pointing hand held still, then drawing a circle, reads as a circle (the curl that lifts the pen is not drawn)", () => {
  const rnd = seeded(3);
  const a = new AirStroke("point");
  let t = 0;
  let shape = null;
  // The index tip is what draws; the picture is mirrored, so move the hand the mirror way round.
  const at = (x, y, sign = "point") => {
    const o = a.frame(hand(sign, x, y, rnd), t);
    t += 50;
    if (o.shape) shape = o.shape;
    return o;
  };
  for (let i = 0; i < 8; i++) at(0.5, 0.55);
  assert.equal(a.state, "drawing");
  for (let i = 0; i <= 24; i++) {
    const ang = (i * 2 * Math.PI) / 24;
    at(0.5 + 0.12 * Math.sin(ang), 0.55 - 0.12 * Math.cos(ang) + 0.12);
  }
  for (let i = 0; i < 30 && !shape; i++) at(0.5, 0.55, "fist");
  assert.equal(shape?.name, "circle");
  // No hand at all: nothing happens.
  const b = new AirStroke();
  for (let i = 0; i < 40; i++) assert.equal(b.frame(null, i * 50).state, "idle");
});

test("random hand motion doesn't fire", () => {
  // 1. Moving an open hand or a fist around: the pen never goes down.
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = seeded(seed);
    const a = new AirStroke("point");
    let x = 0.5;
    let y = 0.5;
    for (let i = 0; i < 80; i++) {
      x = Math.min(0.85, Math.max(0.15, x + (rnd() - 0.5) * 0.06));
      y = Math.min(0.85, Math.max(0.15, y + (rnd() - 0.5) * 0.06));
      const o = a.frame(hand(rnd() < 0.5 ? "palm" : "fist", x, y, rnd), i * 50);
      assert.equal(o.shape, null);
      assert.ok(o.state === "idle", `seed ${seed}: ${o.state}`);
    }
  }
  // 2. The pen sign while the hand keeps moving (pointing at things while talking): never held still, never drawn.
  let fired = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = seeded(seed);
    const a = new AirStroke();
    let x = 0.5;
    let y = 0.5;
    let vx = 0.02;
    let vy = 0;
    for (let i = 0; i < 120; i++) {
      vx = vx * 0.8 + (rnd() - 0.5) * 0.03;
      vy = vy * 0.8 + (rnd() - 0.5) * 0.03;
      const mv = Math.hypot(vx, vy);
      if (mv < 0.012) (vx *= 0.012 / (mv || 1)), (vy *= 0.012 / (mv || 1));
      x += vx;
      y += vy;
      const o = a.step(rnd() < 0.9, { x, y }, i * 50);
      if (o.shape && drawAction(DEF(), `draw:${o.shape.name}`, o.shape.score, CTX)) fired++;
    }
  }
  assert.equal(fired, 0, "a moving pen never fires");
  // 3. Worst case: held still on purpose, then the hand wanders and the pen lifts. The shape rules and the
  // confidence gate keep it rare (the recognizer alone took about 1 in 30).
  fired = 0;
  const N = 2000;
  for (let seed = 1; seed <= N; seed++) {
    const rnd = seeded(seed);
    const a = new AirStroke();
    let t = 0;
    let x = 0.3 + rnd() * 0.4;
    let y = 0.3 + rnd() * 0.4;
    let vx = 0;
    let vy = 0;
    const sm = rnd();
    for (let i = 0; i < 6; i++, t += 50) a.step(true, { x, y }, t);
    const n = 5 + Math.floor(rnd() * 35);
    const outs = [];
    for (let i = 0; i < n; i++, t += 66) {
      vx = vx * sm + (rnd() - 0.5) * 0.04;
      vy = vy * sm + (rnd() - 0.5) * 0.04;
      x += vx;
      y += vy;
      outs.push(a.step(true, { x, y }, t));
    }
    for (let i = 0; i < 30; i++, t += 66) outs.push(a.step(false, { x, y }, t));
    const sh = outs.find((o) => o.shape)?.shape;
    if (sh && drawAction(DEF(), `draw:${sh.name}`, sh.score, CTX)) fired++;
  }
  assert.ok(fired / N <= 0.005, `wandering after a deliberate pause fired ${fired} of ${N}`);
});

test("defaults: check = yes when asking, X = no or cancel, circle = say that again, arrow = next (tour: next step)", () => {
  const cfg = DEF();
  const run = (id, ctx = {}) => drawAction(cfg, id, 0.8, { ...CTX, ...ctx });
  assert.equal(run("draw:check"), null, "a check does nothing unless Omnex asks");
  assert.equal(run("draw:check", { asking: true }), "say:yes");
  assert.equal(run("draw:x"), "say:cancel");
  assert.equal(run("draw:x", { asking: true }), "say:no");
  assert.equal(run("draw:circle"), "say:say that again");
  assert.equal(run("draw:circle", { asking: true }), "say:say that again");
  assert.equal(run("draw:arrow"), "say:next");
  assert.equal(run("draw:arrow", { tour: true }), "tourNext", "during a tour the arrow is the next step");
  assert.equal(run("draw:arrow", { tour: true, asking: true }), "tourNext");
  // What the list says.
  assert.equal(defaultText("draw:arrow"), "next (next step in a tour)");
  assert.equal(doesText(cfg, "draw:x"), "no when Omnex asks; otherwise cancel");
  for (const d of catalog().filter((x) => x.kind === "draw")) assert.equal(d.sensable, true, `${d.id} has a sensitivity`);
});

test("changed, off and deleted air shapes; context rules only while the action is the default", () => {
  let cfg = DEF();
  cfg = setAction(cfg, "draw:check", "say:open music");
  cfg = setAction(cfg, "draw:x", "pauseMedia");
  cfg = setAction(cfg, "draw:circle", "wake");
  cfg = setAction(cfg, "draw:arrow", "nextSong");
  const run = (id, ctx = {}) => drawAction(cfg, id, 0.8, { ...CTX, ...ctx });
  for (const ctx of [{}, { asking: true }, { tour: true }, { asking: true, tour: true }]) {
    assert.equal(run("draw:check", ctx), "say:open music");
    assert.equal(run("draw:x", ctx), "pauseMedia");
    assert.equal(run("draw:circle", ctx), "wake");
    assert.equal(run("draw:arrow", ctx), "nextSong");
  }
  // Survives a save and load.
  const back = decodeGestures({ "camera.gestures": encodeGestures(cfg) }, SIGN_IDS);
  assert.equal(drawAction(back, "draw:arrow", 0.8, { ...CTX, tour: true }), "nextSong");
  // "Nothing", off and deleted run nothing.
  assert.equal(drawAction(setAction(cfg, "draw:x", "none"), "draw:x", 0.9, CTX), null);
  assert.equal(drawAction(setOn(DEF(), "draw:circle", false), "draw:circle", 0.9, CTX), null);
  assert.equal(drawAction(hide(DEF(), "draw:arrow"), "draw:arrow", 0.9, { ...CTX, tour: true }), null);
  // The old "Many" mapping kept the question meaning for the check and X.
  const old = decodeGestures({ "camera.signCmds": "many", "camera.signMap": JSON.stringify({ "draw:check": "save it" }) }, SIGN_IDS);
  assert.equal(drawAction(old, "draw:check", 0.8, { ...CTX, asking: true }), "say:yes");
  assert.equal(drawAction(old, "draw:check", 0.8, CTX), "say:save it");
});

test("sensitivity is a confidence gate: Careful needs a clearer shape, Easy takes a rougher one", () => {
  const cfg = DEF();
  assert.equal(drawGate(cfg, "draw:x"), 0.55);
  assert.equal(drawGate(cfg, "draw:x", 0.6), 0.6, "Default follows Tune everything");
  assert.equal(drawAction(cfg, "draw:x", 0.6, CTX), "say:cancel");
  assert.equal(drawAction(cfg, "draw:x", 0.5, CTX), null);
  const careful = setSens(cfg, "draw:x", "careful");
  assert.equal(drawGate(careful, "draw:x"), DRAW_GATE.careful);
  assert.equal(drawAction(careful, "draw:x", 0.6, CTX), null);
  assert.equal(drawAction(careful, "draw:x", 0.7, CTX), "say:cancel");
  const easy = setSens(cfg, "draw:x", "easy");
  assert.equal(drawAction(easy, "draw:x", 0.5, CTX), "say:cancel");
  assert.ok(DEFAULT_AIR.floor <= DRAW_GATE.easy, "the pen reports everything Easy may take");
});

test("Try-it shows air shapes and runs nothing", () => {
  const seen = [];
  const un = onTry((s) => seen.push(s));
  setTryIt(true);
  let ran = 0;
  try {
    const a = new AirStroke();
    const sh = drawWith(a, SHAPES.circle).shape;
    const id = `draw:${sh.name}`;
    assert.equal(route(id, drawAction(DEF(), id, sh.score, CTX), () => ran++), false);
    assert.equal(route("draw:x", drawAction(DEF(), "draw:x", 0.9, CTX), () => ran++), false);
  } finally {
    setTryIt(false);
    un();
  }
  assert.equal(ran, 0, "nothing ran");
  assert.deepEqual(seen.map((s) => [s.id, s.action]), [["draw:circle", "say:say that again"], ["draw:x", "say:cancel"]]);
  // Try-it watches air drawings even when they are off.
  const off = DRAW_IDS.reduce((c, id) => setOn(c, id, false), DEF());
  assert.equal(airWatch(off, DRAW_IDS, { gestures: true, game: false, trying: false, mouse: false }), false);
  assert.equal(airWatch(off, DRAW_IDS, { gestures: true, game: false, trying: true, mouse: false }), true);
});

test("when the loop looks for air drawings: gestures on, outside games; mouse mode pauses them", () => {
  const cfg = DEF();
  const w = (o) => airWatch(cfg, DRAW_IDS, { gestures: true, game: false, trying: false, mouse: false, ...o });
  assert.equal(w({}), true);
  assert.equal(w({ gestures: false }), false, "Gestures off: the pen isn't checked");
  assert.equal(w({ game: true }), false, "games keep their own handling");
  assert.equal(w({ mouse: true }), false, "mouse mode pauses them");
  const toMouse = setAction(cfg, "draw:circle", "mouseMode");
  assert.equal(airWatch(toMouse, DRAW_IDS, { gestures: true, game: false, trying: false, mouse: true }), true, "except one that turns mouse mode off");
  // And the mouse gate lets only that through.
  setGate("mouse", (_id, action) => action === "mouseMode");
  let ran = [];
  try {
    assert.equal(route("draw:x", drawAction(cfg, "draw:x", 0.9, CTX), (a) => ran.push(a)), false);
    assert.equal(route("draw:circle", drawAction(toMouse, "draw:circle", 0.9, CTX), (a) => ran.push(a)), true);
  } finally {
    setGate("mouse", null);
  }
  assert.deepEqual(ran, ["mouseMode"]);
  ran = [];
  assert.equal(route("draw:x", drawAction(cfg, "draw:x", 0.9, CTX), (a) => ran.push(a)), true, "mouse mode off: it runs again");
  assert.deepEqual(ran, ["say:cancel"]);
});

test("the game keeps its own air pen: Pen and the commands recognizer are unchanged", () => {
  const p = new Pen(300);
  let done = false;
  SHAPES.check[0].forEach((pt, i) => p.update(pt, true, i * 30));
  for (let t = 600; t < 1200 && !done; t += 30) done = p.update(null, false, t);
  assert.equal(done, true);
  assert.equal(recognize(p.take(), "commands")[0]?.name, "check");
});
