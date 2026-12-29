// Smart gloves (spec docs/superpowers/specs/2026-12-27-gloves.md): frame checks, calibration math, the fusion with
// its hysteresis and glove-or-camera choice, staleness, the camera hook (gestures and the finger mouse use glove
// fingers only when a glove is there) and the voice phrases. Packet parsing, pairing and the UDP listener are
// tested in Rust (src-tauri/src/gloves). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFrame, framesOf, sideOfCamera, signalText, BUZZ, KEYS } from "../../src/lib/gloves/protocol.ts";
import { buildCalib, decodeCalib, normalize, median, DEFAULT_CALIB, STEPS } from "../../src/lib/gloves/calib.ts";
import { GloveReader, CameraReader, cameraCurl, fuse, pickSource, FRESH_MS } from "../../src/lib/gloves/fusion.ts";
import { setGloveProvider, gloveFingers, gloveBuzz, buzzForMouse } from "../../src/lib/gloves/hook.ts";
import { handPose } from "../../src/lib/camera/gestures.ts";
import { handInput, FingerClicks } from "../../src/lib/camera/mouse/clicks.ts";
import { gloveStep, GLOVE_ACTIONS, installGloveVoice } from "../../src/lib/gloves/voice.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const frame = (over = {}) => ({ id: "glove-R1", hand: "R", seq: 1, fingers: [0.1, 0.1, 0.1, 0.1, 0.1], buttons: 0, touch: 0, rate: 100, ...over });

test("frames from Rust are checked again; bad ones are dropped whole", () => {
  assert.deepEqual(checkFrame(frame()).fingers, [0.1, 0.1, 0.1, 0.1, 0.1]);
  assert.equal(checkFrame(frame({ fingers: [2, -1, 0.5, 0.5, 0.5] })).fingers[0], 1, "clamped");
  for (const bad of [null, 5, "x", frame({ id: "" }), frame({ id: "a b" }), frame({ id: "x".repeat(33) }), frame({ hand: "X" }), frame({ fingers: [0, 0, 0, 0] }), frame({ fingers: [0, 0, 0, 0, NaN] }), frame({ fingers: "00000" })]) {
    assert.equal(checkFrame(bad), null, JSON.stringify(bad));
  }
  const f = checkFrame(frame({ touch: 255, buttons: 300, quat: [1, 0, 0], battery: 80 }));
  assert.equal(f.touch, 15);
  assert.equal(f.buttons, 300 & 255);
  assert.equal(f.quat, undefined, "a 3-number quaternion is ignored");
  assert.equal(f.battery, 80);
  assert.equal(framesOf({ frames: [frame(), { junk: 1 }, frame({ id: "g2", hand: "L" })] }).length, 2);
  assert.deepEqual(framesOf(null), []);
  assert.equal(framesOf({ frames: Array.from({ length: 50 }, (_, i) => frame({ id: `g${i}` })) }).length, 16, "at most 16 per event");
});

test("camera sides, signal text, buzz patterns and keys", () => {
  assert.equal(sideOfCamera("Left"), "R", "the webcam picture isn't flipped");
  assert.equal(sideOfCamera("Right"), "L");
  assert.equal(sideOfCamera("Left", true), "L");
  assert.equal(sideOfCamera(undefined), null);
  assert.equal(signalText({ rate: 99.6, ageMs: 10, rssi: -50 }), "100 packets/s · strong Wi-Fi");
  assert.equal(signalText({ rate: 0, ageMs: 5000 }), "Last seen 5 s ago");
  assert.equal(signalText({ rate: 0, ageMs: null }), "Not seen yet");
  assert.deepEqual(Object.values(BUZZ).map((b) => b.pattern), ["click", "grab", "drop", "ok", "error"]);
  assert.equal(KEYS.calib("glove-R1"), "device.gloves.calib.glove-R1");
  assert.ok(Object.values(KEYS).filter((k) => typeof k === "string").every((k) => k.startsWith("device.gloves.")), "this PC only");
});

// ---------- calibration ----------

const noisy = (base, n = 20, amp = 0.01) => Array.from({ length: n }, (_, i) => base.map((v) => v + Math.sin(i * 1.7 + v * 9) * amp));
function recorded(over = {}) {
  // A glove whose raw readings run 0.2 (straight) … 0.8 (curled); the ring sensor is wired backwards.
  const open = [0.2, 0.2, 0.2, 0.8, 0.2];
  const fist = [0.7, 0.8, 0.8, 0.2, 0.8];
  return {
    open: noisy(open),
    fist: noisy(fist),
    pinch1: noisy([0.45, 0.5, 0.25, 0.75, 0.25]),
    pinch2: noisy([0.45, 0.25, 0.52, 0.75, 0.25]),
    pinch3: noisy([0.45, 0.25, 0.25, 0.47, 0.25]),
    pinch4: noisy([0.45, 0.25, 0.25, 0.75, 0.55]),
    spread: noisy(open),
    ...over,
  };
}

