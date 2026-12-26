// Camera: the hands-free mouse's pure logic (no camera, no real cursor): settings, the pointer mapping and smoothing
// (calibration box, speed, One-Euro, dead zone, acceleration), the pinch / blink click state machines, the on / off
// safety rules (explicit sources only, auto-off, the 2 s hold, gestures paused), the corner calibration, the gesture
// gates and the voice phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxFor, boxOf, decodeMouse, DEFAULT_BOX, DEFAULT_MOUSE } from "../../src/lib/camera/mouse/mouseCfg.ts";
import { accelGain, applySpeed, euroFor, mapBox, Pointer } from "../../src/lib/camera/mouse/pointer.ts";
import { FingerClicks, handInput, HeadClicks, TRIGGER_MS } from "../../src/lib/camera/mouse/clicks.ts";
import { cantStart, gestureAllowed, HoldToggle, MouseSafety, undoPause } from "../../src/lib/camera/mouse/safety.ts";
import { boxFrom, boxProblem, CornerCapture } from "../../src/lib/camera/mouse/calib.ts";
import { gated, lastRan, route, setGate, setTryIt } from "../../src/lib/camera/gestureRun.ts";
import { ACTIONS, validAction } from "../../src/lib/camera/gestureCfg.ts";
import { synthHand, seeded } from "../../src/lib/camera/track/synthHand.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const sd = (a) => {
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

test("settings: defaults, ranges, device-only calibration boxes", () => {
  assert.deepEqual(decodeMouse({}), DEFAULT_MOUSE);
  assert.equal(DEFAULT_MOUSE.click, "longBlink", "ordinary blinks and talking don't click by default");
  assert.equal(DEFAULT_MOUSE.activate, "palm");
  const c = decodeMouse({ "camera.mouse.mode": "head", "camera.mouse.speed": "9", "camera.mouse.click": "wink", "camera.mouse.autoOffSecs": "1", "device.camera.mouse.calHead": JSON.stringify({ x0: 0.6, y0: 0.4, x1: 0.4, y1: 0.6 }) });
  assert.equal(c.mode, "head");
  assert.equal(c.speed, 3, "clamped");
  assert.equal(c.click, "longBlink", "unknown trigger = default");
  assert.equal(c.autoOffSecs, 3, "at least 3 s");
  assert.deepEqual(c.calHead, { x0: 0.6, y0: 0.4, x1: 0.4, y1: 0.6 });
  assert.equal(decodeMouse({ "camera.mouse.calHead": JSON.stringify({ x0: 0.6, y0: 0.4, x1: 0.4, y1: 0.6 }) }).calHead, null, "calibration only from the device key (never synced)");
  assert.equal(boxOf('{"x0":0.5,"y0":0.5,"x1":0.51,"y1":0.9}'), null, "too narrow to steer with");
  assert.equal(boxOf("nope"), null);
  assert.deepEqual(boxFor(c, "finger"), DEFAULT_BOX.finger);
});

test("pointer mapping: the box maps the picture to the screens, mirrored, with speed around the middle", () => {
  const box = { x0: 0.8, y0: 0.2, x1: 0.2, y1: 0.8 };
  // Your hand on the picture's right = the screen's left (the picture mirrors you).
  const tl = mapBox({ x: 0.8, y: 0.2 }, box);
  assert.ok(near(tl.x, 0) && near(tl.y, 0));
  const br = mapBox({ x: 0.2, y: 0.8 }, box);
  assert.ok(near(br.x, 1) && near(br.y, 1));
  const mid = mapBox({ x: 0.5, y: 0.5 }, box);
  assert.ok(near(mid.x, 0.5) && near(mid.y, 0.5));
  assert.deepEqual(applySpeed({ x: 0.75, y: 0.5 }, 2), { x: 1, y: 0.5 }, "speed 2 reaches the edge from halfway");
  assert.deepEqual(applySpeed({ x: -1, y: 3 }, 1), { x: 0, y: 1 }, "stays on the screens");
  assert.deepEqual(mapBox({ x: 0.3, y: 0.3 }, { x0: 0.5, y0: 0.5, x1: 0.5, y1: 0.5 }), { x: 0.5, y: 0.5 }, "a zero box doesn't divide by zero");
});

