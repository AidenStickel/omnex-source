// Camera calibration without a camera: the section plans (Quick / Normal / Thorough, every section can run alone),
// each section's apply (learns, goes through the self-improve loop, reports before → after, never wipes), the head
// sensitivity that is kept only if it reads your moves better, and the per-person keys. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraTool, gameTargets, NEEDS, SECTIONS, STEPS } from "../../src/lib/camera/calib/steps.ts";
import { applyBody, applyDraw, applyFace, applyGame, applyHands, applyHead, applySetup, bestHeadSens, replayHead } from "../../src/lib/camera/calib/apply.ts";
import { cleanPerson, personKey } from "../../src/lib/camera/track/person.ts";

const plan = (max, only) => STEPS.filter((s) => (s.level ?? 2) <= max && (!only || only.includes(s.section))).map((s) => s.id);

test("camera calibration plans: twelve chapters, stable ids, Quick about 5 minutes, any chapter alone", () => {
  assert.deepEqual(SECTIONS.map((s) => s.id), ["setup", "hands", "reach", "angles", "counts", "drills", "draw", "letters", "lower", "face", "body", "verify"]);
  const ids = STEPS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "unique step ids");
  for (const s of STEPS) {
    assert.ok(SECTIONS.some((x) => x.id === s.section), s.id);
    assert.ok(s.id.startsWith(`${s.section}.`), s.id);
    assert.ok([1, 2, 3].includes(s.level), s.id);
    assert.ok(s.title && s.kind, s.id);
    assert.ok((s.seconds ?? 10) >= 5 && (s.seconds ?? 10) <= 30, s.id);
  }
  const quick = plan(1);
  const normal = plan(2);
  const thorough = plan(3);
  assert.ok(quick.length < normal.length && normal.length < thorough.length);
  const secs = (list) => list.reduce((a, id) => a + (STEPS.find((s) => s.id === id).seconds ?? 10) + 6, 0);
  console.log(`camera calibration: Quick ${quick.length} steps ≈ ${Math.round(secs(quick) / 60)} min, Normal ${normal.length} ≈ ${Math.round(secs(normal) / 60)} min, Thorough ${thorough.length} ≈ ${Math.round(secs(thorough) / 60)} min`);
  assert.ok(secs(quick) <= 7 * 60, "Quick stays around 5 minutes");
  // Every letter and digit is in Thorough; chapters stay about 3–6 minutes there (adaptive holds add a little).
  for (const ch of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz") assert.ok(STEPS.some((s) => s.kind === "draw" && s.data.l === ch), ch);
  for (const sec of SECTIONS) {
    const m = secs(plan(3, [sec.id])) / 60;
    assert.ok(m >= 1 && m <= 10, `${sec.id}: ${m.toFixed(1)} min`);
  }
  for (const sec of SECTIONS) {
    assert.ok(plan(3, [sec.id]).length >= 1);
    assert.ok(NEEDS[sec.id], `${sec.id} says what the loop must run`);
  }
  const tool = cameraTool({ hands: () => ({ improvements: [] }) });
  assert.equal(tool.id, "camera");
  assert.equal(typeof tool.sections.find((s) => s.id === "hands").apply, "function");
  // Game-check targets are the same when a stopped step is resumed.
  assert.deepEqual(gameTargets("rps", 3, 42), gameTargets("rps", 3, 42));
  assert.ok(gameTargets("math", 3, 7).every((r) => r.count >= 2 && r.count <= 5));
  assert.ok(gameTargets("simon", 4, 9).every((r) => r.want));
});

