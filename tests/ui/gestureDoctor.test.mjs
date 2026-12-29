// Gesture doctor (spec docs/superpowers/specs/2026-12-27-gesture-doctor.md) with synthetic hands and paths (no
// camera): the frame ring and clips, the path matcher for swipes and waves, the hand-shape matcher for points and
// thumbs, adaptive thresholds in bounds, the vote with the rules, near misses and the why-reasons, and the cost per
// picture. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { GestureTracker, handPose, pointSide, pointLean } from "../../src/lib/camera/gestures.ts";
import { decodeClip, encodeClip, FrameRing, pickSegment } from "../../src/lib/camera/doctor/clip.ts";
import { clipTrack, TrajModel } from "../../src/lib/camera/doctor/traj.ts";
import { PoseModel, poseVec, steadyHands } from "../../src/lib/camera/doctor/poseModel.ts";
import { BOUNDS, clampTh, learnTh, mergeLearned } from "../../src/lib/camera/doctor/thresholds.ts";
import { buildModel, trajExamples } from "../../src/lib/camera/doctor/model.ts";
import { DoctorRunner } from "../../src/lib/camera/doctor/runner.ts";
import { replay, trainSafe, evaluate } from "../../src/lib/camera/doctor/train.ts";
import { whyFor, whyLine, WHY_TEXT } from "../../src/lib/camera/doctor/why.ts";
import { NO_LEARNED } from "../../src/lib/camera/gestures.ts";

// ---------- synthetic hands (picture coordinates, y down, hand size 0.1; like cameraVision.test.mjs) ----------
const S = 0.1;
function hand(kind, cx = 0.5, cy = 0.5, lean = 1) {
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
  // A finger pointing sideways (dir -1 = picture left), `lean` = how sideways (1 = flat, 0.4 = up at an angle).
  const side = (f, dir) => {
    const x = knX[f - 1];
    const b = 1 + (f - 1) * 4 + 4;
    const ux = dir * lean;
    const uy = -Math.sqrt(Math.max(0, 1 - lean * lean));
    h[b] = { x, y: cy };
    for (let k = 1; k <= 3; k++) h[b + k] = { x: x + ux * [0.4, 0.7, 1.0][k - 1] * S, y: cy + uy * [0.4, 0.7, 1.0][k - 1] * S };
  };
  const thumb = (tip) => {
    h[1] = { x: cx - 0.04, y: cy + 0.7 * S };
    h[2] = { x: cx - 0.06, y: cy + 0.4 * S };
    h[3] = { x: (h[2].x + tip.x) / 2, y: (h[2].y + tip.y) / 2 };
    h[4] = tip;
  };
  const tucked = { x: cx - 0.02, y: cy + 0.1 * S };
  if (kind === "palm") [1, 2, 3, 4].forEach(up), thumb({ x: cx - 0.12, y: cy + 0.1 * S });
  else if (kind === "thumbsUp") [1, 2, 3, 4].forEach(curl), thumb({ x: cx - 0.05, y: cy - 0.8 * S });
  else if (kind === "thumbsDown") [1, 2, 3, 4].forEach(curl), thumb({ x: cx - 0.05, y: cy + 0.8 * S });
  else if (kind === "pointL") side(1, -1), [2, 3, 4].forEach(curl), thumb(tucked);
  else if (kind === "pointR") side(1, 1), [2, 3, 4].forEach(curl), thumb(tucked);
  else if (kind === "fist") [1, 2, 3, 4].forEach(curl), thumb(tucked);
  return h;
}
/** Seeded randomness. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const jitter = (h, r, k = 0.002) => h.map((p) => ({ x: p.x + (r() - 0.5) * k, y: p.y + (r() - 0.5) * k }));
const ASPECT = 16 / 9;
/** A clip from a hand maker, 15 pictures a second. */
function clipOf(make, ms, fps = 15) {
  const frames = [];
  for (let t = 0; t <= ms; t += 1000 / fps) frames.push({ t: Math.round(t), h: make(t) });
  return { aspect: ASPECT, frames };
}
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x));
/** A swipe: still, then the palm moves `amp` sideways in `dur` ms (dir +1 = to the picture's right = swipe left). */
function swipe(dir, { amp = 0.3, dur = 400, y = 0.5, seed = 1, kind = "palm" } = {}) {
  const r = rng(seed);
  const x0 = 0.5 - (dir * amp) / 2;
  return clipOf((t) => jitter(hand(kind, x0 + dir * amp * ease((t - 150) / dur), y + (r() - 0.5) * 0.004), r), 150 + dur + 500);
}
function wave({ amp = 0.06, hz = 2, cycles = 2, seed = 1, y = 0.5, tail = 500 } = {}) {
  const r = rng(seed);
  const dur = (cycles / hz) * 1000;
  return clipOf((t) => (t > 300 + dur + tail - 1 ? null : jitter(hand("palm", 0.5 + (t > 300 && t < 300 + dur ? amp * Math.sin(((t - 300) / 1000) * 2 * Math.PI * hz) : 0), y), r)), 300 + dur + 500);
}
function held(kind, { ms = 1500, seed = 1, lean = 1 } = {}) {
  const r = rng(seed);
  return clipOf(() => jitter(hand(kind, 0.5, 0.5, lean), r), ms);
}
function vertical({ seed = 1 } = {}) {
  const r = rng(seed);
  return clipOf((t) => jitter(hand("fist", 0.5, 0.35 + 0.3 * ease((t - 200) / 500)), r), 1200);
}
const ex = (l, clip, t, s = "practice") => ({ l, t, s, clip });

