// Camera Part 4b: maximum-smart, self-improving tracking without a camera. The tiny network beats the nearest match
// on a noisy set (or the picker skips it), active learning asks only when unsure and within its cap, agreement makes
// auto-labels, augmentation keeps labels valid, and the safe self-improve loop keeps only what is better, watches live
// accuracy and rolls back. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeMlp, predictMlp, rng, gauss, trainMlp } from "../../src/lib/camera/track/mlp.ts";
import { combine, mlpUsed, pickOwners } from "../../src/lib/camera/track/picker.ts";
import { agreement, answerOf, asked, DEFAULT_ASK, gate, newAskState, questionFor } from "../../src/lib/camera/track/active.ts";
import { augmentFeat, augmentHand, augmentSet, augmentStroke, mirrorOk } from "../../src/lib/camera/track/augment.ts";
import { better, decodeHistory, emptyHistory, heldOut, liveVersion, MAX_VERSIONS, noteLive, promote, pushVersion, rollback, shouldRollback, startVersion } from "../../src/lib/camera/track/improve.ts";
import { improvePass } from "../../src/lib/camera/track/improveRun.ts";
import { DEFAULT_KNN, Knn } from "../../src/lib/camera/track/knn.ts";
import { features } from "../../src/lib/camera/track/handFeat.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";
import { addHand, DEFAULT_TUNED, emptyProfile } from "../../src/lib/camera/track/profile.ts";
import { flatOf, makeCloud } from "../../src/lib/camera/track/dollarQ.ts";

/** 12 numbers: the class shows in the first four, the other eight are loud noise (a dim camera, a moving hand). */
function noisySet(n, seed) {
  const rnd = rng(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = i % 4;
    const f = [0, 1, 2, 3].map((j) => (j === c ? 0.7 : 0.3) + gauss(rnd) * 0.08);
    for (let j = 4; j < 12; j++) f.push(rnd());
    out.push({ f, l: `c${c}` });
  }
  return out;
}

test("tiny network: trains in plain TS, deterministic, beats the nearest match on a noisy set", () => {
  const train = noisySet(160, 1);
  const testSet = noisySet(80, 2);
  const m = trainMlp(train.map((e) => e.f), train.map((e) => e.l), { seed: 3 });
  const m2 = trainMlp(train.map((e) => e.f), train.map((e) => e.l), { seed: 3 });
  assert.ok(m);
  assert.deepEqual(m, m2, "same examples, same network");
  const knn = new Knn(train, DEFAULT_KNN);
  const accM = testSet.filter((t) => predictMlp(m, t.f).label === t.l).length / testSet.length;
  const accK = testSet.filter((t) => knn.classify(t.f).label === t.l).length / testSet.length;
  console.log("noisy set: network", accM.toFixed(3), "vs nearest match", accK.toFixed(3));
  assert.ok(accM >= accK + 0.05, `network ${accM} vs knn ${accK}`);
  assert.ok(accM >= 0.9);
  // Small when saved, and a damaged copy is refused.
  assert.ok(JSON.stringify(m).length < 8000);
  assert.deepEqual(decodeMlp(JSON.parse(JSON.stringify(m))), m);
  assert.equal(decodeMlp({ ...m, w1: m.w1.slice(1) }), null);
  assert.equal(decodeMlp({ ...m, labels: ["one"] }), null);
  assert.equal(trainMlp([[0], [1]], ["a", "b"]), null, "too few examples");
});