test("pointer smoothing: jitter is calmed, the dead zone holds still, a real move arrives", () => {
  const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const rnd = seeded(7);
  const raw = [];
  const out = [];
  const p = new Pointer({ speed: 1, smoothing: 0.6, accel: 0, deadZone: 0 });
  for (let i = 0; i < 90; i++) {
    const x = 0.5 + (rnd() - 0.5) * 0.02;
    raw.push(x);
    const o = p.update({ x, y: 0.5 }, box, i * 33);
    out.push(o ? o.x : p.pos.x);
  }
  assert.ok(sd(out.slice(20)) < sd(raw.slice(20)) * 0.5, `smoothed ${sd(out.slice(20))} vs raw ${sd(raw.slice(20))}`);
  // Dead zone: the same jitter makes no moves at all once settled.
  const q = new Pointer({ speed: 1, smoothing: 0.6, accel: 0, deadZone: 0.01 });
  let moves = 0;
  for (let i = 0; i < 90; i++) if (q.update({ x: 0.5 + (rnd() - 0.5) * 0.01, y: 0.5 }, box, i * 33) && i > 10) moves++;
  assert.equal(moves, 0, "holding still really holds still");
  // A real move gets there within half a second or so.
  let last = null;
  for (let i = 0; i < 30; i++) last = q.update({ x: 0.9, y: 0.5 }, box, 3000 + i * 33) ?? last;
  assert.ok(last && last.x > 0.85, `arrived at ${last?.x}`);
  assert.ok(euroFor(1).minCutoff < euroFor(0).minCutoff, "more smoothing = lower cutoff");
});

test("acceleration: small steps go part of the way, big steps all the way, and it always arrives", () => {
  assert.equal(accelGain(0.05, 1), 1);
  assert.equal(accelGain(0.001, 0), 1, "off = one to one");
  assert.ok(accelGain(0.005, 1) < accelGain(0.01, 1));
  assert.ok(accelGain(1e-6, 2) >= 0.15, "never stuck");
  const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const slow = new Pointer({ speed: 1, smoothing: 0, accel: 1.5, deadZone: 0 });
  const lin = new Pointer({ speed: 1, smoothing: 0, accel: 0, deadZone: 0 });
  slow.update({ x: 0.5, y: 0.5 }, box, 0);
  lin.update({ x: 0.5, y: 0.5 }, box, 0);
  const a = slow.update({ x: 0.505, y: 0.5 }, box, 33);
  const b = lin.update({ x: 0.505, y: 0.5 }, box, 33);
  assert.ok(a.x - 0.5 < b.x - 0.5, "a slow move is finer with acceleration");
});

const open = { pinch: 0.6, midPinch: 0.7, two: false, twoY: 0.5 };
test("finger clicks: pinch = click, pinch and hold = drag, middle pinch = right-click, two fingers = scroll", () => {
  const f = new FingerClicks();
  assert.deepEqual(f.update(open, 0).evs, []);
  const start = f.update({ ...open, pinch: 0.1 }, 100);
  assert.equal(start.freeze, true, "the cursor holds still as the pinch starts");
  assert.deepEqual(f.update({ ...open, pinch: 0.1 }, 250).evs, []);
  assert.deepEqual(f.update(open, 300).evs, [{ kind: "click" }]);
  // Hysteresis: between the close and open distances nothing changes.
  f.update({ ...open, pinch: 0.1 }, 1000);
  assert.deepEqual(f.update({ ...open, pinch: 0.28 }, 1100).evs, [], "half open is still pinched");
  assert.deepEqual(f.update({ ...open, pinch: 0.1 }, 1400).evs, [{ kind: "down" }], "held past 350 ms = drag");
  assert.equal(f.update({ ...open, pinch: 0.1 }, 1700).freeze, false, "the cursor moves while dragging");
  assert.deepEqual(f.update(open, 1800).evs, [{ kind: "up" }]);
  // A drag lets go when the hand disappears.
  f.update({ ...open, pinch: 0.1 }, 2000);
  f.update({ ...open, pinch: 0.1 }, 2400);
  assert.deepEqual(f.update(null, 2500).evs, [{ kind: "up" }]);
  // Right-click once per middle pinch.
  assert.deepEqual(f.update({ ...open, midPinch: 0.1 }, 3000).evs, [{ kind: "rightClick" }]);
  assert.deepEqual(f.update({ ...open, midPinch: 0.1 }, 3100).evs, []);
  f.update(open, 3200);
  // Scroll: fingers moving up scroll up.
  f.update({ ...open, two: true, twoY: 0.6 }, 4000);
  const up = f.update({ ...open, two: true, twoY: 0.55 }, 4033);
  assert.equal(up.evs[0]?.kind, "scroll");
  assert.ok(up.evs[0].lines > 0);
  assert.equal(up.freeze, true);
  const down = f.update({ ...open, two: true, twoY: 0.62 }, 4066);
  assert.ok(down.evs[0].lines < 0);
  assert.deepEqual(f.update({ ...open, two: true, twoY: 0.621 }, 4100).evs, [], "a wobble doesn't scroll");
});