test("calibration: open and fist set each finger's range, a backwards sensor too", () => {
  const { calib, warnings } = buildCalib(recorded(), [], 1000);
  assert.deepEqual(warnings, []);
  assert.equal(calib.at, 1000);
  assert.ok(Math.abs(calib.min[1] - 0.2) < 0.02 && Math.abs(calib.max[1] - 0.8) < 0.02);
  const mid = normalize([0.45, 0.5, 0.5, 0.5, 0.5], calib);
  assert.ok(Math.abs(mid[1] - 0.5) < 0.05);
  assert.ok(Math.abs(mid[3] - 0.5) < 0.05, "the backwards ring sensor reads the right way");
  assert.ok(normalize([0, 0, 0, 1, 0], calib).every((v) => v === 0), "clamped at straight");
  // Each pinch is stored in normalized units with a tolerance.
  assert.ok(Math.abs(calib.pinch[0][1] - 0.5) < 0.05);
  assert.ok(calib.tol.every((t) => t >= 0.08 && t <= 0.35));
  assert.equal(STEPS.length, 7);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test("calibration: plain warnings for a dead sensor, missing readings and a pinch that looks like a fist", () => {
  const dead = recorded({ fist: noisy([0.7, 0.8, 0.21, 0.2, 0.8]) });
  assert.match(buildCalib(dead).warnings.join(" "), /middle sensor barely moved/);
  const none = buildCalib({ open: [] });
  assert.equal(none.calib, DEFAULT_CALIB);
  assert.match(none.warnings.join(" "), /Not enough readings during "Open hand"/);
  const fisty = buildCalib(recorded({ pinch1: noisy([0.69, 0.79, 0.25, 0.75, 0.25]) }));
  assert.match(fisty.warnings.join(" "), /index pinch looks almost like a fist/);
  assert.ok(fisty.calib.tol[0] <= 0.1, "its circle shrinks clear of the fist");
});

test("stored calibrations are checked", () => {
  const { calib } = buildCalib(recorded(), [], 5);
  assert.deepEqual(decodeCalib(JSON.stringify(calib)), calib);
  for (const bad of [null, "", "x", "{}", JSON.stringify({ ...calib, v: 2 }), JSON.stringify({ ...calib, min: [0, 0] }), JSON.stringify({ ...calib, max: [9, 9, 9, 9, 9] })]) assert.equal(decodeCalib(bad), DEFAULT_CALIB);
  assert.deepEqual(decodeCalib(JSON.stringify({ ...calib, tol: [9, 0, 0.2, 0.2] })).tol, [0.4, 0.06, 0.2, 0.2], "tolerances clamped");
});

// ---------- fusion ----------

test("glove reader: fist and open with hysteresis", () => {
  const r = new GloveReader();
  const c = DEFAULT_CALIB;
  assert.equal(r.update([0.1, 0.1, 0.1, 0.1, 0.1], 0, c).open, true);
  assert.equal(r.update([0.3, 0.3, 0.3, 0.3, 0.3], 0, c).open, true, "still open under the exit line (0.4)");
  assert.equal(r.update([0.45, 0.3, 0.3, 0.3, 0.3], 0, c).open, false);
  assert.equal(r.update([0.3, 0.3, 0.3, 0.3, 0.3], 0, c).open, false, "doesn't come back until under 0.25");
  assert.equal(r.update([0.8, 0.8, 0.8, 0.8, 0.8], 0, c).fist, true);
  assert.equal(r.update([0.8, 0.65, 0.65, 0.65, 0.65], 0, c).fist, true, "a fist holds above 0.6");
  assert.equal(r.update([0.8, 0.55, 0.8, 0.8, 0.8], 0, c).fist, false);
  assert.equal(r.update([0.8, 0.7, 0.8, 0.8, 0.8], 0, c).fist, false, "and needs 0.75 again to start");
});

test("glove reader: pinch from the calibrated curl, one at a time, never in a fist; touch pads are certain", () => {
  const { calib } = buildCalib(recorded());
  const r = new GloveReader();
  const p1 = r.update([0.45, 0.5, 0.25, 0.75, 0.25], 0, calib);
  assert.deepEqual(p1.pinch, [true, false, false, false]);
  assert.equal(p1.open, false);
  // Drifting a little out of the circle keeps the pinch (exit at 1.5 tolerances) …
  const tol = calib.tol[0];
  const drift = 0.2 + (0.5 + 1.2 * tol) * 0.6; // index curl 0.5 + 1.2 tol, in raw units
  assert.equal(r.update([0.45, drift, 0.25, 0.75, 0.25], 0, calib).pinch[0], true);
  // … moving away ends it.
  assert.equal(r.update([0.2, 0.2, 0.2, 0.8, 0.2], 0, calib).pinch[0], false);
  assert.equal(r.update([0.45, 0.25, 0.52, 0.75, 0.25], 0, calib).pinch[1], true, "middle pinch");
  const fist = r.update([0.7, 0.8, 0.8, 0.2, 0.8], 0, calib);
  assert.equal(fist.fist, true);
  assert.ok(!fist.pinch.some(Boolean));
  assert.deepEqual(new GloveReader().update([0.2, 0.2, 0.2, 0.8, 0.2], 0b0101, calib).pinch, [true, false, true, false], "touch pads");
});

// Synthetic camera hands (picture coordinates, y down, hand size 0.1), as in cameraVision.test.mjs.
const S = 0.1;
function hand(kind, cx = 0.5, cy = 0.5, side) {
  const h = new Array(21);
  h[0] = { x: cx, y: cy + S };
  const knX = [cx - 0.03, cx - 0.01, cx + 0.01, cx + 0.03];
  const up = (f) => {
    const x = knX[f - 1];
    const b = 1 + (f - 1) * 4 + 4;
    h[b] = { x, y: cy };
    h[b + 1] = { x, y: cy - 0.4 * S };
    h[b + 2] = { x, y: cy - 0.65 * S };
    h[b + 3] = { x, y: cy - 0.9 * S };
  };
  const curl = (f) => {
    const x = knX[f - 1];
    const b = 1 + (f - 1) * 4 + 4;
    h[b] = { x, y: cy };
    h[b + 1] = { x, y: cy - 0.3 * S };
    h[b + 2] = { x: x + 0.005, y: cy - 0.1 * S };
    h[b + 3] = { x, y: cy + 0.2 * S };
  };
  const thumb = (tip) => {
    h[1] = { x: cx - 0.04, y: cy + 0.7 * S };
    h[2] = { x: cx - 0.06, y: cy + 0.4 * S };
    h[3] = { x: (h[2].x + tip.x) / 2, y: (h[2].y + tip.y) / 2 };
    h[4] = tip;
  };
  if (kind === "palm") [1, 2, 3, 4].forEach(up), thumb({ x: cx - 0.12, y: cy + 0.1 * S });
  else if (kind === "fist") [1, 2, 3, 4].forEach(curl), thumb({ x: cx - 0.02, y: cy + 0.1 * S });
  else if (kind === "pinch") [1, 2, 3, 4].forEach(up), thumb({ ...h[8] });
  if (side) h.side = side;
  return h;
}

test("camera reader: curl, fist and pinch from the picture", () => {
  const palm = cameraCurl(hand("palm"));
  const fist = cameraCurl(hand("fist"));
  assert.ok(palm.slice(1).every((c) => c < 0.25), `palm ${palm}`);
  assert.ok(fist.slice(1).every((c) => c > 0.75), `fist ${fist}`);
  const r = new CameraReader();
  assert.equal(r.update(hand("fist")).fist, true);
  assert.equal(r.update(hand("pinch")).pinch[0], true);
  assert.equal(r.update(null), null);
});

test("fusion: glove fingers while fresh, camera fingers after 150 ms, position always from the camera", () => {
  const gloveFist = { fingers: { curl: [0.9, 0.9, 0.9, 0.9, 0.9], pinch: [false, false, false, false], fist: true, open: false }, at: 1000, battery: 70, quat: [1, 0, 0, 0] };
  const pts = hand("palm", 0.3, 0.4);
  const cam = { points: pts, fingers: new CameraReader().update(pts) };
  const a = fuse("R", gloveFist, cam, 1100);
  assert.equal(a.source, "glove");
  assert.equal(a.fist, true, "the glove wins over the camera's open palm");
  assert.ok(Math.abs(a.pos.x - 0.3) < 0.05, "position from the camera");
  assert.deepEqual(a.quat, [1, 0, 0, 0]);
  assert.equal(a.battery, 70);
  const stale = fuse("R", gloveFist, cam, 1000 + FRESH_MS);
  assert.equal(stale.source, "camera", "stale glove: the camera's fingers");
  assert.equal(stale.fist, false);
  assert.equal(stale.open, true);
  assert.equal(stale.quat, undefined);
  const off = fuse("R", gloveFist, cam, 1100, false);
  assert.equal(off.source, "camera", "glove use switched off");
  const blind = fuse("L", gloveFist, null, 1100);
  assert.equal(blind.source, "glove");
  assert.equal(blind.pos, null, "the camera doesn't see the hand");
  assert.equal(fuse("L", null, null, 0).source, "none");
  assert.equal(pickSource({ at: 2000 }, true, 1990), "camera", "a frame from the future is not trusted");
});

// ---------- the camera hook ----------

test("without a glove the camera behaves exactly as before; with one, glove fingers decide", () => {
  setGloveProvider(null);
  const palm = hand("palm", 0.5, 0.5, "Left");
  assert.equal(gloveFingers(palm), null);
  assert.equal(handPose(palm), "palm");
  assert.ok(handInput(palm).pinch > 0.34);
  let buzzes = [];
  gloveBuzz("click", palm);
  buzzForMouse([{ kind: "click" }], palm);
  // A glove on the right hand ("Left" in MediaPipe's words) making a fist and an index pinch.
  let fingers = { curl: [0.9, 0.9, 0.9, 0.9, 0.9], pinch: [false, false, false, false], fist: true, open: false };
  setGloveProvider({
    fingers: (side) => (side === "Left" ? fingers : null),
    buzz: (kind, side) => buzzes.push(`${kind}:${side}`),
  });
  assert.equal(handPose(palm), "fist", "the glove says fist although the picture looks open");
  assert.equal(handPose(hand("palm", 0.5, 0.5, "Right")), "palm", "the other hand has no glove");
  fingers = { curl: [0.5, 0.55, 0.1, 0.1, 0.1], pinch: [true, false, false, false], fist: false, open: false };
  assert.equal(handInput(palm).pinch, 0.1, "pinched by the glove");
  const clicks = new FingerClicks();
  clicks.update(handInput(palm), 0);
  fingers = { curl: [0.05, 0.05, 0.05, 0.05, 0.05], pinch: [false, false, false, false], fist: false, open: true };
  assert.deepEqual(clicks.update(handInput(palm), 100).evs, [{ kind: "click" }]);
  assert.equal(handPose(palm), "palm");
  buzzForMouse([{ kind: "click" }, { kind: "down" }, { kind: "up" }, { kind: "scroll", lines: 1 }], palm);
  assert.deepEqual(buzzes, ["click:Left", "grab:Left", "drop:Left"]);
  setGloveProvider(null);
});

test("voice: calibrate my gloves", () => {
  assert.deepEqual(gloveStep("calibrate my gloves"), { action: "gloves", args: { op: "calibrate", hand: "" } });
  assert.deepEqual(gloveStep("Calibrate the left glove."), { action: "gloves", args: { op: "calibrate", hand: "L" } });
  assert.deepEqual(gloveStep("recalibrate my right glove please"), { action: "gloves", args: { op: "calibrate", hand: "R" } });
  assert.deepEqual(gloveStep("glove settings"), { action: "gloves", args: { op: "settings" } });
  assert.equal(gloveStep("calibrate the camera"), null);
  assert.equal(GLOVE_ACTIONS[0].risk, "safe");
});

test("voice: the phrases win in the full resolver once installed", () => {
  installGloveVoice();
  for (const [said, hand] of [["calibrate my gloves", ""], ["calibrate the right glove", "R"]]) {
    const d = resolve(said, { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() });
    assert.equal(d.kind, "run", said);
    assert.deepEqual(d.steps, [{ action: "gloves", args: { op: "calibrate", hand } }], said);
  }
});

test("the simulator script sends hellos and valid packets for both hands", async () => {
  const dgram = await import("node:dgram");
  const { spawn } = await import("node:child_process");
  const rx = dgram.createSocket("udp4");
  const got = [];
  rx.on("message", (m) => got.push(JSON.parse(String(m))));
  await new Promise((r) => rx.bind(0, "127.0.0.1", r));
  const child = spawn(process.execPath, ["scripts/glove-sim.mjs", "--port", String(rx.address().port), "--seconds", "1", "--hand", "both", "--quiet", "--touch", "--rate", "50"], { stdio: "ignore" });
  await new Promise((r) => child.on("exit", r));
  rx.close();
  const hellos = got.filter((p) => p.type === "hello");
  const data = got.filter((p) => !p.type);
  assert.deepEqual([...new Set(hellos.map((p) => p.id))].sort(), ["glove-sim-L", "glove-sim-R"]);
  assert.ok(data.length >= 40, `${data.length} packets in a second at 50 Hz × 2`);
  for (const p of data) {
    assert.equal(p.v, 1);
    assert.ok(checkFrame(p), JSON.stringify(p));
    assert.ok(JSON.stringify(p).length < 512, "under the size cap");
  }
});
