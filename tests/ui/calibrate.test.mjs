// Calibration framework (src/lib/calibrate): the step plan per length, stop and resume, skip / redo / back,
// apply-on-stop (each section's hook gets only the new samples), the summary math, the saved-progress format,
// profiles per person and the "needs a refresh" / reminder rules. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  back, current, emptyProgress, isFinished, next, parseProgress, planFor, record, redo, resumeInfo, serializeProgress, skip, startRun, stepNumber,
} from "../../src/lib/calibrate/progress.ts";
import { applyRun, formatImprovement, keepIfBetter, reveal, sectionScores } from "../../src/lib/calibrate/apply.ts";
import {
  activeProfile, addProfile, DEFAULT_PROFILE, parseProfiles, parseProfileSwitch, profileKey, removeProfile, setActive,
} from "../../src/lib/calibrate/profiles.ts";
import { refreshReasons, shouldRemind, suggestSection, parseRemind, WEEK_MS } from "../../src/lib/calibrate/remind.ts";

const tool = {
  id: "fake",
  title: "Fake",
  sections: [
    { id: "a", title: "Section A", blurb: "" },
    { id: "b", title: "Section B", blurb: "" },
  ],
  steps: [
    { id: "a1", section: "a", title: "A one", kind: "x", level: 1 },
    { id: "a2", section: "a", title: "A two", kind: "x", level: 2 },
    { id: "a3", section: "a", title: "A three", kind: "x", level: 3 },
    { id: "b1", section: "b", title: "B one", kind: "x", level: 1 },
    { id: "b2", section: "b", title: "B two", kind: "x" },
  ],
};

test("the plan follows the length setting and can run one section alone", () => {
  assert.deepEqual(planFor(tool, "quick"), ["a1", "b1"]);
  assert.deepEqual(planFor(tool, "normal"), ["a1", "a2", "b1", "b2"], "no level = normal");
  assert.deepEqual(planFor(tool, "thorough"), ["a1", "a2", "a3", "b1", "b2"]);
  assert.deepEqual(planFor(tool, "thorough", ["b"]), ["b1", "b2"]);
});

test("next, skip, back and redo move through the steps; samples stay with their step", () => {
  let p = startRun(emptyProgress("fake", "me"), tool, { length: "normal", now: 1 });
  assert.equal(current(p, tool).id, "a1");
  p = record(p, { at: 2, ok: true, value: "first" });
  p = next(p);
  assert.equal(current(p, tool).id, "a2");
  p = skip(p);
  assert.equal(p.run.status.a2, "skipped");
  p = back(p);
  assert.equal(current(p, tool).id, "a2", "back returns to the skipped step");
  p = record(p, { at: 3, ok: false, value: "bad take" });
  p = back(p);
  assert.equal(current(p, tool).id, "a1");
  assert.equal(p.run.samples.a1, undefined, "back drops what the step it undoes recorded (calibration limits fix 4)");
  assert.equal(p.run.samples.a2.length, 1, "the step left keeps its take");
  p = record(p, { at: 4, ok: true, value: "again" });
  p = redo(p);
  assert.equal(p.run.samples.a1, undefined, "redo clears the step");
  assert.equal(p.run.status.a1, undefined);
  assert.equal(back(back(p)).run.at, 0, "never before the first step");
});

test("stop and resume: the run is saved per step and comes back at the same step", () => {
  let p = startRun(emptyProgress("fake", "me"), tool, { length: "normal", now: 1 });
  p = next(record(p, { at: 2, ok: true, value: 1 }));
  p = next(record(p, { at: 3, ok: false, value: 2 }));
  const info = resumeInfo(p);
  assert.deepEqual(info, { step: 3, total: 4, label: "Continue (step 3 of 4)" });
  const again = parseProgress(serializeProgress(p), "fake", "me");
  assert.deepEqual(again, p, "the saved format reads back the same");
  assert.equal(current(again, tool).id, "b1");
  assert.equal(stepNumber(again), 3);
});

test("the saved format: wrong tool, profile, version or junk starts fresh; bad parts are dropped", () => {
  const p = next(record(startRun(emptyProgress("fake", "me"), tool, { length: "quick", now: 5 }), { at: 6, value: { x: 1 } }));
  const raw = serializeProgress(p);
  assert.equal(JSON.parse(raw).v, 1);
  assert.equal(parseProgress(raw, "other", "me").run, null);
  assert.equal(parseProgress(raw, "fake", "sam").run, null);
  assert.equal(parseProgress("{nope", "fake", "me").run, null);
  assert.equal(parseProgress(JSON.stringify({ ...JSON.parse(raw), v: 2 }), "fake", "me").run, null);
  const broken = JSON.parse(raw);
  broken.run.at = 99;
  broken.run.samples.a1 = "x";
  broken.sections = { a: { lastAt: "x" }, b: { lastAt: 3, runs: 1, score: 50, metric: null, fingerprint: "", version: "" } };
  const fixed = parseProgress(JSON.stringify(broken), "fake", "me");
  assert.equal(fixed.run.at, fixed.run.plan.length, "position clamped to the plan");
  assert.equal(fixed.run.samples.a1, undefined);
  assert.deepEqual(Object.keys(fixed.sections), ["b"]);
});