test("picker: the network owns the classes it reads better; a bad network is skipped", () => {
  const train = noisySet(160, 1);
  const testSet = noisySet(80, 4);
  const knn = new Knn(train, DEFAULT_KNN);
  const k = (f) => knn.classify(f);
  const m = trainMlp(train.map((e) => e.f), train.map((e) => e.l), { seed: 3 });
  const good = pickOwners(testSet, k, (f) => predictMlp(m, f));
  assert.ok(mlpUsed(good));
  assert.ok(good.acc.both >= good.acc.knn);
  // A network trained on shuffled labels: worse than the nearest match on a clean set, so it owns nothing.
  const clean = train.map((e) => ({ f: e.f.map((v, i) => (i < 4 ? v : 0.5)), l: e.l }));
  const cleanTest = testSet.map((e) => ({ f: e.f.map((v, i) => (i < 4 ? v : 0.5)), l: e.l }));
  const knn2 = new Knn(clean, DEFAULT_KNN);
  const r = rng(9);
  const bad = trainMlp(clean.map((e) => e.f), clean.map(() => `c${Math.floor(r() * 4)}`), { seed: 5 });
  const skip = pickOwners(cleanTest, (f) => knn2.classify(f), (f) => predictMlp(bad, f));
  assert.equal(mlpUsed(skip), false);
  assert.equal(skip.acc.both, skip.acc.knn);
  // combine: agreement, ownership, and no network = the nearest match.
  const p = { owners: { a: "knn", b: "mlp" }, knn: {}, mlp: {}, acc: { knn: 0, mlp: 0, both: 0 } };
  assert.equal(combine({ label: "a", conf: 0.5, margin: 0.1 }, { label: "a", conf: 0.9, margin: 0.8 }, p).conf, 0.9);
  assert.equal(combine({ label: "c", conf: 0.9, margin: 0.5 }, { label: "b", conf: 0.6, margin: 0.2 }, { ...p, owners: { c: "mlp", b: "mlp" } }).label, "b");
  assert.equal(combine({ label: "a", conf: 0.9, margin: 0.5 }, null, p).label, "a");
});

test("active learning: asks only when unsure, within the cap and gap; the rest goes to the teacher", () => {
  const s = { ...DEFAULT_ASK, perSession: 2, gapS: 60 };
  let st = newAskState();
  const sure = { label: "3", conf: 0.95, margin: 0.8 };
  const unsureR = { label: "3", conf: 0.45, margin: 0.05 };
  assert.equal(gate(st, sure, {}, s, 1000), "skip");
  assert.equal(gate(st, { ...unsureR, predicted: true }, {}, s, 1000), "skip");
  assert.equal(gate(st, { ...unsureR, speed: 3 }, {}, s, 1000), "skip", "fast moves are not asked about");
  assert.equal(gate(st, unsureR, { talking: true }, s, 100_000), "teacher");
  assert.equal(gate(st, unsureR, { timed: true }, s, 100_000), "teacher");
  assert.equal(gate(st, unsureR, {}, s, 100_000), "ask");
  st = asked(st, { kind: "count", label: "3", f: [], at: 100_000 });
  assert.equal(st.pending.question, "Was that a 3?");
  assert.equal(questionFor("sign", "peace"), "Was that a peace sign?");
  st = { ...st, pending: null };
  assert.equal(gate(st, unsureR, {}, s, 130_000), "teacher", "too soon after the last question");
  assert.equal(gate(st, unsureR, {}, s, 170_000), "ask");
  st = { ...asked(st, { kind: "count", label: "2", f: [], at: 170_000 }), pending: null };
  assert.equal(st.asked, 2);
  assert.equal(gate(st, unsureR, {}, s, 999_000), "teacher", "the cap per session");
  // Answers.
  const p = { kind: "count", label: "3", f: [], at: 0, question: "" };
  assert.deepEqual(answerOf("yes", p), { label: "3" });
  assert.deepEqual(answerOf("no, it was four", p), { label: "4" });
  assert.deepEqual(answerOf("nope", p), { label: null });
  assert.equal(answerOf("open notes", p), null);
  assert.deepEqual(answerOf("no that was a thumbs up", { ...p, kind: "sign", label: "fist" }), { label: "thumbsUp" });
});

test("agreement auto-labels: every reader agrees, held a second, still, wrist matches", () => {
  const e = { knn: "peace", mlp: "peace", model: "peace", held: "peace", heldMs: 1200, still: true, wristOk: true };
  assert.equal(agreement(e), "peace");
  assert.equal(agreement({ ...e, heldMs: 600 }), null, "held under a second");
  assert.equal(agreement({ ...e, still: false }), null, "moving");
  assert.equal(agreement({ ...e, wristOk: false }), null, "the body's wrist is elsewhere");
  assert.equal(agreement({ ...e, mlp: "three", model: null }), null, "only two agree");
  assert.equal(agreement({ ...e, model: null, wristOk: null }), "peace", "three agree, no pose model");
  assert.equal(agreement({ ...e, held: "other" }), null);
});