// ---------- clips ----------

test("frame ring: keeps the last seconds, copies points, clips and compact storage round-trip", () => {
  const ring = new FrameRing(6000);
  for (let t = 0; t <= 10000; t += 100) ring.push(t, t % 1000 < 500 ? hand("palm", 0.3 + t / 50000) : null, ASPECT);
  assert.ok(ring.size <= 61 && ring.size >= 59, `about 6 s kept (${ring.size})`);
  const c = ring.clip(7000, 9000);
  assert.equal(c.frames[0].t, 0);
  assert.equal(c.frames.length, 21);
  assert.ok(c.frames.some((f) => f.h === null) && c.frames.some((f) => f.h), "gaps kept as no hand");
  const s = encodeClip(c);
  const back = decodeClip(s);
  assert.equal(back.frames.length, c.frames.length);
  const a = c.frames.find((f) => f.h).h[8];
  const b = back.frames.find((f) => f.h).h[8];
  assert.ok(Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) < 0.001, "about a pixel at 1080p");
  assert.ok(s.length < 21 * 90, `compact (${s.length} chars)`);
  assert.equal(decodeClip("junk"), null);
  assert.equal(decodeClip("a1.7;0:xyz"), null);
});

test("miss capture: the best 2.5 s of 6 s is the swipe (said a few seconds later), or the stillest hold", () => {
  const ring = new FrameRing(6000);
  const sw = swipe(1);
  // 1 s still, the swipe, then 3 s of the hand dropping out of view (talking).
  let t = 0;
  for (; t < 1000; t += 66) ring.push(t, hand("palm", 0.35));
  for (const f of sw.frames) ring.push(1000 + f.t, f.h);
  for (t = 1000 + sw.frames.at(-1).t + 66; t < 6000; t += 66) ring.push(t, null);
  const seg = pickSegment(ring.clip(), "swipeLeft", 2500);
  assert.ok(seg.frames.at(-1).t - seg.frames[0].t <= 2500);
  const tr = clipTrack(seg);
  assert.ok(tr && tr.dx > 0.25, "the swipe is in the saved example");
  const hold = pickSegment(ring.clip(), "thumbsUp", 1000);
  assert.ok(hold.frames.filter((f) => f.h).length >= 10, "a held gesture picks pictures with a still hand");
});

// ---------- the path matcher ----------