test("a step that no longer exists is dropped from a resumed plan", () => {
  let p = startRun(emptyProgress("fake", "me"), tool, { length: "normal", now: 1 });
  p = next(next(p));
  const smaller = { ...tool, steps: tool.steps.filter((s) => s.id !== "a2") };
  const again = parseProgress(serializeProgress(p), "fake", "me", smaller);
  assert.deepEqual(again.run.plan, ["a1", "b1", "b2"]);
  assert.equal(current(again, smaller).id, "b1", "still at the same step");
});

test("apply on stop: each section gets only its new samples, once; the run stays resumable", async () => {
  const calls = [];
  const t = {
    ...tool,
    sections: [
      { id: "a", title: "A", blurb: "", apply: (inp) => (calls.push(inp), { improvements: [{ section: "a", label: "hits", before: 50, after: 75, unit: "%", kept: true }], metric: 75, fingerprint: "mic-1" }) },
      { id: "b", title: "B", blurb: "", apply: (inp) => (calls.push(inp), { improvements: [] }) },
    ],
  };
  let p = startRun(emptyProgress("fake", "me"), t, { length: "normal", now: 1 });
  p = next(record(p, { at: 2, ok: true, value: "x" }));
  const r1 = await applyRun(p, t, { now: 10, finished: false, version: "5.12.0" });
  assert.equal(calls.length, 1, "section b has no samples: not called");
  assert.deepEqual(calls[0].fresh.a1.map((s) => s.value), ["x"]);
  assert.deepEqual(calls[0].all.a1.map((s) => s.value), ["x"]);
  assert.equal(calls[0].meta, null);
  assert.equal(r1.progress.sections.a.lastAt, 10);
  assert.equal(r1.progress.sections.a.metric, 75);
  assert.equal(r1.progress.sections.a.fingerprint, "mic-1");
  assert.equal(r1.progress.sections.a.version, "5.12.0");
  assert.ok(r1.progress.run, "stopping keeps the run to continue later");
  assert.equal(r1.summary.finished, false);
  assert.equal(formatImprovement(r1.summary.improvements[0]), "hits: 50% → 75%");

  // Continue, record more, stop again: only the new sample is fresh, all has both.
  let p2 = next(record(r1.progress, { at: 11, ok: false, value: "y" }));
  p2 = next(record(p2, { at: 12, ok: true, value: "z" }));
  calls.length = 0;
  const r2 = await applyRun(p2, t, { now: 20, finished: true });
  const a = calls.find((c) => c.section === "a");
  assert.deepEqual(Object.values(a.fresh).flat().map((s) => s.value), ["y"]);
  assert.deepEqual(Object.values(a.all).flat().map((s) => s.value), ["x", "y"]);
  assert.equal(a.meta.runs, 1, "builds on what it learned");
  assert.equal(r2.progress.sections.a.runs, 2);
  assert.equal(r2.progress.run, null, "finished: the run is done");
  assert.equal(r2.progress.history.length, 2);
});

test("a failing section is reported and the others still apply", async () => {
  const t = {
    ...tool,
    sections: [
      { id: "a", title: "A", blurb: "", apply: () => { throw new Error("disk full"); } },
      { id: "b", title: "B", blurb: "", apply: () => ({ improvements: [{ section: "b", label: "ok", before: null, after: 3, unit: "", kept: true }] }) },
    ],
  };
  let p = startRun(emptyProgress("fake", "me"), t, { length: "quick", now: 1 });
  p = next(record(p, { at: 2, value: 1 }));
  p = next(record(p, { at: 3, value: 2 }));
  const r = await applyRun(p, t, { now: 5, finished: true });
  const bad = r.summary.improvements.find((i) => i.section === "a");
  assert.equal(bad.kept, false);
  assert.match(bad.note, /disk full/);
  assert.equal(r.progress.sections.a, undefined, "a failed section isn't marked calibrated");
  assert.ok(r.progress.sections.b);
});

test("summary math: section scores, keep-only-if-better, the before/after reveal", () => {
  let p = startRun(emptyProgress("fake", "me"), tool, { length: "normal", now: 1 });
  p = next(record(record(p, { at: 1, ok: false, value: 0 }), { at: 2, ok: true, value: 1 })); // a1: last try ok
  p = next(record(p, { at: 3, ok: false, value: 0 })); // a2: miss
  p = skip(p); // b1 skipped
  assert.deepEqual(sectionScores(p.run, tool), { a: 50, b: null });
  assert.equal(keepIfBetter(80, 82), true);
  assert.equal(keepIfBetter(80, 79), false);
  assert.equal(keepIfBetter(80, 79, { noise: 1 }), true);
  assert.equal(keepIfBetter(400, 350, { higherIsBetter: false }), true);
  assert.equal(keepIfBetter(null, 10), true, "nothing to compare with: keep");
  assert.equal(keepIfBetter(10, null), false);
  assert.deepEqual(
    reveal([
      { section: "a", label: "x", before: 60, after: 80, unit: "%", kept: true },
      { section: "b", label: "y", before: 80, after: 100, unit: "%", kept: true },
      { section: "b", label: "z", before: 300, after: 200, unit: "ms", kept: true },
      { section: "b", label: "w", before: null, after: 90, unit: "%", kept: true },
    ]),
    { before: 70, after: 90 },
  );
  assert.equal(reveal([]), null);
  assert.equal(formatImprovement({ section: "a", label: "speed", before: 520, after: 310, unit: "ms", kept: true }), "speed: 520 ms → 310 ms");
  assert.equal(formatImprovement({ section: "a", label: "new words", before: null, after: 4, unit: "", kept: true }), "new words: 4");
  assert.equal(formatImprovement({ section: "a", label: "boost", before: 1, after: 1.5, unit: "x", kept: false }), "boost: 1x → 1.5x (kept the old one)");
});

