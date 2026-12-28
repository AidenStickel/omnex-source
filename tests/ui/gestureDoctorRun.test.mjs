// Gesture doctor around the model: what it keeps per person (examples, near misses, versions and rollback), the
// 3-minute practice, the reliability badges counting real misses, and the voice phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { addExample, addNear, allExamples, answerNear, CAP_PER_LABEL, counts, decodeDoctor, EMPTY_DOCTOR, forget, liveExamples, liveVersion, loadDoctor, pushVersion, rollbackOne, rollbackTo, saveDoctor } from "../../src/lib/camera/doctor/store.ts";
import { doctorPlan, GO_MS, READY_MS, sessionLine, sessionProgress, sessionSaw, skipStep, startSession, tickSession } from "../../src/lib/camera/doctor/session.ts";
import { encodeClip } from "../../src/lib/camera/doctor/clip.ts";
import { loadStats, noteMiss, notePractice, saveStats, score } from "../../src/lib/camera/hub/reliability.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { parseHub } from "../../src/lib/camera/hub/voiceParse.ts";

const H = Array.from({ length: 21 }, (_, i) => ({ x: 0.4 + i * 0.005, y: 0.5 - i * 0.004 }));
const clip = (n = 5) => encodeClip({ aspect: 16 / 9, frames: Array.from({ length: n }, (_, i) => ({ t: i * 70, h: H })) });

test("store: examples capped per gesture (oldest go), near misses answered, decode is strict", () => {
  let d = EMPTY_DOCTOR;
  for (let i = 0; i < CAP_PER_LABEL + 3; i++) d = addExample(d, { l: "swipeLeft", t: 1000 + i, s: "practice", c: clip() });
  d = addExample(d, { l: "wave", t: 5000, s: "miss", c: clip() });
  assert.equal(counts(d).swipeLeft, CAP_PER_LABEL);
  assert.equal(counts(d).wave, 1);
  assert.ok(!d.ex.some((e) => e.t === 1000), "the oldest went first");
  assert.equal(allExamples(d).length, CAP_PER_LABEL + 1, "every clip decodes");
  d = addNear(d, { l: "pointLeft", t: 7000, s: "near", c: clip(), why: "angle", prog: 0.8 });
  d = addNear(d, { l: "stop", t: 7100, s: "near", c: clip(), why: "notHeld", prog: 0.7 });
  d = answerNear(d, 7000, true);
  d = answerNear(d, 7100, false);
  assert.equal(d.near.length, 0);
  assert.equal(counts(d).pointLeft, 1, "a yes becomes an example");
  assert.equal(counts(d).stop, undefined, "a no is forgotten");
  // Strict decoding: junk is dropped, settings default on.
  const back = decodeDoctor({ ex: [{ l: "nope", t: 1, s: "miss", c: "a1" }, { l: "wave", t: 2, s: "miss", c: clip() }, null], near: "x", vers: [{ id: 3, ids: [2], th: { swipeK: 9 } }], live: 3, nearOn: false });
  assert.equal(back.ex.length, 1);
  assert.equal(back.vers[0].th.swipeK, 1, "thresholds clamped on load");
  assert.equal(back.live, 3);
  assert.equal(back.vote, true);
  assert.equal(back.nearOn, false);
  assert.deepEqual(decodeDoctor("junk"), EMPTY_DOCTOR);
  assert.equal(forget(d, "swipeLeft").ex.some((e) => e.l === "swipeLeft"), false);
});

test("store: versions go live, roll back one at a time to the rules alone, per person save and load", () => {
  let d = addExample(addExample(EMPTY_DOCTOR, { l: "wave", t: 10, s: "practice", c: clip() }), { l: "wave", t: 11, s: "practice", c: clip() });
  d = pushVersion(d, { at: 100, ids: [10], th: { holdK: {} }, before: 0.5, after: 0.7 }, 100);
  d = pushVersion(d, { at: 200, ids: [10, 11], th: { holdK: {}, waveTurns: 2 }, before: 0.7, after: 0.9 }, 200);
  assert.equal(liveVersion(d).after, 0.9);
  assert.equal(liveExamples(d).length, 2);
  d = rollbackOne(d);
  assert.equal(liveVersion(d).after, 0.7);
  assert.equal(liveExamples(d).length, 1);
  d = rollbackOne(d);
  assert.equal(d.live, 0, "the rules alone");
  assert.equal(liveVersion(d), null);
  assert.equal(rollbackTo(d, 200).live, 200);
  assert.equal(rollbackTo(d, 999).live, 0, "an unknown version changes nothing");
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  saveDoctor("omnex.camera.doctor.v1@sam", d, store);
  assert.equal(loadDoctor("omnex.camera.doctor.v1", store).ex.length, 0, "the owner's data is separate");
  assert.equal(loadDoctor("omnex.camera.doctor.v1@sam", store).ex.length, 2);
});