test("paths: learns swipes and waves from a few examples, rejects noise", () => {
  const train = [];
  for (let i = 0; i < 4; i++) {
    train.push(ex("swipeLeft", swipe(1, { amp: 0.25 + i * 0.03, dur: 350 + i * 50, seed: i + 1 }), i));
    train.push(ex("swipeRight", swipe(-1, { amp: 0.25 + i * 0.03, dur: 350 + i * 50, seed: i + 11 }), 10 + i));
    train.push(ex("wave", wave({ amp: 0.05 + i * 0.01, hz: 1.8 + i * 0.2, seed: i + 21 }), 20 + i));
  }
  const m = new TrajModel(trajExamples(train));
  assert.equal(m.size, 12);
  const cases = [
    ["swipeLeft", swipe(1, { amp: 0.32, dur: 420, seed: 99, y: 0.45 })],
    ["swipeLeft", swipe(1, { amp: 0.22, dur: 300, seed: 98 })],
    ["swipeRight", swipe(-1, { amp: 0.3, dur: 380, seed: 97, y: 0.55 })],
    ["swipeRight", swipe(-1, { amp: 0.27, dur: 470, seed: 96 })],
    ["wave", wave({ amp: 0.07, hz: 2.2, seed: 95 })],
    ["wave", wave({ amp: 0.055, hz: 1.9, cycles: 3, seed: 94 })],
  ];
  for (const [l, c] of cases) {
    const r = m.classify(clipTrack(c));
    assert.equal(r.label, l, `${l}: got ${r.label} (${r.dist.toFixed(2)})`);
    assert.ok(r.conf >= 0.5, `${l} sure enough (${r.conf.toFixed(2)})`);
  }
  // Noise: a hand moved up and down is no swipe or wave; a jittering hand is no move at all.
  for (let s = 1; s <= 3; s++) assert.equal(m.classify(clipTrack(vertical({ seed: s }))).label, "none", "up/down rejected");
  assert.equal(clipTrack(held("palm", { seed: 5 })), null, "jitter is not a move");
});

// ---------- the hand-shape matcher ----------

test("held shapes: your diagonal points (the rules miss them) are learned left vs right; thumbs stay apart", () => {
  // The owner points up and to the side: only 45% sideways, under the rule's 60%.
  const lean = 0.45;
  assert.equal(handPose(hand("pointL", 0.5, 0.5, lean)), "point");
  assert.equal(pointSide(hand("pointL", 0.5, 0.5, lean)), 0, "the rule sees no side");
  assert.ok(pointLean(hand("pointL", 0.5, 0.5, lean)) > 0.4, "pointing to the picture's left is your right");
  const train = [];
  for (let i = 0; i < 4; i++) {
    train.push(ex("pointRight", held("pointL", { lean: lean + (i - 1.5) * 0.04, seed: i + 1 }), i));
    train.push(ex("pointLeft", held("pointR", { lean: lean + (i - 1.5) * 0.04, seed: i + 11 }), 10 + i));
    train.push(ex("thumbsUp", held("thumbsUp", { seed: i + 21 }), 20 + i));
  }
  train.push(ex("none", vertical({ seed: 7 }), 40, "none"));
  const m = buildModel(train);
  assert.ok(m.pose, "a hand-shape model");
  const r = rng(55);
  assert.equal(m.pose.classify(poseVec(jitter(hand("pointL", 0.5, 0.5, 0.47), r), ASPECT)).label, "pointRight");
  assert.equal(m.pose.classify(poseVec(jitter(hand("pointR", 0.5, 0.5, 0.43), r), ASPECT)).label, "pointLeft");
  assert.equal(m.pose.classify(poseVec(jitter(hand("thumbsUp"), r), ASPECT)).label, "thumbsUp");
  assert.equal(m.pose.classify(poseVec(hand("palm"), ASPECT)).label, "other", "an open palm it never saw is rejected");
  // In the loop: the rules miss the diagonal point, your model catches it.
  const clip = held("pointL", { lean: 0.46, seed: 77, ms: 1800 });
  assert.deepEqual(replay(clip, null), [], "rules alone miss it");
  assert.deepEqual(replay(clip, { ...m, th: { holdK: {} } }), ["pointRight"], "your model catches it");
  // The adapted point threshold lets the rules catch it too, within bounds.
  assert.ok(m.th.pointRatio >= BOUNDS.pointRatio[0] && m.th.pointRatio < 0.6, `ratio ${m.th.pointRatio}`);
  assert.deepEqual(replay(clip, { traj: null, pose: null, th: m.th, n: 0 }), ["pointRight"]);
  assert.equal(steadyHands(clip, 3).length, 3);
});