/** Fake browser parts that record what was learned. */
function fakeDeps(o = {}) {
  const log = { hands: [], strokes: [], face: [], pose: [], improve: 0, sens: o.sens ?? 0.25 };
  const off = {};
  return {
    log,
    deps: {
      learnHand: (s, c, f) => log.hands.push([s, c, f.length]),
      learnStroke: (l, st) => log.strokes.push([l, st.length]),
      learnFace: (e, yes, v, need) => {
        log.face.push([e, yes]);
        // Like tuneFace: a "no" above the bar raises it.
        if (!yes && v >= need) off[e] = Math.max(off[e] ?? 0, Math.round((v - need + 0.05) * 100) / 100);
      },
      learnPose: (m, yes) => log.pose.push([m, yes]),
      learnBody: (m, p) => log.pose.push([`body:${m}`, p.length]),
      read: o.read ?? ((f) => ({ sign: f[0] > 0.5 ? "palm" : "fist", count: f[0] > 0.5 ? 5 : 0 })),
      penDown: (f) => f[0] > 0.5,
      recognize: (st, l) => (st.length > 1 ? l : "circle"),
      sameGlyph: (a, b) => a === b,
      improve: async () => {
        log.improve++;
        return { decisions: [{ part: "signs", before: 0.7, after: 0.9, kept: true }, { part: "counts", before: 0.8, after: 0.75, kept: false }, { part: "strokes", before: -1, after: 0.6, kept: true }] };
      },
      faceOffset: (e) => off[e] ?? 0,
      headSens: () => log.sens,
      setHeadSens: async (v) => void (log.sens = v),
      fingerprint: () => "cam1|ok",
    },
  };
}
const smp = (value, ok = true) => ({ at: 1, ok, value });
const input = (section, fresh, all = fresh) => ({ section, profile: "me", fresh, all, meta: null });

test("hands: learns every sample, one self-improve pass, before → after with the held-out decision", async () => {
  const { log, deps } = fakeDeps();
  const fresh = {
    "hands.palm": [smp({ k: "hand", sign: "palm", count: 5, f: [[0.9, 0], [0.9, 0]] })],
    "hands.peace": [smp({ k: "hand", sign: "peace", count: 2, f: [[0.1, 0]] })],
    "hands.count7": [smp({ k: "count2", n: 7, f: [[0.9], [0.1]] })],
    "hands.wave": [smp({ k: "gesture", id: "wave", fired: true }), smp({ k: "gesture", id: "wave", fired: false })],
  };
  const r = await applyHands(input("hands", fresh), deps);
  assert.equal(log.improve, 1);
  assert.deepEqual(log.hands, [["palm", 5, 2], ["palm", 5, 2], ["peace", 2, 2], ["palm", 5, 1], [null, 2, 1]]);
  const signs = r.improvements.find((i) => i.label === "Hand signs");
  assert.equal(signs.before, 67, "2 of 3 signs read right before");
  assert.equal(signs.after, 90);
  const counts = r.improvements.find((i) => i.label === "Finger counts");
  assert.equal(counts.after, 80, "the new counts lost the held-out test, so the old score stays");
  assert.match(counts.note, /old one stays/);
  assert.equal(r.improvements.find((i) => i.label.startsWith("Waves")).after, 50);
  assert.equal(r.metric, 90);
  // Nothing new: nothing learned, no pass.
  const empty = await applyHands(input("hands", {}), fakeDeps().deps);
  assert.deepEqual(empty.improvements, []);
});