test("practice: worst gestures first, ready then go, records each go, counts catches, about 3 minutes", () => {
  const plan = doctorPlan();
  assert.deepEqual([...new Set(plan.map((s) => s.l))], ["swipeLeft", "swipeRight", "wave", "pointLeft", "pointRight", "thumbsUp", "thumbsDown", "stop", "none"]);
  assert.equal(plan.filter((s) => s.l === "wave").length, 8);
  assert.equal(plan.filter((s) => s.l === "thumbsUp").length, 4);
  const secs = (plan.length * (READY_MS + GO_MS)) / 1000;
  assert.ok(secs >= 150 && secs <= 200, `about 3 minutes (${secs} s)`);
  let s = startSession(0, doctorPlan({ worst: ["swipeLeft"], rest: ["thumbsUp"], nWorst: 2, nRest: 1, none: 1 }));
  assert.match(sessionLine(s).title, /Swipe left: 1 of 2/);
  assert.match(sessionLine(s).how, /^Get ready/);
  let r = tickSession(s, READY_MS);
  s = r.s;
  assert.equal(s.phase, "go");
  assert.equal(sessionSaw(s, "wave").seen, false, "another gesture doesn't count");
  s = sessionSaw(s, "swipeLeft");
  r = tickSession(s, READY_MS + GO_MS);
  assert.deepEqual(r.record, { l: "swipeLeft", from: READY_MS - 300, to: READY_MS + GO_MS, caught: true });
  s = r.s;
  assert.equal(s.caught, 1);
  assert.equal(s.at, 1);
  s = skipStep(s, 4000);
  assert.equal(s.at, 2);
  assert.ok(sessionProgress(s, 4000).pct > 0);
  // Run it out.
  let now = 4000;
  const recs = [];
  while (s.phase !== "done" && now < 60000) {
    now += 100;
    r = tickSession(s, now);
    s = r.s;
    if (r.record) recs.push(r.record.l);
  }
  assert.deepEqual(recs, ["thumbsUp", "none"]);
  assert.equal(s.tried, 2, "no-gesture steps aren't tries");
  assert.equal(sessionProgress(s, now).left, 0);
});

test("reliability: misses you report and near misses count, so the badges reflect real misses", () => {
  let s = {};
  for (let i = 0; i < 6; i++) s = notePractice(s, "swipeLeft", true, i);
  assert.equal(score(s.swipeLeft).badge, "reliable");
  for (let i = 0; i < 4; i++) s = noteMiss(s, "swipeLeft", false, 10 + i);
  assert.equal(s.swipeLeft.miss, 4);
  assert.notEqual(score(s.swipeLeft).badge, "reliable", "reported misses pull it down");
  s = noteMiss(s, "wave", true, 20);
  assert.equal(s.wave.near, 1);
  assert.equal(s.wave.miss, 0);
  const one = score(s.wave).rate;
  s = noteMiss(s, "wave", false, 21);
  assert.ok(score(s.wave).rate < one, "a reported miss weighs more than a near miss");
  const mem = { v: null, getItem() { return this.v; }, setItem(_k, v) { this.v = v; } };
  saveStats(s, mem);
  assert.deepEqual(loadStats(mem), s);
  // Old saved counts (before the doctor) load with zero misses.
  assert.deepEqual(loadStats({ getItem: () => JSON.stringify({ wave: { ok: 3, undo: 0, pOk: 0, pMiss: 0, at: 5 } }) }).wave, { ok: 3, undo: 0, pOk: 0, pMiss: 0, miss: 0, near: 0, at: 5 });
});

installCameraVoice();
const hub = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "camera" && st.args.op === "ghub" ? JSON.parse(st.args.arg) : null;
};

test("voice: open the gesture doctor, and tell it what it missed", () => {
  for (const said of ["open the gesture doctor", "gesture doctor", "Argus, start the gesture doctor", "fix my gestures"]) assert.deepEqual(hub(said), { op: "doctor" }, said);
  const cases = {
    "that was a swipe left": ["swipeLeft"],
    "I did a thumbs up": ["thumbsUp"],
    "missed: point right": ["pointRight"],
    "you missed my wave": ["wave"],
    "that was supposed to be an open palm": ["stop"],
    "the swipe right didn't work": ["swipeRight"],
    "you didn't see my thumbs down": ["thumbsDown"],
    "that was a swipe": ["swipeLeft", "swipeRight"],
  };
  for (const [said, ids] of Object.entries(cases)) assert.deepEqual(hub(said), { op: "miss", ids }, said);
  // "practice my gestures" still parses as practice (the doctor opens for it).
  assert.deepEqual(parseHub("practice my gestures"), { op: "practice", ids: [] });
  // Strict: anything that isn't one of the hand gestures falls through.
  for (const said of ["that was great", "that was a peace sign", "i did it", "the music didnt work", "you missed the point"]) assert.equal(hub(said), null, said);
});
