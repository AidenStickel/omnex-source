// Calibration and tracking limits fixes 1–8 (docs/tracking-guide section 9, "Known limits"; spec
// docs/superpowers/specs/2026-12-26-calibration.md "Calibration limits fixes"): varied, protected example pools;
// swipes and waves learned from their paths; gestures kept responsive while voice is busy; unclear calibration
// pictures held back, rollback restoring examples; Run alone never empty and setups sharing what you confirm; head
// moves with their own sensitivity; drift for every chapter; the backlight check. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { capDiverse, isProtected, thin } from "../../src/lib/camera/track/diverse.ts";
import { addHand, decodeProfile, emptyProfile, encodeProfile, LIMITS, rollbackExamples, shareInto } from "../../src/lib/camera/track/profile.ts";
import { condTag, fitsHold, fitsLabel } from "../../src/lib/camera/track/labelCheck.ts";
import { decodeLearned, GestureTracker, NO_LEARNED } from "../../src/lib/camera/gestures.ts";
import { learnGestures, replayPath } from "../../src/lib/camera/calib/gestureLearn.ts";
import { applyGame, applyHands, applyHead, applyMixed } from "../../src/lib/camera/calib/apply.ts";
import { cameraTool, driftSignals, SECTIONS, STEPS } from "../../src/lib/camera/calib/steps.ts";
import { visionRate, DEFAULT_CAMERA } from "../../src/lib/camera/settings.ts";
import { everydayExtras, needsRecheck, regionLuma, sceneCheck, TIPS } from "../../src/lib/camera/track/scene.ts";
import { emptyHistory, pushVersion, rollback, rollbackSpan, startVersion } from "../../src/lib/camera/track/improve.ts";
import { planFor } from "../../src/lib/calibrate/progress.ts";
import { refreshReasons } from "../../src/lib/calibrate/remind.ts";
import { decodePlus } from "../../src/lib/camera/plus.ts";
import { FaceTracker } from "../../src/lib/camera/face.ts";

