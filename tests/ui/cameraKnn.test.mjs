// Camera Part 4: the learned hand reader with synthetic hands at many angles (no camera, no model): signs and finger
// counts by nearest match on finger angles, the vote with hysteresis, the air pen's down / up gate.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { Brain } from "../../src/lib/camera/track/brain.ts";
import { features } from "../../src/lib/camera/track/handFeat.ts";
import { Knn, looAccuracy } from "../../src/lib/camera/track/knn.ts";
import { rollFor, seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";
import { Voter } from "../../src/lib/camera/track/vote.ts";
import { PenGate, penScore } from "../../src/lib/camera/track/penGate.ts";
import { CountTracker, handSign, SignTracker } from "../../src/lib/camera/signs.ts";

const U = 0.08;
const D = 0.92;
const SPECS = {
  fist: { curl: [D, D, D, D], thumb: "tucked" },
  palm: { curl: [U, U, U, U], thumb: "out" },
  peace: { curl: [U, U, D, D], thumb: "tucked" },
  three: { curl: [U, U, U, D], thumb: "tucked" },
  rockOn: { curl: [U, D, D, U], thumb: "tucked" },
  point: { curl: [U, D, D, D], thumb: "tucked" },
  ok: { curl: [0.45, U, U, U], thumb: "touch" },
  pinch: { curl: [0.45, D, D, D], thumb: "touch" },
  thumbsUp: { curl: [D, D, D, D], thumb: "out", up: -Math.PI / 2 },
  thumbsDown: { curl: [D, D, D, D], thumb: "out", up: Math.PI / 2 },
};

/** A hand making `sign` at a random angle, distance and place, a bit noisy (different seeds from the built-ins). */
export function randomHand(sign, rnd, opts = {}) {
  const s = SPECS[sign];
  const left = rnd() < 0.5;
  const r = (k) => (rnd() - 0.5) * 2 * k;
  const curl = s.curl.map((v) => Math.min(1, Math.max(0, v + r(0.15))));
  // Different hands: finger lengths ±15%, more jitter than the built-in examples.
  const prop = [1, 1, 1, 1, 1].map(() => 1 + r(0.15));
  const spec = { curl, thumb: s.thumb, roll: r(0.5), yaw: r(0.7), pitch: r(0.4), scale: 0.08 + rnd() * 0.17, cx: 0.25 + rnd() * 0.5, cy: 0.3 + rnd() * 0.4, aspect: 16 / 9, left, noise: opts.noise ?? 0.035, prop, rnd };
  if (s.up !== undefined) {
    spec.roll = rollFor(s.up, left) + r(0.3);
    spec.yaw = r(1.0);
  }
  return synthHand(spec);
}

test("signs: nearest match reads every sign at many angles, with and without world points", () => {
  const b = new Brain();
  const rnd = seeded(99);
  for (const useWorld of [true, false]) {
    let ok = 0;
    let n = 0;
    const miss = new Map();
    for (const sign of Object.keys(SPECS)) {
      for (let i = 0; i < 25; i++) {
        const h = randomHand(sign, rnd);
        const got = b.read(h.image, useWorld ? h.world : null, null, 16 / 9).sign;
        n++;
        if (got === sign) ok++;
        else miss.set(`${sign}→${got}`, (miss.get(`${sign}→${got}`) ?? 0) + 1);
      }
    }
    const acc = ok / n;
    console.log(`sign accuracy (${useWorld ? "world" : "picture"} points)`, (acc * 100).toFixed(1));
    assert.ok(acc >= (useWorld ? 0.95 : 0.9), `${useWorld ? "world" : "picture"} ${acc.toFixed(3)} ${JSON.stringify([...miss])}`);
  }
});

test("finger counts 0–5 at many angles", () => {
  const b = new Brain();
  const rnd = seeded(77);
  let ok = 0;
  let n = 0;
  const miss = new Map();
  for (let m = 0; m < 32; m++) {
    for (let i = 0; i < 4; i++) {
      const thumbOut = (m & 16) !== 0;
      const curl = [m & 1, m & 2, m & 4, m & 8].map((x) => (x ? U : D) + (rnd() - 0.5) * 0.15);
      const want = [m & 1, m & 2, m & 4, m & 8].filter(Boolean).length + (thumbOut ? 1 : 0);
      const prop = [1, 1, 1, 1, 1].map(() => 1 + (rnd() - 0.5) * 0.3);
      const h = synthHand({ curl, thumb: thumbOut ? "out" : "tucked", roll: (rnd() - 0.5) * 0.8, yaw: (rnd() - 0.5) * 1.0, pitch: (rnd() - 0.5) * 0.6, scale: 0.1 + rnd() * 0.12, aspect: 16 / 9, left: rnd() < 0.5, noise: 0.035, prop, rnd });
      const got = b.read(h.image, h.world, null, 16 / 9).count;
      n++;
      if (got === want) ok++;
      else miss.set(`${want}→${got}`, (miss.get(`${want}→${got}`) ?? 0) + 1);
    }
  }
  const acc = ok / n;
  console.log("count accuracy", (acc * 100).toFixed(1));
  assert.ok(acc >= 0.9, `${acc.toFixed(3)} ${JSON.stringify([...miss])}`);
});

test("your own examples win: an unusual peace sign is learned", () => {
  // This person's peace sign keeps the ring finger half up; the built-ins call it three.
  const rnd = seeded(5);
  const odd = () => synthHand({ curl: [U, U, 0.45, D], thumb: "tucked", roll: (rnd() - 0.5) * 0.4, scale: 0.15, aspect: 16 / 9, noise: 0.02, rnd });
  const before = new Brain();
  const mine = Array.from({ length: 6 }, () => {
    const h = odd();
    return { l: "peace", f: features(h.image, h.world, 16 / 9) };
  });
  const after = new Brain({ signs: mine, counts: [] });
  let b0 = 0;
  let b1 = 0;
  for (let i = 0; i < 20; i++) {
    const h = odd();
    if (before.read(h.image, h.world, null, 16 / 9).sign === "peace") b0++;
    if (after.read(h.image, h.world, null, 16 / 9).sign === "peace") b1++;
  }
  assert.ok(b1 >= 18 && b1 > b0, `before ${b0}/20, after ${b1}/20`);
  // A normal three still reads as three.
  const three = randomHand("three", rnd);
  assert.equal(after.read(three.image, three.world, null, 16 / 9).sign, "three");
});

test("the hand-sign model's answer is mixed in", () => {
  const b = new Brain();
  const rnd = seeded(8);
  // Between peace and three (the ring finger half up): the model's "Victory" tips it to peace.
  const vague = synthHand({ curl: [U, U, 0.5, D], thumb: "tucked", scale: 0.15, rnd });
  const alone = b.read(vague.image, vague.world, null);
  const mixed = b.read(vague.image, vague.world, { name: "Victory", score: 0.95 });
  assert.equal(mixed.sign, "peace", `alone ${alone.sign} ${alone.conf.toFixed(2)}`);
  const palm = randomHand("palm", rnd);
  assert.equal(b.read(palm.image, palm.world, { name: "Open_Palm", score: 0.9 }).sign, "palm");
});

test("knn: leave-one-out accuracy and the reject distance", () => {
  const ex = [{ l: "a", f: new Array(12).fill(0) }, { l: "a", f: new Array(12).fill(0.05) }, { l: "b", f: new Array(12).fill(1) }, { l: "b", f: new Array(12).fill(0.95) }];
  const k = new Knn(ex, { k: 1, reject: 0.3, wF: 1, wR: 1, wT: 1, wTouch: 1, wUp: 1, userBoost: 1 });
  assert.equal(looAccuracy(k, ex), 1);
  assert.equal(k.classify(new Array(12).fill(0.5)).label, "other");
});

test("vote: a sign needs most of the vote to start, less to stay, and one bad picture doesn't flip it", () => {
  const v = new Voter({ windowMs: 300, enter: 0.6, stay: 0.4, minMs: 200 });
  const fired = [];
  const seq = ["peace", "peace", "peace", "peace", "peace", "palm", "peace", "peace", "peace", "palm", "peace", "palm", "palm", "palm", "palm", "palm", "palm", "palm", "palm"];
  seq.forEach((s, i) => {
    const f = v.push(s, i * 33);
    if (f) fired.push(f);
  });
  assert.deepEqual(fired, ["peace", "palm"]);
  assert.equal(v.current, "palm");
});

test("sign tracker: flicker-proof with real-looking hands", () => {
  const t = new SignTracker(300);
  const rnd = seeded(12);
  const out = [];
  for (let i = 0; i < 30; i++) {
    // Every fifth picture is a bad reading (a fist).
    const h = randomHand(i % 5 === 4 ? "fist" : "peace", rnd).image;
    const s = t.update(h, i * 33);
    if (s) out.push(s);
  }
  assert.deepEqual(out, ["peace"]);
  assert.equal(t.current().sign, "peace");
  const c = new CountTracker(300);
  let got = null;
  for (let i = 0; i < 20; i++) got = c.update([randomHand("three", rnd).image, randomHand("peace", rnd).image], i * 33) ?? got;
  assert.equal(got, 5);
  assert.equal(handSign(randomHand("palm", rnd).image), "palm");
});

test("pen gate: index up puts the pen down; a one-picture wobble doesn't lift it; a pinch mode", () => {
  const rnd = seeded(21);
  const f = (sign) => {
    const h = randomHand(sign, rnd, { noise: 0.01 });
    return features(h.image, h.world, 16 / 9);
  };
  assert.ok(penScore(f("point"), "point") > 0.5);
  assert.ok(penScore(f("palm"), "point") < 0.3);
  assert.ok(penScore(f("peace"), "point") < 0.3);
  const g = new PenGate("point");
  const states = [];
  const seq = ["fist", "point", "point", "point", "point", "palm", "point", "point", "point", "fist", "fist", "fist", "fist", "fist", "fist", "fist"];
  seq.forEach((s, i) => states.push(g.update(f(s), i * 33)));
  assert.equal(states[0], false);
  assert.equal(states[4], true, "down after a short hold");
  assert.equal(states[5], true, "one wrong picture doesn't lift the pen");
  assert.equal(states[15], false, "a held fist lifts it");
  const p = new PenGate("pinch");
  const ps = [];
  for (let i = 0; i < 8; i++) ps.push(p.update(f(i < 4 ? "palm" : "pinch"), i * 33));
  assert.equal(ps[2], false);
  assert.equal(ps[7], true);
});

test("rock paper scissors: the throw is what the hand settles on, not the pumping fist", async () => {
  const { ThrowReader } = await import("../../src/lib/camera/games/rps.ts");
  // Pumping a fist (moving fast), then opening to paper and holding still.
  const r = new ThrowReader({ stillMs: 150, need: 0.7 });
  let early = null;
  for (let i = 0; i < 25 && !early; i++) {
    const t = 2000 + i * 33;
    const moving = i < 6;
    r.push(t, moving ? "rock" : i < 8 ? null : "paper", 0.8, moving ? 6 : 0.5);
    early = r.early(t);
  }
  assert.equal(early, "paper");
  // A real rock: still fist all along.
  const k = new ThrowReader();
  let e2 = null;
  for (let i = 0; i < 10 && !e2; i++) {
    k.push(2000 + i * 33, "rock", 0.9, 0.3);
    e2 = k.early(2000 + i * 33);
  }
  assert.equal(e2, "rock");
  // No still moment: the end-of-window vote leans on the later pictures.
  const m = new ThrowReader();
  for (let i = 0; i < 20; i++) m.push(2000 + i * 33, i < 8 ? "rock" : "scissors", 0.8, 4);
  assert.equal(m.final(), "scissors");
  assert.equal(new ThrowReader().final(), null);
});