// ---------- training, voting, thresholds ----------

test("short slow swipes: the rules miss them, the doctor learns them and keeps the model only because it is better", () => {
  const exs = [];
  let t = 1;
  for (let i = 0; i < 8; i++) {
    exs.push(ex("swipeLeft", swipe(1, { amp: 0.12 + (i % 3) * 0.01, dur: 650 + i * 20, seed: i + 1 }), t++));
    exs.push(ex("swipeRight", swipe(-1, { amp: 0.12 + (i % 3) * 0.01, dur: 650 + i * 20, seed: i + 31 }), t++));
  }
  for (let i = 0; i < 4; i++) exs.push(ex("none", vertical({ seed: i + 61 }), t++, "none"));
  const rulesOnly = evaluate(exs.filter((e) => e.l !== "none"), null);
  assert.ok(rulesOnly.score < 0.2, `the rules miss short slow swipes (${rulesOnly.score})`);
  const out = trainSafe(exs, null);
  assert.equal(out.kept, true, out.reason);
  assert.ok(out.after.score > out.before.score, `${out.before.score} -> ${out.after.score}`);
  assert.ok(out.after.score >= 0.8, `after ${out.after.score}`);
  assert.equal(out.ids.length, exs.length, "rebuilt from all examples once kept");
  // A second round with nothing new isn't better than what runs now: kept the current one.
  const again = trainSafe(exs, out.model);
  assert.equal(again.kept, false);
  assert.match(again.reason, /current version/);
  // Fresh swipes it never saw.
  assert.deepEqual(replay(swipe(1, { amp: 0.13, dur: 700, seed: 500 }), out.model), ["swipeLeft"]);
  assert.deepEqual(replay(vertical({ seed: 501 }), out.model), [], "up/down still fires nothing");
});

test("the vote never loses a gesture the rules caught, even with a model that disagrees", () => {
  // A bad model: real swipes labeled "no gesture".
  const bad = [];
  for (let i = 0; i < 5; i++) bad.push(ex("none", swipe(1, { seed: i + 1 }), i, "none"), ex("wave", wave({ seed: i + 9 }), 20 + i));
  const m = buildModel(bad);
  const clean = swipe(1, { amp: 0.35, dur: 350, seed: 300 });
  assert.deepEqual(replay(clean, null), ["swipeLeft"], "the rules catch it");
  assert.deepEqual(replay(clean, m), ["swipeLeft"], "still caught with the model voting");
  for (const kind of ["thumbsUp", "thumbsDown", "palm"]) {
    const c = held(kind, { seed: 3 });
    assert.deepEqual(replay(c, m), replay(c, null), `${kind} as the rules say`);
  }
});