const F = (a, b = 0) => [a, b, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const ex = (l, f, s, t, extra = {}) => ({ l, f, s, t, ...extra });
const DAY = 86_400_000;

// ---------- fix 1 ----------
test("fix 1: calibration takes are protected from everyday examples, and each pool keeps variety", () => {
  let p = emptyProfile();
  // A careful calibration: 20 near, 6 far, 6 side takes of an open hand.
  let t = 1;
  for (let i = 0; i < 20; i++) p = addHand(p, "signs", "palm", F(0.5 + i * 0.001), "cal", t++);
  for (let i = 0; i < 6; i++) p = addHand(p, "signs", "palm", F(0.1, 0.4 + i * 0.01), "cal", t++, { g: "far" });
  for (let i = 0; i < 6; i++) p = addHand(p, "signs", "palm", F(0.9, -0.4 - i * 0.01), "cal", t++, { g: "side" });
  // Then weeks of everyday auto-labels and signs that worked.
  for (let i = 0; i < 300; i++) p = addHand(p, "signs", "palm", F(0.5 + (i % 50) * 0.002, 0.05), i % 2 ? "auto" : "sign", t++);
  const cal = p.signs.filter((e) => e.s === "cal");
  assert.equal(cal.length, 32, "every calibration take is still there");
  assert.equal(p.signs.filter((e) => !isProtected(e)).length, LIMITS.everyPerLabel, "everyday examples share their own pool");
  assert.ok(cal.filter((e) => e.g === "far").length === 6 && cal.filter((e) => e.g === "side").length === 6);
  // A full protected pool drops the most redundant, never a condition below its slots.
  const pool = [...Array.from({ length: 90 }, (_, i) => ex("palm", F(0.5 + i * 1e-4), "cal", i)), ...Array.from({ length: 6 }, (_, i) => ex("palm", F(0.9, i * 0.1), "cal", 200 + i, { g: "far" }))];
  const kept = thin(pool, 30, (e) => e.f, { minTag: 4, halfDays: 90, now: 300 });
  assert.equal(kept.length, 30);
  assert.equal(kept.filter((e) => e.g === "far").length, 6, "the varied far takes all stay");
  // Old profiles (no tags) still load; tags and shared marks survive a round trip; junk tags are dropped.
  const old = decodeProfile(JSON.stringify({ v: 1, signs: [{ l: "fist", f: F(0.2), s: "cal", t: 5 }, { l: "fist", f: F(0.3), s: "cal", t: 6, g: "BAD TAG!" }] }));
  assert.equal(old.signs.length, 2);
  assert.equal(old.signs[1].g, undefined);
  const round = decodeProfile(encodeProfile(addHand(emptyProfile(), "signs", "ok", F(0.4), "cal", 9, { g: "far,stand", x: 1 })));
  assert.deepEqual([round.signs[0].g, round.signs[0].x], ["far,stand", 1]);
});

test("fix 1: the raised caps fit the 1.5 MB budget and over the budget everyday examples go before calibration", () => {
  const rnd = (() => {
    let a = 7;
    return () => ((a = (Math.imul(a, 1103515245) + 12345) >>> 0) / 4294967296);
  })();
  const hand = () => Array.from({ length: 12 }, () => Math.round(rnd() * 1000) / 1000);
  const signs = [];
  const counts = [];
  let t = 1_700_000_000_000;
  for (const l of ["palm", "fist", "point", "peace", "three", "thumbsUp", "thumbsDown", "ok", "rockOn", "pinch"]) for (let i = 0; i < LIMITS.perLabel; i++) signs.push(ex(l, hand(), i < LIMITS.protPerLabel ? "cal" : "game", t++, { g: "far,stand" }));
  for (const l of ["0", "1", "2", "3", "4", "5"]) for (let i = 0; i < LIMITS.perLabel; i++) counts.push(ex(l, hand(), i < LIMITS.protPerLabel ? "cal" : "game", t++));
  const strokes = [];
  for (let k = 0; k < 64; k++) for (let i = 0; i < LIMITS.strokesPerLabel; i++) strokes.push({ l: `L${k}`, p: Array.from({ length: 64 }, () => Math.round(rnd() * 2000 - 1000) / 1000), c: 3, s: i < LIMITS.strokesProt ? "cal" : "game", t: t++ });
  const p = { ...emptyProfile(), signs, counts, strokes };
  const text = encodeProfile(p);
  assert.ok(text.length <= LIMITS.bytes, `${text.length} bytes`);
  assert.equal(decodeProfile(text).signs.length, 10 * LIMITS.perLabel, "nothing trimmed at full caps");
  // Way over budget (huge raw paths): raw goes first, then everyday examples, calibration last.
  const big = { ...p, raw: Array.from({ length: 60 }, (_, i) => ({ l: "A", r: [new Array(1200).fill(0.123456)], t: i })) };
  const d = decodeProfile(encodeProfile(big));
  assert.equal(d.signs.filter((e) => e.s === "cal").length, 10 * LIMITS.protPerLabel);
});

// ---------- fix 4 ----------
test("fix 4: a picture nearer to another sign's examples is held back; flagged holds learn only clear pictures", async () => {
  const mine = [...[0.1, 0.12, 0.14].map((a) => ({ l: "fist", f: F(a) })), ...[0.9, 0.88, 0.86].map((a) => ({ l: "palm", f: F(a) }))];
  assert.equal(fitsLabel(F(0.85), "palm", mine), true);
  assert.equal(fitsLabel(F(0.15), "palm", mine), false, "a fist shown during the open-hand step");
  assert.equal(fitsLabel(F(0.5), "peace", mine), null, "too few of your own peace examples to tell");
  assert.equal(fitsHold(F(0.15), "palm", 5, mine, []), false);
  const learned = [];
  const deps = {
    learnHand: (s, c, f, tag) => learned.push([s, f[0], tag ?? ""]),
    read: (f) => ({ sign: f[0] > 0.5 ? "palm" : "fist", count: f[0] > 0.5 ? 5 : 0 }),
    improve: async () => ({ decisions: [] }),
    fits: (f, sign, count) => fitsHold(f, sign, count, mine, []),
  };
  const smp = (value) => ({ at: 1, ok: true, value });
  const r = await applyHands({ section: "reach", profile: "me", meta: null, fresh: {
    "reach.palmFar": [smp({ k: "hand", sign: "palm", count: 5, f: [F(0.87), F(0.15)] })],
    "hands.peace": [smp({ k: "hand", sign: "peace", count: 2, flagged: true, f: [F(0.4), F(0.6)] })],
  }, all: {} }, deps);
  assert.deepEqual(learned, [["palm", 0.87, "far"]], "the far tag goes with it; the stray fist and the unread flagged peace stay out");
  assert.equal(r.improvements.find((i) => i.label === "Held back").after, 3);
});

test("fix 4 and 13: game checks learn only rounds read right, and the blind test learns nothing", async () => {
  const learned = [];
  const deps = { learnHand: (s) => learned.push(s) };
  const rounds = { k: "game", rounds: [{ want: "fist", said: "fist", f: [F(0.1)] }, { want: "palm", said: "fist", f: [F(0.2)] }] };
  await applyGame({ section: "hands", profile: "me", meta: null, fresh: { "x.rps": [{ at: 1, value: rounds }] }, all: {} }, deps);
  assert.deepEqual(learned, ["fist"], "the misread round may show something else");
  const v = await applyGame({ section: "verify", profile: "me", meta: null, fresh: { "verify.rps": [{ at: 1, value: rounds }] }, all: {} }, deps);
  assert.deepEqual(learned, ["fist"], "the blind test's rounds are never learned");
  assert.match(v.improvements[0].note, /nothing here is learned/);
});

test("fix 4: a rollback takes back what the bad version learned from (corrections stay)", () => {
  const p = { ...emptyProfile(), signs: [ex("palm", F(0.9), "cal", 10), ex("palm", F(0.8), "cal", 150), ex("fist", F(0.1), "fix", 160), ex("palm", F(0.7), "game", 250), ex("palm", F(0.6), "auto", 260)], counts: [ex("3", F(0.3), "ask", 155)], strokes: [{ l: "A", p: new Array(64).fill(0), c: 1, s: "cal", t: 120 }] };
  const r = rollbackExamples(p, 100, 200);
  assert.deepEqual(r.signs.map((e) => e.t), [10, 160, 250], "the calibration take in the bad version's span and the bad reader's auto-label go");
  assert.equal(r.counts.length, 1);
  assert.equal(r.strokes.length, 0);
  let h = pushVersion(emptyHistory(), { ...startVersion(100), id: 1, why: "improve" });
  h = pushVersion(h, { ...startVersion(200), id: 2, why: "improve" });
  assert.deepEqual(rollbackSpan(h), { since: 100, until: 200 });
  const back = rollback(h, 300);
  assert.equal(back.versions.at(-1).at, 100, "the rolled-back copy remembers when its examples were taken");
  assert.equal(rollbackSpan(emptyHistory()), null);
});

// ---------- fix 2 ----------
const path = (fn, ms, code = 1, size = 0.12, step = 66) => {
  const out = [];
  for (let t = 0; t <= ms; t += step) {
    const [x, y] = fn(t);
    out.push(x, y, t, code, size);
  }
  return out;
};
const shortSwipe = (dir = -1) => path((t) => [0.6 + dir * 0.17 * Math.min(1, t / 380), 0.5], 700);
const myWave = () => path((t) => [0.5 + 0.04 * Math.sin((t / 1000) * 2 * Math.PI * 2.2), 0.5], 1600);

test("fix 2: the gesture reader takes your learned swipe distance and time, scaled by hand size", () => {
  const sens = () => 0.3;
  const s = { id: "swipe", path: shortSwipe() };
  assert.equal(replayPath(s, NO_LEARNED, sens).hit, false, "17% of the picture is too short by default (22% needed)");
  assert.equal(replayPath(s, { swipeK: 0.7, swipeMs: 450, waveTurns: 0, palmRef: 0 }, sens).hit, true);
  // Sitting farther (a hand half the calibrated size) needs a shorter swipe.
  assert.equal(replayPath(s, { swipeK: 1, swipeMs: 450, waveTurns: 0, palmRef: 0.24 }, sens).hit, true);
  // Easy (Part 6 per-gesture sensitivity) still counts on top.
  assert.equal(replayPath(s, NO_LEARNED, () => 0.85).hit, true);
  const g = new GestureTracker(0.3);
  g.learned = decodeLearned(JSON.stringify({ swipeK: 9, swipeMs: 50, waveTurns: 7, palmRef: -1 }));
  assert.deepEqual(g.learned, { swipeK: 1.5, swipeMs: 300, waveTurns: 0, palmRef: 0 }, "stored values are clamped");
  assert.equal(decodeLearned("not json"), NO_LEARNED);
});

test("fix 2: calibration learns your swipes and waves from their paths, with no false swipes", async () => {
  const samples = [{ id: "swipe", path: shortSwipe(-1) }, { id: "swipe", path: shortSwipe(1) }, { id: "wave", path: myWave() }, { id: "wave", path: myWave() }];
  const r = learnGestures(samples, NO_LEARNED, () => 0.3);
  assert.ok(r.changed);
  assert.ok(r.learned.swipeK < 1, `swipe distance ${r.learned.swipeK}`);
  assert.ok(r.after > r.before, `${r.before} → ${r.after}`);
  for (const w of samples.filter((s) => s.id === "wave")) assert.equal(replayPath(w, r.learned, () => 0.3).wrong, false, "a wave is never read as a swipe");
  // Already reading everything: nothing changes.
  assert.equal(learnGestures(samples, r.learned, () => 0.3).changed, false);
  // Through the chapter's apply: saved, reported.
  let saved = null;
  const out = await applyHands({ section: "angles", profile: "me", meta: null, all: {}, fresh: Object.fromEntries(samples.map((s, i) => [`angles.g${i}`, [{ at: 1, ok: false, value: { k: "gesture", id: s.id, fired: false, path: s.path } }]])) }, {
    learnHand: () => {}, read: () => ({ sign: "palm", count: 5 }), improve: async () => null,
    gestureLearned: () => NO_LEARNED, setGestureLearned: async (g) => void (saved = g), gestureSens: () => 0.3,
  });
  assert.ok(saved && saved.swipeK < 1);
  const line = out.improvements.find((i) => i.label === "Swipes and waves caught");
  assert.ok(line.after > line.before);
  assert.match(line.note, /swipe distance/);
});

// ---------- fix 3 ----------
test("fix 3: everyday gestures keep several checks a second while voice is busy, and get the extras when there is time", () => {
  const s = { ...DEFAULT_CAMERA, gpu: "voice" };
  assert.equal(visionRate(s, { gestures: true, voiceBusy: true, pageOpen: false, busyGestures: 5 }), 5);
  assert.equal(visionRate(s, { gestures: false, voiceBusy: true, pageOpen: false, busyGestures: 5 }), 1, "presence alone still slows down");
  const base = { game: false, gestures: true, voiceBusy: false, on: true, tickMs: 30, budgetMs: 60, signModel: true };
  assert.deepEqual(everydayExtras(base), { recheck: true, signModel: true });
  assert.deepEqual(everydayExtras({ ...base, tickMs: 90 }), { recheck: false, signModel: false }, "only when the processor has time");
  assert.deepEqual(everydayExtras({ ...base, voiceBusy: true }), { recheck: false, signModel: false });
  assert.deepEqual(everydayExtras({ ...base, signModel: false }), { recheck: true, signModel: false });
  assert.equal(everydayExtras({ ...base, game: true }).recheck, false, "games have their own");
  const o = { crop: "auto", conf: 0.9, every: 3, everyday: true };
  assert.equal(needsRecheck({ ...o, palm: 0.08, frame: 3 }), true, "a small hand, every 3rd check");
  assert.equal(needsRecheck({ ...o, palm: 0.08, frame: 4 }), false);
  assert.equal(needsRecheck({ ...o, palm: 0.2, frame: 3 }), false, "a big hand needs no re-check");
});

// ---------- fix 5 ----------
test("fix 5: Run alone never opens an empty chapter, at any length", () => {
  const tool = cameraTool();
  for (const sec of SECTIONS) for (const len of ["quick", "normal", "thorough"]) assert.ok(planFor(tool, len, [sec.id]).length > 0, `${sec.id} at ${len}`);
  const quickReach = planFor(tool, "quick", ["reach"]);
  assert.ok(quickReach.every((id) => STEPS.find((s) => s.id === id).level === 2), "the shortest length that has steps (Normal)");
  assert.deepEqual(planFor(tool, "quick", ["hands"]), planFor(tool, "quick").filter((id) => id.startsWith("hands.")), "a chapter with Quick steps keeps them");
});

test("fix 5: confirmed examples reach the other setups, at full weight only in the light they were taken in", () => {
  const items = [{ part: "signs", e: ex("palm", F(0.9), "cal", 1) }, { part: "signs", e: ex("palm", F(0.4), "cal", 2, { g: "dim" }) }, { part: "counts", e: ex("3", F(0.3), "game", 3) }];
  const dim = shareInto(emptyProfile(), items, { light: "dim", sameCamera: true });
  assert.deepEqual(dim.signs.map((e) => [e.t, e.x ?? 0]), [[1, 1], [2, 0]], "the dim-light take counts fully in the dim setup");
  assert.equal(dim.counts[0].x, 1);
  const bright = shareInto(emptyProfile(), items, { light: "bright", sameCamera: true });
  assert.ok(bright.signs.every((e) => e.x === 1));
  assert.equal(shareInto(dim, items, { light: "dim", sameCamera: true }).signs.length, 2, "no duplicates");
  assert.equal(isProtected(dim.signs[0]), false, "shared examples never take calibration slots");
});

// ---------- fix 6 ----------
test("fix 6: head moves have their own sensitivity; old settings keep following the expression one", () => {
  assert.equal(decodePlus({ "camera.faceSens": "0.6" }).headSens, 0.6, "not stored yet: as before");
  const p = decodePlus({ "camera.faceSens": "0.6", "camera.headSens": "0.1" });
  assert.deepEqual([p.faceSens, p.headSens], [0.6, 0.1]);
  const f = new FaceTracker(0.25);
  f.headSensitivity = 1;
  f.update({ scores: null, head: { yaw: 0, pitch: 0 }, covered: false }, 0);
  assert.equal(f.head.sensitivity, 1);
  assert.equal(f.sensitivity, 0.25, "the expressions' bar doesn't move");
});

test("fix 6: Chapter 11 sets only the head-move sensitivity", async () => {
  let set = null;
  const nod = [];
  for (let t = 0; t < 2000; t += 50) nod.push(0, 0.03 * Math.sin((t / 1000) * 2 * Math.PI * 2.5), t);
  const r = await applyHead({ section: "body", profile: "me", meta: null, fresh: {}, all: { "body.nod": [{ at: 1, value: { k: "head", move: "nod", seq: nod } }] } }, { headSens: () => 0, setHeadSens: async (v) => void (set = v) });
  assert.equal(set, 0.75, "small nods: a higher head-move sensitivity catches them");
  assert.match(r.improvements[0].note, /^head-move sensitivity set to 75%$/);
});

// ---------- fix 7 ----------
test("fix 7: every chapter but the blind test watches the setup; live accuracy per chapter where there is one", () => {
  const days = { "sign:palm": { n: 20, ok: 18 }, "count:3": { n: 10, ok: 5 }, "draw:circle": { n: 12, ok: 12 }, "draw:A": { n: 10, ok: 7 }, "draw:a": { n: 5, ok: 5 }, "face:smile": { n: 10, ok: 9 }, "game:rps": { n: 4, ok: 4 } };
  const s = driftSignals(days, "cam1|ok");
  for (const sec of SECTIONS) assert.equal(s[sec.id].fingerprint, sec.id === "verify" ? undefined : "cam1|ok", sec.id);
  assert.deepEqual([s.hands.metric, s.reach.metric, s.angles.metric, s.counts.metric, s.draw.metric, s.letters.metric, s.lower.metric, s.face.metric, s.verify.metric], [90, 90, 90, 50, 100, 70, null, 90, null]);
  assert.equal(s.drills.metric, 77);
  assert.equal("metric" in s.body, false, "body has no fair live measure");
  assert.equal(driftSignals(days, null).hands.fingerprint, undefined, "no fingerprint while the light is unknown");
  // A camera change and a big update both ask for a refresh.
  const meta = { lastAt: 1, runs: 1, score: 90, metric: 92, fingerprint: "cam1|ok", version: "5.12.0" };
  assert.equal(refreshReasons(meta, { fingerprint: "cam2|ok", metric: 90, version: "5.13.1" }).length, 2);
});

test("fix 7: each chapter's apply stores the setup fingerprint (not the blind test)", async () => {
  const deps = { learnFace: () => {}, faceOffset: () => 0, improve: async () => null, fingerprint: () => "cam1|dim" };
  const face = await applyMixed({ section: "face", profile: "me", meta: null, fresh: { "face.smile": [{ at: 1, value: { k: "face", expr: "smile", v: 0.8, need: 0.5, scores: {}, needs: {} } }] }, all: {} }, deps);
  assert.equal(face.fingerprint, "cam1|dim");
  const v = await applyMixed({ section: "verify", profile: "me", meta: null, fresh: { "verify.quick": [{ at: 1, value: { k: "verify", items: [{ want: "fist", got: "fist", ok: true }] } }] }, all: {} }, deps);
  assert.equal(v.fingerprint, undefined);
});

// ---------- fix 8 ----------
const picture = (w, h, fill) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = fill(x / w, y / h);
      px.set([v, v, v, 255], (y * w + x) * 4);
    }
  return px;
};