test("air drawing, pen, expressions, body, setup and the game check", async () => {
  const d1 = fakeDeps();
  const draw = await applyDraw(input("draw", {
    "draw.pen": [smp({ k: "pen", mode: "point", down: [[0.9], [0.4]], up: [[0.1]] })],
    "draw.d-circle": [smp({ k: "draw", l: "square", s: [[0, 0, 1, 0, 1, 1], [0, 1, 0, 0]] })],
    "draw.d-3": [smp({ k: "draw", l: "3", s: [[0, 0, 1, 0]] })],
  }), d1.deps);
  assert.deepEqual(d1.log.strokes, [["square", 2], ["3", 1]]);
  assert.deepEqual(d1.log.hands.map((h) => h[0]), ["point", "point", "fist"]);
  assert.equal(draw.improvements.find((i) => i.label === "Drawings").before, 50);
  assert.equal(draw.improvements.find((i) => i.label === "Pen up / down").before, 67);

  const d2 = fakeDeps();
  const face = await applyFace(input("face", {
    "face.neutral": [smp({ k: "face", expr: "neutral", v: 0, need: 0.5, scores: { sad: 0.62, smile: 0.1 }, needs: { sad: 0.5, smile: 0.5 } })],
    "face.smile": [smp({ k: "face", expr: "smile", v: 0.8, need: 0.5, scores: {}, needs: {} })],
  }), d2.deps);
  assert.deepEqual(d2.log.face, [["sad", false], ["smile", true]], "sad came on during a neutral face: a no");
  const fl = face.improvements[0];
  assert.equal(fl.before, 50);
  assert.equal(fl.after, 100);

  const d3 = fakeDeps();
  const body = await applyBody(input("body", {
    "body.sitStraight": [smp({ k: "pose", move: null, fired: ["leanIn"] })],
    "body.armsUp": [smp({ k: "pose", move: "armsUp", fired: ["armsUp", "stretch"] })],
    "body.clap": [smp({ k: "pose", move: "clap", fired: [] })],
  }), d3.deps);
  assert.deepEqual(d3.log.pose, [["leanIn", false]], "only real false alarms are corrected");
  assert.equal(body.improvements[0].after, 33);

  const d4 = fakeDeps();
  const setup = await applySetup(input("setup", { "setup.scene": [smp({ k: "scene", score: 55, tip: "More light" }), smp({ k: "scene", score: 90 })] }), d4.deps);
  assert.deepEqual([setup.improvements[0].before, setup.improvements[0].after, setup.metric, setup.fingerprint], [55, 90, 90, "cam1|ok"]);

  const d5 = fakeDeps();
  const game = await applyGame(input("game", { "game.rps": [smp({ k: "game", game: "rps", rounds: [{ want: "fist", said: "fist", f: [[0.1]] }, { want: "palm", said: "fist" }, { want: "", count: 3, saidCount: 3 }] })] }), d5.deps);
  assert.equal(game.improvements[0].after, 67);
  assert.deepEqual(d5.log.hands, [["fist", null, 1]]);
});

/** A nod: pitch swinging up and down with this size, 15 checks a second for 3 s. */
const nod = (a) => {
  const seq = [];
  for (let i = 0; i < 60; i++) {
    const t = i * 66;
    seq.push(0, i < 10 ? 0 : a * Math.sin((t / 1000) * 2 * Math.PI * 1.6), 1000 + t);
  }
  return seq;
};

test("head moves: the sensitivity is kept only if it catches your moves better", async () => {
  // A small nodder: find a nod size the careful setting misses and the sensitive one catches.
  const small = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1, 0.12, 0.15].find((a) => !replayHead(nod(a), "nod", 0).hit && replayHead(nod(a), "nod", 1).hit);
  assert.ok(small, "some nod size needs a higher sensitivity");
  const best = bestHeadSens([{ seq: nod(small), move: "nod" }, { seq: nod(small * 1.1), move: "nod" }], 0);
  assert.ok(best.sens > 0 && best.after > best.before);
  const d = fakeDeps({ sens: 0 });
  const r = await applyHead(input("head", {}, { "head.nod": [smp({ k: "head", move: "nod", seq: nod(small) })] }), d.deps);
  assert.ok(d.log.sens > 0, "set higher");
  assert.equal(r.improvements[0].before, 0);
  assert.equal(r.improvements[0].after, 100);
  // A big, clear nodder at the default: nothing to change (a tie keeps it).
  const d2 = fakeDeps({ sens: 0.25 });
  await applyHead(input("head", {}, { "head.nod": [smp({ k: "head", move: "nod", seq: nod(0.3) })] }), d2.deps);
  assert.equal(d2.log.sens, 0.25);
});

test("profiles per person: the owner keeps the plain key, others get their own", () => {
  assert.equal(personKey("omnex.camera.tracking.v1", "me"), "omnex.camera.tracking.v1");
  assert.equal(personKey("omnex.camera.tracking.v1", ""), "omnex.camera.tracking.v1");
  assert.equal(personKey("omnex.camera.tracking.v1", "sam"), "omnex.camera.tracking.v1@sam");
  assert.equal(cleanPerson("Sam!"), "me");
  assert.equal(cleanPerson("sam"), "sam");
  assert.equal(personKey("k", "../x"), "k", "a broken id falls back to the owner");
});