test("adaptive thresholds stay inside safe bounds and only ever get easier", () => {
  const wild = clampTh({ swipeK: 0.01, swipeMs: 99999, waveTurns: 7, pointRatio: -3, palmRef: 9, holdK: { thumbsUp: 0.01, stop: 5, nope: 1 } });
  assert.equal(wild.swipeK, BOUNDS.swipeK[0]);
  assert.equal(wild.swipeMs, BOUNDS.swipeMs[1]);
  assert.equal(wild.waveTurns, undefined);
  assert.equal(wild.pointRatio, BOUNDS.pointRatio[0]);
  assert.equal(wild.holdK.thumbsUp, BOUNDS.holdK[0]);
  assert.equal(wild.holdK.stop, BOUNDS.holdK[1]);
  assert.equal(wild.holdK.nope, undefined);
  assert.deepEqual(clampTh(null), { holdK: {} });
  // Tiny, slow swipes and two-turn waves: easier, but never past the bounds.
  const exs = [];
  for (let i = 0; i < 5; i++) {
    exs.push({ l: "swipeLeft", clip: swipe(1, { amp: 0.1, dur: 900, seed: i }) });
    exs.push({ l: "wave", clip: wave({ cycles: 1, seed: i }) });
    exs.push({ l: "thumbsUp", clip: held("thumbsUp", { ms: 300, seed: i }) });
  }
  const th = learnTh(exs);
  assert.ok(th.swipeK >= BOUNDS.swipeK[0] && th.swipeK <= BOUNDS.swipeK[1], `swipeK ${th.swipeK}`);
  assert.ok(th.swipeMs >= BOUNDS.swipeMs[0] && th.swipeMs <= BOUNDS.swipeMs[1], `swipeMs ${th.swipeMs}`);
  assert.equal(th.waveTurns, 2);
  assert.ok(th.holdK.thumbsUp >= BOUNDS.holdK[0] && th.holdK.thumbsUp <= 1, `holdK ${th.holdK.thumbsUp}`);
  // Big clear swipes never make the rule stricter.
  const big = learnTh([0, 1, 2].map((i) => ({ l: "swipeRight", clip: swipe(-1, { amp: 0.6, dur: 300, seed: i }) })));
  assert.ok(big.swipeK <= 1 && big.swipeMs >= 450);
  const merged = mergeLearned(NO_LEARNED, { holdK: {}, waveTurns: 2 });
  assert.equal(merged.waveTurns, 2);
  assert.equal(merged.swipeK, 1, "no swipe data: calibration's value stays");
});

// ---------- near misses and why ----------

test("near misses: a wave with one turn too few is logged once, with the reason", () => {
  const tr = new GestureTracker(0.3);
  const run = new DoctorRunner(null);
  // The hand drops right after (held still, a failed wave would become a stop).
  const c = wave({ cycles: 1, hz: 2, amp: 0.06, seed: 4, tail: 150 });
  const nears = [];
  let fired = 0;
  let t = 5000;
  for (const f of [...c.frames, ...Array.from({ length: 20 }, (_, i) => ({ t: c.frames.at(-1).t + (i + 1) * 66, h: null }))]) {
    t = 5000 + f.t;
    const g = tr.update(f.h, t);
    const o = run.step({ hand: f.h, now: t, aspect: ASPECT, fired: g, tracker: tr });
    if (o.g) fired++;
    if (o.near) nears.push(o.near);
  }
  assert.equal(fired, 0, "it didn't fire");
  assert.equal(nears.length, 1, "one near miss");
  assert.equal(nears[0].g, "wave");
  assert.equal(nears[0].why, "fewTurns");
  assert.match(whyLine(nears[0]), /^Wave: Not enough side-to-side turns/);
  assert.equal(run.last.fired, false);
  // And a clean wave fires, with no near miss.
  const ok = wave({ cycles: 2, seed: 5 });
  const tr2 = new GestureTracker(0.3);
  const run2 = new DoctorRunner(null);
  const got = [];
  for (const f of ok.frames) {
    const o = run2.step({ hand: f.h, now: 90000 + f.t, aspect: ASPECT, fired: tr2.update(f.h, 90000 + f.t), tracker: tr2 });
    if (o.g) got.push(o.g);
    assert.equal(o.near, null);
  }
  assert.deepEqual(got, ["wave"]);
  assert.equal(run2.last.fired, true);
});

