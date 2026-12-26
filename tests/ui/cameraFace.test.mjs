// Camera Parts 2 and 3: expressions from synthetic blend shapes and head moves from synthetic face points (no camera,
// no model). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxOf, covering, FaceTracker, need, readFace } from "../../src/lib/camera/face.ts";
import { headFrom, HeadTracker, swings } from "../../src/lib/camera/headMoves.ts";

const shapes = (o) => Object.entries(o).map(([categoryName, score]) => ({ categoryName, score }));
const NEUTRAL = { mouthSmileLeft: 0.02, mouthSmileRight: 0.02, jawOpen: 0.02, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 };
const face = (o = {}) => readFace(shapes({ ...NEUTRAL, ...o }));

/** Feeds the same reading every 100 ms; returns every expression fired. */
function feed(t, scores, from, ms, head = null, covered = false) {
  const out = [];
  for (let at = from; at < from + ms; at += 100) for (const f of t.update({ scores, head, covered }, at).fired) out.push(f.level > 1 ? `${f.e}${f.level}` : f.e);
  return out;
}

test("readFace: scores from blend shapes; none without a face", () => {
  assert.equal(readFace(undefined), null);
  const s = face({ mouthSmileLeft: 0.8, mouthSmileRight: 0.8 });
  assert.ok(s.smile > 0.7 && s.laugh < 0.1, "a closed-mouth smile is not a laugh");
  const l = face({ mouthSmileLeft: 0.8, mouthSmileRight: 0.8, jawOpen: 0.5 });
  assert.ok(l.laugh > 0.6);
  assert.ok(face({ browInnerUp: 0.8, jawOpen: 0.6 }).surprise > 0.6);
  assert.ok(face({ browInnerUp: 0.8 }).browRaise > 0.6);
  assert.ok(face({ mouthFrownLeft: 0.5, mouthFrownRight: 0.5 }).sad > 0.5);
  assert.ok(face({ browDownLeft: 0.6, browDownRight: 0.6 }).angry > 0.5);
  assert.ok(face({ mouthPucker: 0.8 }).kiss > 0.7);
  assert.ok(face({ jawOpen: 0.3, mouthRollLower: 0.6 }).tongue > 0.5, "tongue out is a best guess");
});

test("expressions fire once while held, careful by default, and a laugh is level 2", () => {
  const t = new FaceTracker(0.25);
  assert.deepEqual(feed(t, face({ mouthSmileLeft: 0.8, mouthSmileRight: 0.8 }), 0, 1500), ["smile"]);
  assert.deepEqual(feed(t, face(), 1500, 500), []);
  assert.deepEqual(feed(t, face({ mouthSmileLeft: 0.85, mouthSmileRight: 0.85, jawOpen: 0.55 }), 2000, 1500), ["laugh2"]);
  assert.deepEqual(feed(t, face(), 3500, 300), []);
  const brief = new FaceTracker(0.25);
  assert.deepEqual(feed(brief, face({ mouthSmileLeft: 0.8, mouthSmileRight: 0.8 }), 0, 300), [], "a flash of a smile isn't enough when careful");
  const quick = new FaceTracker(1);
  assert.deepEqual(feed(quick, face({ mouthSmileLeft: 0.8, mouthSmileRight: 0.8 }), 0, 400), ["smile"]);
  assert.ok(need("smile", 0) > need("smile", 1), "careful needs a clearer face");
});

test("surprise, sad, angry, kiss, tongue, eyebrows, yawn, tired", () => {
  const one = (o, ms = 1500) => feed(new FaceTracker(0.25), face(o), 0, ms);
  assert.ok(one({ browInnerUp: 0.8, jawOpen: 0.6 }).includes("surprise"));
  assert.deepEqual(one({ mouthFrownLeft: 0.5, mouthFrownRight: 0.5 }), ["sad"]);
  assert.deepEqual(one({ browDownLeft: 0.7, browDownRight: 0.7 }), ["angry"]);
  assert.deepEqual(one({ mouthPucker: 0.8 }), ["kiss"]);
  assert.deepEqual(one({ browInnerUp: 0.8 }), ["browRaise"]);
  assert.ok(one({ jawOpen: 0.3, mouthRollLower: 0.6 }).includes("tongue"));
  assert.ok(one({ jawOpen: 0.9, eyeBlinkLeft: 0.4, eyeBlinkRight: 0.4 }, 2000).includes("yawn"));
  assert.ok(one({ eyeBlinkLeft: 0.5, eyeBlinkRight: 0.5 }, 5000).includes("tired"));
});