test("augmentation: hand variations keep the shape numbers, mirroring is valid for signs, drawings mirror only when the same", () => {
  const rnd = seeded(3);
  const h = synthHand({ curl: [0.05, 0.05, 0.95, 0.95], thumb: "tucked", aspect: 16 / 9, rnd: seeded(1) });
  const f0 = features(h.image, null, 16 / 9);
  for (let i = 0; i < 5; i++) {
    const a = augmentHand(h.image, rnd, { roll: 0.2, scale: 0.1, jitter: 0 }, i % 2 === 1, 16 / 9);
    const f = features(a, null, 16 / 9);
    const d = Math.max(...f.slice(0, 11).map((v, j) => Math.abs(v - f0[j])));
    assert.ok(d < 0.05, `turned / resized / mirrored hand keeps its shape (${d})`);
  }
  const fa = augmentFeat(f0, rnd);
  assert.equal(fa.length, f0.length);
  assert.ok(fa.every((v, i) => (i === 11 ? v >= -1 && v <= 1 : v >= 0 && v <= 1)));
  const set = augmentSet([{ f: f0, l: "peace", w: 1 }], 3, rnd);
  assert.equal(set.length, 4);
  assert.ok(set.slice(1).every((e) => e.l === "peace" && e.w === 0.5));
  assert.equal(mirrorOk("peace", "hand"), true);
  assert.equal(mirrorOk("swipeLeft", "hand"), false);
  assert.equal(mirrorOk("circle", "stroke"), true);
  assert.equal(mirrorOk("2", "stroke"), false);
  assert.equal(mirrorOk("b", "stroke"), false);
  // A "2" with no turn, stretch or jitter comes back unchanged (never mirrored).
  const two = flatOf(makeCloud("2", [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }, { x: 1, y: 1 }]]));
  for (let i = 0; i < 6; i++) {
    const back = augmentStroke(two, "2", seeded(i), { roll: 0, scale: 0, jitter: 0 });
    assert.ok(back.every((v, j) => Math.abs(v - two[j]) < 0.01));
  }
  assert.equal(augmentStroke(two, "circle", rnd).length, 64);
});

test("held-out set: stable per example and has every label with 3+ examples", () => {
  const list = Array.from({ length: 60 }, (_, i) => ({ l: `l${i % 6}`, t: 1000 + i }));
  const a = heldOut(list);
  const b = heldOut([...list].reverse());
  assert.deepEqual(new Set(a.test.map((e) => e.t)), new Set(b.test.map((e) => e.t)));
  for (let k = 0; k < 6; k++) assert.ok(a.test.some((e) => e.l === `l${k}`) && a.train.some((e) => e.l === `l${k}`));
  assert.equal(a.train.length + a.test.length, 60);
  const more = heldOut([...list, { l: "l0", t: 5000 }]);
  assert.ok(a.test.every((e) => more.test.some((x) => x.t === e.t)), "adding an example never moves the others");
});