test("profiles: add, switch, remove; keys per profile; 'it's Sam' only for known names", () => {
  let pl = parseProfiles("");
  assert.equal(activeProfile(pl), DEFAULT_PROFILE);
  const r = addProfile(pl, "Sam", 1);
  pl = r.list;
  assert.equal(r.id, "sam");
  assert.equal(addProfile(pl, "sam", 2).id, "sam", "same name: same profile");
  assert.equal(addProfile(pl, "Sam!", 2).id, "sam");
  pl = setActive(pl, "sam");
  assert.equal(activeProfile(pl), "sam");
  assert.equal(activeProfile(setActive(pl, "nobody")), "sam", "unknown ids are ignored");
  assert.equal(profileKey("device.calibrate.voice", "me"), "device.calibrate.voice");
  assert.equal(profileKey("device.calibrate.voice", "sam"), "device.calibrate.voice@sam");
  assert.deepEqual(parseProfiles(JSON.stringify(pl)), pl, "saved format reads back");
  assert.deepEqual(parseProfileSwitch("it's sam", pl), { id: "sam", name: "Sam", create: false });
  assert.deepEqual(parseProfileSwitch("this is Sam", pl), { id: "sam", name: "Sam", create: false });
  assert.equal(parseProfileSwitch("it's fine", pl), null, "not a known name: ordinary talk");
  assert.deepEqual(parseProfileSwitch("it's me", pl), { id: "me", name: "Me", create: false });
  assert.deepEqual(parseProfileSwitch("new profile for Alex", pl), { id: "alex", name: "Alex", create: true });
  assert.deepEqual(parseProfileSwitch("switch to Sam's profile", pl), { id: "sam", name: "Sam", create: false });
  assert.deepEqual(parseProfileSwitch("switch profile to Jo", pl), { id: "jo", name: "Jo", create: true });
  pl = removeProfile(pl, "sam");
  assert.equal(activeProfile(pl), DEFAULT_PROFILE, "removing the active one goes back to the owner");
  assert.equal(removeProfile(pl, "me").list.length, 1, "the owner's profile stays");
});

test("needs a refresh: mic change, accuracy drop, big update; reminders at most weekly and off by default", () => {
  const meta = { lastAt: 1000, runs: 1, score: 90, metric: 90, fingerprint: "mic-a", version: "5.12.0" };
  assert.deepEqual(refreshReasons(meta, { fingerprint: "mic-a", metric: 88, version: "5.12.3" }), []);
  assert.deepEqual(refreshReasons(meta, { fingerprint: "mic-b" }), ["The setup changed since the last calibration."]);
  assert.match(refreshReasons(meta, { metric: 75 })[0], /90% → 75%/);
  assert.match(refreshReasons(meta, { version: "5.13.0" })[0], /update/);
  assert.deepEqual(refreshReasons(null, { fingerprint: "x" }), [], "never calibrated: not a refresh");
  assert.equal(parseRemind(undefined), "never");
  assert.equal(parseRemind("help"), "help");
  const p = { ...emptyProgress("fake", "me"), sections: { a: meta } };
  assert.equal(shouldRemind("never", p, ["x"], 10 * WEEK_MS), false);
  assert.equal(shouldRemind("help", p, [], 10 * WEEK_MS), false);
  assert.equal(shouldRemind("help", p, ["x"], 10 * WEEK_MS), true);
  assert.equal(shouldRemind("help", { ...p, remindedAt: 10 * WEEK_MS - 1000 }, ["x"], 10 * WEEK_MS), false, "once a week at most");
});

test("one section a day: never-done sections first, then the oldest", () => {
  const p = { ...emptyProgress("fake", "me"), sections: { a: { lastAt: 5, runs: 1, score: null, metric: null, fingerprint: "", version: "" } } };
  assert.equal(suggestSection(tool, p), "b");
  const both = { ...p, sections: { ...p.sections, b: { ...p.sections.a, lastAt: 2 } } };
  assert.equal(suggestSection(tool, both), "b");
  assert.equal(isFinished(startRun(p, tool, { length: "quick", only: ["b"], now: 1 })), false);
});
