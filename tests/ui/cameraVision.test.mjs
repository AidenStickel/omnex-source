// Camera presence and gestures with synthetic faces and hands (no camera, no model). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { headTilt, lookAt, mainFace, PresenceTracker, smileOf, SmileTracker, TiltTracker } from "../../src/lib/camera/presence.ts";
import { GestureTracker, handPose, HeldTracker, pointSide } from "../../src/lib/camera/gestures.ts";

const face = (x = 0.4, score = 0.9, tiltDy = 0) => ({ x, y: 0.3, w: 0.2, h: 0.25, score, rightEye: { x: x + 0.06, y: 0.38 }, leftEye: { x: x + 0.14, y: 0.38 + tiltDy } });

/** Feeds `faces` every 100 ms from `t` for `ms`; returns the events and the time after. */
function feed(p, faces, t, ms) {
  const ev = [];
  let greets = 0;
  for (let at = t; at < t + ms; at += 100) {
    ev.push(...p.update(faces, at));
    if (p.greetNow) greets++;
  }
  return { ev, greets, t: t + ms };
}

test("presence: arrive after a steady second, greet once, glances away don't count, leave after 20 s", () => {
  const p = new PresenceTracker();
  let r = feed(p, [face()], 0, 1500);
  assert.deepEqual(r.ev, ["arrive"]);
  assert.equal(r.greets, 1, "greets on the first arrival");
  r = feed(p, [], r.t, 3000);
  assert.deepEqual(r.ev, [], "a glance away is not leaving");
  r = feed(p, [face()], r.t, 1500);
  assert.deepEqual(r.ev, []);
  r = feed(p, [], r.t, 21000);
  assert.deepEqual(r.ev, ["leave"]);
  r = feed(p, [face()], r.t + 10000, 1500);
  assert.deepEqual(r.ev, ["arrive"]);
  assert.equal(r.greets, 0, "back after half a minute: no second hello");
  r = feed(p, [], r.t, 21000);
  r = feed(p, [face()], r.t + 11 * 60000, 1500);
  assert.equal(r.greets, 1, "back after a long break: hello again");
});

test("presence: unsure faces don't count; the biggest face is the person", () => {
  const p = new PresenceTracker();
  const r = feed(p, [face(0.4, 0.3)], 0, 3000);
  assert.deepEqual(r.ev, []);
  const small = { ...face(0.1), w: 0.1, h: 0.1 };
  const big = face(0.5);
  assert.equal(mainFace([small, big]), big);
  assert.equal(mainFace([face(0.4, 0.2)]), null);
});

test("looking at you: the picture is a mirror; head tilt from the eye line", () => {
  assert.ok(lookAt(face(0.0)).x > 0.5, "you on the picture's left → it looks to its right (your side)");
  assert.ok(lookAt(face(0.6)).x < 0);
  assert.ok(Math.abs(lookAt(face(0.4)).x) < 0.01, "centered → straight ahead");
  assert.equal(headTilt(face(0.4, 0.9, 0)), 0);
  assert.ok(headTilt(face(0.4, 0.9, 0.04)) > 20);
  assert.ok(headTilt(face(0.4, 0.9, -0.04)) < -20);
  const t = new TiltTracker();
  assert.equal(t.update(25, 0), 0);
  assert.equal(t.update(25, 300), 0, "not held long enough");
  assert.equal(t.update(25, 600), 1);
  assert.equal(t.update(3, 700), 1);
  assert.equal(t.update(3, 1300), 0, "back upright");
});

test("smile: from blend shapes, fires once while held", () => {
  assert.equal(smileOf(undefined), null);
  assert.equal(smileOf([{ categoryName: "mouthSmileLeft", score: 0.8 }, { categoryName: "mouthSmileRight", score: 0.6 }]), 0.7);
  const s = new SmileTracker();
  assert.equal(s.update(0.8, 0), false);
  assert.equal(s.update(0.8, 700), true);
  assert.equal(s.update(0.8, 900), false, "once per smile");
  assert.equal(s.update(0.1, 1000), false);
  assert.equal(s.update(0.8, 1100), false);
  assert.equal(s.update(0.8, 1800), true, "a new smile");
});

// ---------- synthetic hands (picture coordinates, y down, hand size 0.1) ----------