test("finger input from a hand: the scroll pose and the pinch distance", () => {
  const two = synthHand({ curl: [0, 0, 1, 1], thumb: "tucked", spread: -0.05 }).image;
  assert.equal(handInput(two).two, true);
  const fist = synthHand({ curl: [1, 1, 1, 1], thumb: "tucked" }).image;
  assert.equal(handInput(fist).two, false);
  const point = synthHand({ curl: [0, 1, 1, 1], thumb: "out" }).image;
  const pinched = point.map((p, i) => (i === 4 ? { ...point[8] } : p));
  assert.ok(handInput(pinched).pinch < 0.05 && handInput(point).pinch > 0.22);
});

test("head clicks: a long blink clicks, an ordinary blink doesn't, longer = right-click; mouth and dwell", () => {
  const h = new HeadClicks("longBlink");
  const eyes = (v, t) => h.update({ eyes: v, mouth: 0 }, { x: 0.5, y: 0.5 }, t);
  eyes(0.9, 0);
  assert.deepEqual(eyes(0.1, 150).evs, [], "a normal blink");
  eyes(0.9, 1000);
  assert.equal(eyes(0.9, 1200).freeze, true, "the cursor holds still while the eyes are closed");
  assert.deepEqual(eyes(0.1, 1600).evs, [{ kind: "click" }]);
  eyes(0.9, 2000);
  assert.deepEqual(eyes(0.1, 3500).evs, [{ kind: "rightClick" }]);
  eyes(0.9, 4000);
  assert.deepEqual(eyes(0.1, 9000).evs, [], "resting your eyes for seconds does nothing");
  const m = new HeadClicks("mouth");
  m.update({ eyes: 0, mouth: 0.6 }, null, 0);
  assert.deepEqual(m.update({ eyes: 0, mouth: 0.1 }, null, 400).evs, [{ kind: "click" }]);
  assert.ok(TRIGGER_MS.blink.click[0] < TRIGGER_MS.longBlink.click[0]);
  const d = new HeadClicks("dwell");
  assert.deepEqual(d.update(null, { x: 0.3, y: 0.3 }, 0).evs, []);
  assert.deepEqual(d.update(null, { x: 0.301, y: 0.3 }, 800).evs, []);
  assert.deepEqual(d.update(null, { x: 0.302, y: 0.3 }, 1300).evs, [{ kind: "click" }]);
  assert.deepEqual(d.update(null, { x: 0.303, y: 0.3 }, 3000).evs, [], "once per stop");
  d.update(null, { x: 0.5, y: 0.5 }, 3100);
  assert.deepEqual(d.update(null, { x: 0.5, y: 0.5 }, 4400).evs, [{ kind: "click" }], "after moving away it can click again");
});