test("blinks are counted, a wink is one eye, eyes closed is a long blink", () => {
  const t = new FaceTracker(0.25);
  const open = face();
  const closed = face({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 });
  const wink = face({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.1 });
  let r = t.update({ scores: open, head: null, covered: false }, 0);
  t.update({ scores: closed, head: null, covered: false }, 100);
  r = t.update({ scores: open, head: null, covered: false }, 250);
  assert.equal(r.blink, true);
  assert.equal(t.blinks, 1);
  t.update({ scores: wink, head: null, covered: false }, 400);
  t.update({ scores: wink, head: null, covered: false }, 500);
  r = t.update({ scores: open, head: null, covered: false }, 650);
  assert.equal(r.wink, true);
  assert.deepEqual(r.fired.map((f) => f.e), ["wink"]);
  assert.equal(t.winks, 1);
  assert.ok(feed(t, closed, 1000, 2200).includes("eyesClosed"));
  assert.equal(t.blinks, 1, "a long close isn't a blink");
});

test("covering your face: hands over where the face was", () => {
  const box = { x: 0.4, y: 0.3, w: 0.2, h: 0.25 };
  const h = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.42 }));
  assert.equal(covering(box, [h]), true);
  assert.equal(covering(box, [Array.from({ length: 21 }, () => ({ x: 0.9, y: 0.9 }))]), false);
  assert.equal(covering(null, [h]), false);
  const t = new FaceTracker(0.25);
  assert.deepEqual(feed(t, null, 0, 1000, null, true), ["cover"]);
  const b = boxOf([{ x: 0.2, y: 0.3 }, { x: 0.4, y: 0.6 }]);
  assert.ok(Math.abs(b.w - 0.2) < 1e-9 && Math.abs(b.h - 0.3) < 1e-9 && b.x === 0.2);
});

test("unsure: an expression just under its threshold for 1.5 s", () => {
  const t = new FaceTracker(0.25);
  const thr = need("smile", 0.25);
  let unsure = null;
  for (let at = 0; at <= 2000; at += 100) unsure = t.update({ scores: face({ mouthSmileLeft: thr * 0.9, mouthSmileRight: thr * 0.9 }), head: null, covered: false }, at).unsure ?? unsure;
  assert.equal(unsure, "smile");
});

// ---------- head moves ----------

/** Face mesh points with the nose moved: dx > 0 toward the picture's right, dy > 0 down. */
function mesh(dx = 0, dy = 0) {
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  p[234] = { x: 0.4, y: 0.5 };
  p[454] = { x: 0.6, y: 0.5 };
  p[10] = { x: 0.5, y: 0.35 };
  p[152] = { x: 0.5, y: 0.65 };
  p[1] = { x: 0.5 + dx, y: 0.5 + dy };
  return p;
}

test("head direction: turning to your right moves the nose to the picture's left", () => {
  assert.ok(headFrom(mesh(-0.04, 0)).yaw > 0.15);
  assert.ok(headFrom(mesh(0.04, 0)).yaw < -0.15);
  assert.ok(headFrom(mesh(0, -0.04)).pitch > 0.1, "nose up = looking up");
  assert.equal(headFrom(null), null);
  assert.deepEqual(swings([0, 1, 0, 1, 0], 0.5), { turns: 3, range: 1 });
});

/** Feeds head positions every 100 ms; returns the moves. */
function heads(t, f, from, ms) {
  const out = [];
  for (let at = from; at < from + ms; at += 100) out.push(...t.update(headFrom(mesh(...f(at - from))), at));
  return out;
}

test("nod, shake, looks and a bob", () => {
  const t = new HeadTracker(0.25);
  heads(t, () => [0, 0], 0, 1000);
  assert.deepEqual(heads(t, (at) => [0, 0.03 * Math.sin((at / 1000) * 2 * Math.PI * 2.5)], 1000, 1300), ["nod"]);
  heads(t, () => [0, 0], 3000, 1500);
  assert.deepEqual(heads(t, (at) => [0.03 * Math.sin((at / 1000) * 2 * Math.PI * 2.5), 0], 5000, 1300), ["shake"]);
  heads(t, () => [0, 0], 7000, 1500);
  assert.deepEqual(heads(t, () => [-0.05, 0], 9000, 900), ["lookRight"]);
  heads(t, () => [0, 0], 10000, 1500);
  assert.deepEqual(heads(t, () => [0.05, 0], 12000, 900), ["lookLeft"]);
  const away = new HeadTracker(0.25);
  heads(away, () => [0, 0], 0, 1000);
  heads(away, () => [0.08, 0], 1000, 2000);
  assert.equal(away.away, true, "turned far for 1.5 s is looking away");
  const bob = new HeadTracker(0.25);
  heads(bob, () => [0, 0], 0, 1500);
  const moves = heads(bob, (at) => [0, 0.008 * Math.sin((at / 1000) * 2 * Math.PI * 1.5)], 1500, 5000);
  assert.ok(moves.includes("bob"), moves.join());
});