const S = 0.1;
function hand(kind, cx = 0.5, cy = 0.5) {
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
  const side = (f, dir) => {
    const x = knX[f - 1];
    const b = 1 + (f - 1) * 4 + 4;
    h[b] = { x, y: cy };
    h[b + 1] = { x: x + dir * 0.4 * S, y: cy };
    h[b + 2] = { x: x + dir * 0.7 * S, y: cy };
    h[b + 3] = { x: x + dir * 1.0 * S, y: cy };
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
  else if (kind === "fist") [1, 2, 3, 4].forEach(curl), thumb(tucked);
  else if (kind === "grip") [1, 2, 3, 4].forEach((f) => (f % 2 ? up(f) : curl(f))), thumb(tucked);
  return h;
}

test("hand shapes", () => {
  assert.equal(handPose(hand("palm")), "palm");
  assert.equal(handPose(hand("thumbsUp")), "thumbsUp");
  assert.equal(handPose(hand("thumbsDown")), "thumbsDown");
  assert.equal(handPose(hand("pointL")), "point");
  assert.equal(handPose(hand("fist")), "fist");
  assert.equal(handPose(hand("grip")), "other");
  assert.equal(pointSide(hand("pointL")), 1, "pointing to the picture's left is your right");
  assert.equal(handPose([]), "other");
});

/** Shows the same hand (or a moving one) every 50 ms; returns every gesture that fired. */
function run(g, make, t0, ms) {
  const out = [];
  for (let t = t0; t < t0 + ms; t += 50) {
    const r = g.update(make(t - t0), t);
    if (r) out.push(r);
  }
  return out;
}

test("gestures: open palm held = stop, thumbs up / down, pointing, each once until the hand changes", () => {
  const g = new GestureTracker(0.3);
  assert.deepEqual(run(g, () => hand("palm"), 0, 1500), ["stop"]);
  assert.deepEqual(run(g, () => null, 2000, 200), []);
  assert.deepEqual(run(g, () => hand("thumbsUp"), 3000, 1200), ["thumbsUp"]);
  assert.deepEqual(run(g, () => hand("thumbsDown"), 5000, 1200), ["thumbsDown"]);
  assert.deepEqual(run(g, () => hand("pointL"), 7000, 1200), ["pointRight"]);
});

test("gestures: few false triggers by default, quicker when more sensitive", () => {
  const calm = new GestureTracker(0.3);
  assert.deepEqual(run(calm, () => hand("thumbsUp"), 0, 350), [], "a brief thumbs up isn't enough at the default");
  const quick = new GestureTracker(1);
  assert.deepEqual(run(quick, () => hand("thumbsUp"), 0, 350), ["thumbsUp"]);
  const fist = new GestureTracker(1);
  assert.deepEqual(run(fist, () => hand("fist"), 0, 2000), [], "a fist is no gesture");
});

test("gestures: a wave goes side to side, a swipe one way", () => {
  const g = new GestureTracker(0.3);
  // About two waves a second, 6 cm each way.
  const wave = run(g, (t) => hand("palm", 0.5 + 0.06 * Math.sin((t / 1000) * 2 * Math.PI * 2), 0.5), 0, 1600);
  assert.deepEqual(wave, ["wave"]);
  const s = new GestureTracker(0.3);
  const swipe = run(s, (t) => hand("palm", 0.75 - Math.min(t, 400) / 1000, 0.5), 10000, 450);
  assert.deepEqual(swipe, ["swipeRight"], "moving to the picture's left is a swipe to your right");
  const s2 = new GestureTracker(0.3);
  assert.deepEqual(run(s2, (t) => hand("palm", 0.25 + Math.min(t, 400) / 1000, 0.5), 20000, 450), ["swipeLeft"]);
});

test("holding something up: a still grip in the upper picture, once per cooldown", () => {
  const h = new HeldTracker(1500, 60000);
  let fired = 0;
  for (let t = 0; t < 2000; t += 100) if (h.update(hand("grip", 0.5, 0.4), t)) fired++;
  assert.equal(fired, 1);
  for (let t = 2000; t < 6000; t += 100) if (h.update(hand("grip", 0.5, 0.4), t)) fired++;
  assert.equal(fired, 1, "cooldown");
  const low = new HeldTracker(1500, 60000);
  let f2 = 0;
  for (let t = 0; t < 3000; t += 100) if (low.update(hand("grip", 0.5, 0.9), t)) f2++;
  assert.equal(f2, 0, "a hand resting low isn't holding something up");
  const g = new HeldTracker(1500, 60000);
  let f3 = 0;
  for (let t = 0; t < 3000; t += 100) if (g.update(hand("palm", 0.5, 0.4), t)) f3++;
  assert.equal(f3, 0, "an open palm is a gesture, not holding something");
});