test("fix 8: the scene check sees a bright window behind you, not just a dark picture", () => {
  const face = { x: 0.4, y: 0.25, w: 0.2, h: 0.35 };
  const inFace = (x, y) => x >= face.x && x < face.x + face.w && y >= face.y && y < face.y + face.h;
  // A window behind: the face is dark, the background very bright; the whole picture's mean looks fine.
  const back = picture(64, 36, (x, y) => (inFace(x, y) ? 60 : x > 0.6 ? 245 : 150));
  const sub = regionLuma(back, 64, 36, face);
  assert.ok(sub.luma < 70 && sub.bright > 0.3);
  const mean = 150;
  const r = sceneCheck({ luma: mean, contrast: 60, face, subject: sub });
  assert.equal(r.light, "backlit");
  assert.ok(r.tips.includes(TIPS.backlit));
  assert.equal(r.crop, "always");
  assert.ok(r.score <= 75);
  // A darker face in ordinary light (no bright area behind) is not backlight.
  const normal = picture(64, 36, (x, y) => (inFace(x, y) ? 80 : 140));
  assert.equal(sceneCheck({ luma: 135, contrast: 30, face, subject: regionLuma(normal, 64, 36, face) }).light, "ok");
  assert.equal(sceneCheck({ luma: 135, contrast: 30, face }).light, "ok", "no face or hand seen: as before");
});

test("fix 1: calibration steps give their condition as a short tag", () => {
  const tag = (id) => condTag(STEPS.find((s) => s.id === id).data);
  assert.equal(tag("reach.palmFar"), "far");
  assert.equal(tag("reach.standPalm"), "far,stand");
  assert.equal(tag("reach.palmLeft"), "left");
  assert.equal(tag("angles.fistSide"), "side");
  assert.equal(tag("hands.palmOther"), "other");
  assert.equal(tag("setup.dim"), "dim");
  assert.equal(tag("hands.palm"), undefined);
});

test("fix 1: capDiverse caps everything overall, everyday first", () => {
  const list = [...Array.from({ length: 6 }, (_, i) => ex(`c${i}`, F(i / 10), "cal", i)), ...Array.from({ length: 6 }, (_, i) => ex(`g${i}`, F(i / 10), "game", 100 + i))];
  const out = capDiverse(list, (e) => e.f, { prot: 10, every: 10, total: 8, minTag: 1, halfDays: 30 });
  assert.equal(out.length, 8);
  assert.equal(out.filter((e) => e.s === "cal").length, 6);
  assert.equal(DAY > 0, true);
});