test("why-reasons: from the rule tracker and the loop, in plain words", () => {
  const g = new GestureTracker(0.3);
  // A swipe that's too short.
  for (let t = 0; t <= 400; t += 50) g.update(hand("palm", 0.5 + (t / 400) * 0.08), t);
  assert.equal(g.diag.why.swipeLeft, "tooShort");
  assert.ok(g.diag.prog.swipeLeft > 0.2 && g.diag.prog.swipeLeft < 1);
  // A fist moving sideways: not open or pointing.
  const f = new GestureTracker(0.3);
  for (let t = 0; t <= 400; t += 50) f.update(hand("fist", 0.3 + (t / 400) * 0.3), t);
  assert.equal(f.diag.why.swipeLeft, "shape");
  // A point straight up at an angle: not sideways enough.
  const p = new GestureTracker(0.3);
  p.update(hand("pointL", 0.5, 0.5, 0.45), 0);
  assert.equal(p.diag.why.pointRight, "angle");
  assert.ok(p.diag.prog.pointRight > 0.6 && p.diag.prog.pointRight < 1);
  // A thumbs up held too briefly, then the gesture turned off.
  const h = new GestureTracker(0.3);
  h.update(hand("thumbsUp"), 0);
  h.update(hand("thumbsUp"), 200);
  assert.equal(h.diag.why.thumbsUp, "notHeld");
  h.allow = (x) => x !== "thumbsUp";
  h.update(hand("thumbsUp"), 300);
  assert.equal(h.diag.why.thumbsUp, "off");
  // No hand.
  h.update(null, 400);
  assert.equal(h.diag.why.stop, "noHand");
  // After a gesture, the quiet moment.
  const q = new GestureTracker(1);
  let fired = null;
  for (let t = 0; t < 600 && !fired; t += 50) fired = q.update(hand("thumbsUp"), t);
  assert.equal(fired, "thumbsUp");
  assert.equal(q.offer("stop", 700), null, "nothing during the quiet moment");
  assert.equal(q.offer("stop", 2000), "stop", "a model's answer fires through the same rules");
  assert.equal(q.offer("stop", 4000), null, "once until the hand changes");
  // whyFor: the gesture's own note, else no hand / unsure.
  const notes = new Map([["swipeLeft", { g: "swipeLeft", why: "tooSlow", prog: 0.8, at: 1000 }]]);
  assert.equal(whyFor("swipeLeft", notes, { now: 3000, handSeen: true, lowConf: false }).why, "tooSlow");
  assert.equal(whyFor("wave", notes, { now: 3000, handSeen: false, lowConf: false }).why, "noHand");
  assert.equal(whyFor("wave", notes, { now: 3000, handSeen: true, lowConf: true }).why, "lowConf");
  for (const k of Object.keys(WHY_TEXT)) assert.ok(WHY_TEXT[k].length > 5, k);
});

// ---------- cost ----------

test("cost per picture: the doctor adds well under a millisecond with a trained model", () => {
  const exs = [];
  let t = 1;
  for (let i = 0; i < 8; i++) {
    exs.push(ex("swipeLeft", swipe(1, { seed: i + 1 }), t++), ex("swipeRight", swipe(-1, { seed: i + 21 }), t++), ex("wave", wave({ seed: i + 41 }), t++));
    exs.push(ex("thumbsUp", held("thumbsUp", { seed: i + 61 }), t++), ex("pointLeft", held("pointR", { seed: i + 81 }), t++), ex("stop", held("palm", { seed: i + 91 }), t++));
  }
  const m = buildModel(exs);
  const tr = new GestureTracker(0.3);
  const run = new DoctorRunner(m);
  const ring = new FrameRing(6000);
  const clips = [swipe(1, { seed: 900 }), wave({ seed: 901 }), held("thumbsUp", { seed: 902 }), vertical({ seed: 903 })];
  let n = 0;
  const t0 = performance.now();
  let now = 0;
  for (let rep = 0; rep < 15; rep++)
    for (const c of clips)
      for (const f of c.frames) {
        now += 66;
        ring.push(now, f.h, ASPECT);
        const g = tr.update(f.h, now);
        run.step({ hand: f.h, now, aspect: ASPECT, fired: g, tracker: tr });
        n++;
      }
  const per = (performance.now() - t0) / n;
  console.log(`gesture doctor: ${per.toFixed(3)} ms a picture (rules + ring + model) over ${n} pictures`);
  assert.ok(per < 1, `${per} ms a picture`);
});