const ok = { forcedOff: false, game: false, supported: true, cameraOk: true };
test("safety: only explicit sources turn it on, never when forced off, in a game or unsupported", () => {
  const s = new MouseSafety();
  assert.equal(s.turnOn("finger", "surprise", 0, ok), false, "nothing turns it on by itself");
  assert.equal(s.on, false);
  for (const bad of [{ forcedOff: true }, { game: true }, { supported: false }, { cameraOk: false }]) {
    assert.equal(s.turnOn("finger", "voice", 0, { ...ok, ...bad }), false);
    assert.ok(cantStart({ ...ok, ...bad }, "finger").length > 10);
  }
  assert.match(cantStart({ ...ok, supported: false }, "head"), /isn't supported on this OS yet/);
  assert.equal(cantStart(ok, "finger"), "");
  assert.equal(s.turnOn("head", "voice", 1000, ok), true);
  assert.equal(s.mode, "head");
  // Auto-off: N seconds with no face.
  assert.equal(s.tick(true, 2000, 5000), false);
  assert.equal(s.tick(false, 6000, 5000), false);
  assert.equal(s.left(6000, 5000), 1);
  assert.equal(s.tick(false, 7001, 5000), true);
  // A game pauses the clock instead.
  s.turnOn("finger", "button", 10000, ok);
  assert.equal(s.tick(false, 30000, 5000, true), false, "games ignore mouse mode without turning it off");
  assert.equal(s.turnOff(), true);
  assert.equal(s.turnOff(), false);
  // While it's on, gestures pause except the mouse toggle.
  assert.equal(gestureAllowed(true, "nextSong"), false);
  assert.equal(gestureAllowed(true, "mouseMode"), true);
  assert.equal(gestureAllowed(false, "nextSong"), true);
});

test("the 2 s hold: fires once per hold, survives a dropped frame, ignores a moving hand", () => {
  const palm = synthHand({ curl: [0, 0, 0, 0], thumb: "out" }).image;
  const t = new HoldToggle();
  let fired = 0;
  for (let ms = 0; ms <= 2600; ms += 100) {
    // One missed frame at 1 s.
    const seen = ms !== 1000;
    if (t.update("palm", seen ? "palm" : null, seen ? palm : null, ms)) fired++;
  }
  assert.equal(fired, 1);
  assert.equal(t.update("palm", "palm", palm, 4000), false, "still the same hold");
  t.update("palm", "fist", palm, 4500);
  for (let ms = 5000; ms <= 9000; ms += 100) if (t.update("palm", "palm", palm, ms)) fired++;
  assert.equal(fired, 2, "a new hold fires again");
  // A hand moving across the picture never completes a hold.
  const m = new HoldToggle();
  let moved = 0;
  for (let i = 0; i <= 30; i++) if (m.update("palm", "palm", palm.map((p) => ({ ...p, x: p.x + i * 0.03 })), i * 100)) moved++;
  assert.equal(moved, 0);
  assert.equal(new HoldToggle().update(null, "palm", palm, 0), false, "no gesture chosen = never");
  // Undoing the palm's own pause when the hold turns mouse mode on.
  assert.equal(undoPause({ id: "stop", action: "pauseMedia", at: 600 }, 2000), true);
  assert.equal(undoPause({ id: "stop", action: "stopTalking", at: 600 }, 2000), false);
  assert.equal(undoPause({ id: "stop", action: "pauseMedia", at: 0 }, 9000), false);
  assert.equal(undoPause(null, 0), false);
});

test("corner calibration: still for a second catches a corner; four corners make the box", () => {
  const c = new CornerCapture(1000, 0.02);
  let got = null;
  for (let ms = 0; ms <= 1100 && !got; ms += 100) got = c.update({ x: 0.7 + (ms % 200 ? 0.005 : 0), y: 0.3 }, ms);
  assert.ok(got && Math.abs(got.x - 0.7) < 0.01);
  // Moving resets it.
  const d = new CornerCapture(1000, 0.02);
  let none = null;
  for (let ms = 0; ms <= 2000; ms += 100) none = d.update({ x: 0.2 + ms / 10000, y: 0.3 }, ms) ?? none;
  assert.equal(none, null);
  const box = boxFrom({ tl: { x: 0.8, y: 0.2 }, tr: { x: 0.2, y: 0.22 }, br: { x: 0.22, y: 0.8 }, bl: { x: 0.78, y: 0.78 } });
  assert.ok(box && box.x0 > box.x1, "mirrored, as the camera sees it");
  assert.equal(boxFrom({ tl: { x: 0.5, y: 0.5 }, tr: { x: 0.51, y: 0.5 }, br: { x: 0.51, y: 0.6 }, bl: { x: 0.5, y: 0.6 } }), null);
  assert.match(boxProblem({ tl: { x: 0.5, y: 0.5 }, tr: { x: 0.51, y: 0.5 }, br: { x: 0.51, y: 0.6 }, bl: { x: 0.5, y: 0.6 } }), /side to side/);
  assert.match(boxProblem({ tl: { x: 0.5, y: 0.5 } }), /Not every corner/);
});

test("gesture gates: mouse mode lets only the mouse toggle through; the last action is remembered", () => {
  assert.ok(ACTIONS.includes("mouseMode") && validAction("mouseMode"));
  setTryIt(false);
  const ran = [];
  setGate("mouse", (_id, a) => a === "mouseMode");
  assert.equal(route("swipeRight", "nextSong", (a) => ran.push(a), 1), false);
  assert.equal(gated("swipeRight", "nextSong"), true);
  assert.equal(route("sign:peace", "mouseMode", (a) => ran.push(a), 2), true);
  assert.deepEqual(lastRan(), { id: "sign:peace", action: "mouseMode", at: 2 });
  setGate("people", () => false);
  assert.equal(route("sign:peace", "mouseMode", (a) => ran.push(a), 3), false, "a guest blocks even the toggle");
  setGate("people", null);
  setGate("mouse", null);
  assert.equal(route("swipeRight", "nextSong", (a) => ran.push(a), 4), true);
  assert.deepEqual(ran, ["mouseMode", "nextSong"]);
});

test("voice: mouse mode on / off, finger and head mouse, guest mode and only me", () => {
  installCameraVoice();
  const op = (t) => {
    const m = matchCommand(t);
    const st = m?.steps?.[0] ?? m;
    return st?.action === "camera" ? `${st.args.op}:${st.args.arg ?? ""}` : null;
  };
  const cases = {
    "mouse mode on": "mouse:on",
    "turn on mouse mode": "mouse:on",
    "start the hands free mouse": "mouse:on",
    "mouse mode off": "mouse:off",
    "turn off mouse mode": "mouse:off",
    "stop mouse mode": "mouse:off",
    "finger mouse": "mouse:finger",
    "use the head mouse": "mouse:head",
    "guest mode on": "people:guest",
    "turn on guest mode": "people:guest",
    "guest mode off": "people:lock",
    "only me": "people:lock",
    "anyone can use gestures": "people:anyone",
    "only people i know": "people:recognize",
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(op(t), want, t);
});