test("keep only if better, live monitor, automatic rollback and version history", () => {
  assert.equal(better(-1, 0.5), true);
  assert.equal(better(0.8, 0.8), false, "a tie keeps what runs now");
  assert.equal(better(0.8, 0.7), false);
  const v0 = startVersion();
  const cand = { ...startVersion(10), why: "improve", score: { signs: 0.9, counts: 0.6, pen: -1, strokes: 0.5, tuned: 0.7 }, pen: null };
  const { version: v1, decisions } = promote({ ...v0, score: { signs: 0.8, counts: 0.7, pen: 0.9, strokes: -1, tuned: 0.7 } }, cand);
  assert.deepEqual(decisions.map((d) => [d.part, d.kept]), [["signs", true], ["counts", false], ["pen", false], ["strokes", true], ["tuned", false]]);
  assert.equal(v1.score.counts, 0.7);
  assert.equal(v1.score.signs, 0.9);
  // Rollback demo: version 1 ran well live (90%), version 2 drops to 60%: it rolls back to version 1.
  let h = pushVersion(emptyHistory(), { ...v1, id: 1 });
  for (let i = 0; i < 30; i++) h = { ...h, monitor: noteLive(h.monitor, i % 10 !== 0) };
  h = pushVersion(h, { ...v1, id: 2, t: 20 });
  assert.ok(Math.abs(h.monitor.base - 0.9) < 1e-9);
  for (let i = 0; i < 19; i++) h = { ...h, monitor: noteLive(h.monitor, i % 5 < 3) };
  assert.equal(shouldRollback(h.monitor), false, "waits for 20 live checks");
  h = { ...h, monitor: noteLive(h.monitor, false) };
  assert.equal(shouldRollback(h.monitor), true);
  const back = rollback(h, 30);
  assert.ok(back);
  assert.equal(liveVersion(back).why, "rollback");
  assert.equal(back.versions.find((v) => v.id === 2).bad, true);
  console.log("rollback demo: live", (h.monitor.ok / h.monitor.n).toFixed(2), "vs before", h.monitor.base.toFixed(2), "→ back to version 1 as version", back.live);
  assert.equal(rollback({ ...emptyHistory() }, 1), null, "nothing older to go back to");
  // History is capped and survives saving; damaged parts are dropped.
  let many = emptyHistory();
  for (let i = 1; i <= 12; i++) many = pushVersion(many, { ...v1, id: i });
  assert.equal(many.versions.length, MAX_VERSIONS);
  const round = decodeHistory(JSON.parse(JSON.stringify(many)));
  assert.equal(round.live, 12);
  assert.equal(round.versions.length, MAX_VERSIONS);
  assert.deepEqual(decodeHistory("junk"), emptyHistory());
});

test("one self-improve pass on a synthetic person: only better pieces are kept, deterministically", () => {
  const rnd = seeded(77);
  const U = 0.08;
  const D = 0.92;
  const hand = (curl, thumb) => {
    const h = synthHand({ curl, thumb, roll: (rnd() - 0.5) * 0.6, yaw: (rnd() - 0.5) * 0.6, scale: 0.15, aspect: 16 / 9, noise: 0.12, rnd });
    return features(h.image, h.world, 16 / 9);
  };
  let p = emptyProfile();
  let t = 1;
  for (let i = 0; i < 10; i++) {
    p = addHand(p, "signs", "peace", hand([U, U, 0.3, D], "tucked"), "cal", t++);
    p = addHand(p, "signs", "three", hand([U, U, U, D], "tucked"), "cal", t++);
    p = addHand(p, "signs", "palm", hand([0.3, 0.3, 0.3, 0.3], "side"), "cal", t++);
    p = addHand(p, "signs", "point", hand([U, D, D, D], "tucked"), "game", t++);
    p = addHand(p, "signs", "fist", hand([D, D, D, D], "side"), "game", t++);
  }
  const o = { now: 5000, mode: "point", tunedNow: DEFAULT_TUNED, euroNow: { minCutoff: 1.2, beta: 0.6 } };
  const a = improvePass(p, startVersion(), o);
  const b = improvePass(p, startVersion(), o);
  assert.deepEqual(a.version.score, b.version.score, "deterministic");
  for (const d of a.decisions) assert.equal(d.kept, better(d.before, d.after), d.part);
  console.log("self-improve pass:", a.decisions.map((d) => `${d.part} ${d.before.toFixed(2)}→${d.after.toFixed(2)}${d.kept ? " kept" : ""}`).join(", "));
  // A second pass from the promoted version never makes a kept piece worse.
  const c = improvePass(p, a.version, { ...o, now: 6000 });
  for (const d of c.decisions) if (d.kept) assert.ok(d.after > d.before);
  for (const k of Object.keys(a.version.score)) assert.ok(c.version.score[k] >= a.version.score[k] - 1e-9 || c.version.score[k] < 0, k);
});
