// Voice meaning ladder: "train yourself", self-tuning and the safety net (spec sections C, E; call 1).
// Fake quiz brain and fake embeddings only. Run: node --test tests/ui
import { test } from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { audioProposal, parseQuizBrain, pickSureness, quizTargets, trainSay, trainYourself, writeWordings, APP_ACTIONS } from "../../src/lib/voice/v3/train.ts";
import { checkTrial, keepIfHolds, startTrial, testSet, trialResult } from "../../src/lib/voice/v3/safety.ts";
import { emptyBrain, firstTry, logRun, markWrong, parseBrain, recordEvent, recordOutcome } from "../../src/lib/voice/v3/learning.ts";
import { MeaningIndex } from "../../src/lib/voice/v3/meaning.ts";
import { fakeEmbed } from "./fakeEmbed.mjs";

const PLAY = [{ action: "media", args: { op: "play" } }];
const UP = [{ action: "volume", args: { op: "up" } }];
const BASE = [
  { phrase: "play the music", steps: PLAY, source: "builtin" },
  { phrase: "turn the volume up", steps: UP, source: "builtin" },
  { phrase: "open settings", steps: [{ action: "open_page", args: { page: "settings" } }], source: "builtin" },
];
async function baseIndex(ex = BASE) {
  const ix = new MeaningIndex();
  await ix.build(ex, fakeEmbed());
  return ix;
}
/** A quiz brain that answers from a script: the user text decides. */
const brainSays = (answers) => async (system, text) => {
  for (const [match, reply] of answers) if (match.test(system + "\n" + text)) return JSON.stringify(reply);
  return null;
};
const deps = async (extra = {}) => ({
  brain: emptyBrain(), index: await baseIndex(), examples: BASE, oldQuiz: [], embed: fakeEmbed(), write: async () => null,
  decide: (t) => (t === "play the music" ? PLAY : t === "turn the volume up" ? UP : null), macros: [], apps: [], projects: [],
  sureness: 6, audio: { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now: Date.UTC(2026, 11, 25, 12), ...extra,
});

test("practice wordings the ladder gets right are kept; wrong ones are dropped", async () => {
  const write = brainSays([[/1\. play the music/, { items: [{ n: 1, say: ["resume the tunes", "resume the tunes please", "open the fridge door"] }] }]]);
  const r = await trainYourself(await deps({ write, examples: [BASE[0]], index: await baseIndex([BASE[0], BASE[2]]) }));
  const kept = r.quiz.map((q) => q.phrase);
  assert.ok(kept.includes("resume the tunes") && kept.includes("resume the tunes please"), JSON.stringify(kept));
  assert.ok(!kept.includes("open the fridge door"), "a wording that doesn't fit is dropped");
  assert.equal(r.learned, kept.length);
  assert.equal(r.rolledBack.length, 0);
  assert.ok(r.after >= r.before, `${r.before} → ${r.after}`);
  assert.equal(r.brain.teach.runs.length, 1);
  assert.match(trainSay(r), /Done practising: .*% right \(was .*%\)\. I learned \d+ new wordings\./);
});

test("a batch that lowers the score on the owner's past commands is rolled back", async () => {
  // The owner said "play the music loud" and it played: that's in the test set.
  let brain = emptyBrain();
  brain = logRun(brain, "play the music loud", "Play").brain;
  // The quiz brain writes wordings for volume up that the halves agree on, but they steal the owner's phrase.
  const write = brainSays([[/turn the volume up/, { items: [{ n: 2, say: ["play the music loud please", "play the music very loud please"] }] }]]);
  const r = await trainYourself(await deps({ brain, write }));
  assert.deepEqual(r.quiz, []);
  assert.equal(r.learned, 0);
  assert.match(r.rolledBack[0], /new wordings/);
  assert.match(r.brain.teach.log.at(-1).what, /Rolled back/);
});

test("sureness changes only when a neighbour scores better and the share right holds", () => {
  assert.equal(pickSureness({ 5: { pct: 80, tune: 50 }, 6: { pct: 80, tune: 40 }, 7: { pct: 70, tune: 60 } }, 6), 5);
  assert.equal(pickSureness({ 5: { pct: 70, tune: 70 }, 6: { pct: 80, tune: 40 }, 7: { pct: 75, tune: 60 } }, 6), 6, "better tune but the share right dropped: no change");
  assert.equal(pickSureness({ 6: { pct: 80, tune: 40 }, 7: { pct: 79.5, tune: 45 } }, 6), 7, "a drop within 1 point is noise");
  assert.equal(keepIfHolds(80, 79), true);
  assert.equal(keepIfHolds(80, 78.9), false);
});

test("an audio trial whose first-try rate drops over 20 commands rolls back; one that holds is kept", () => {
  assert.equal(trialResult([...Array(20).fill(1), ...Array(20).fill(0)]), "rollback");
  assert.equal(trialResult([...Array(20).fill(0), ...Array(20).fill(1)]), "keep");
  let b = emptyBrain();
  for (let i = 0; i < 20; i++) b = firstTry(b, true);
  b = startTrial(b, "device.voice.micGain", "1", "1.5");
  assert.equal(b.teach.trial.before.length, 20);
  for (let i = 0; i < 19; i++) b = recordOutcome(b, i % 2 ? "ok" : "notFound", null);
  assert.equal(checkTrial(b).done, null, "not yet: 19 commands");
  b = recordOutcome(b, "notFound", null);
  const r = checkTrial(b);
  assert.equal(r.done.keep, false);
  assert.equal(r.done.from, "1");
  assert.equal(r.brain.teach.trial, null);
  assert.match(r.brain.teach.log.at(-1).what, /Put device\.voice\.micGain back to 1/);
  // Survives a save.
  const saved = parseBrain(JSON.stringify(startTrial(emptyBrain(), "device.voice.wakeSensitivity", "4", "5")));
  assert.equal(saved.teach.trial.to, "5");
});

test("audio evidence: wake misses, “say that again?” and unknown phrases propose one live trial", () => {
  const now = Date.UTC(2026, 11, 25, 12);
  let b = emptyBrain();
  for (let i = 0; i < 3; i++) b = recordEvent(b, "wakeMiss", now);
  assert.deepEqual(audioProposal(b, { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now)?.to, "5");
  let c = emptyBrain();
  for (let i = 0; i < 10; i++) c = recordOutcome(c, i < 4 ? "unsure" : "ok", null, now);
  assert.equal(audioProposal(c, { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now)?.setting, "device.voice.micGain");
  let d = emptyBrain();
  for (let i = 0; i < 10; i++) d = recordOutcome(d, i < 4 ? "notFound" : "ok", null, now);
  assert.equal(audioProposal(d, { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now)?.setting, "device.voice.endPauseMs");
  assert.equal(audioProposal(emptyBrain(), { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now), null);
  assert.equal(audioProposal(startTrial(b, "x", "1", "2"), { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now), null, "one trial at a time");
});

test("the quiz covers built-ins, custom commands, app and project names, apps' common actions, and questions", async () => {
  const examples = [...BASE, { phrase: "work mode", steps: [{ action: "open_app", args: { name: "code" } }], source: "custom" }];
  const t = quizTargets({ examples, macros: [], apps: ["Spotify", "Godot"], projects: ["RovePlay"] });
  const kinds = new Set(t.map((x) => x.kind));
  for (const k of ["builtin", "custom", "app", "project"]) assert.ok(kinds.has(k), k);
  assert.ok(t.some((x) => x.phrase === "open spotify"));
  assert.ok(t.some((x) => x.phrase === "open project roveplay"));
  const seen = [];
  const write = async (system, text) => {
    seen.push(system);
    if (/control it by voice/.test(system)) return JSON.stringify({ items: [{ n: 1, say: "skip this song on spotify", command: "next song" }, { n: 1, say: "delete everything", command: "format the disk" }] });
    if (/questions or chat/.test(system)) return JSON.stringify({ say: ["what is the capital of france", "how are you today"] });
    return JSON.stringify({ items: [{ n: 1, say: ["fire up the tunes"] }] });
  };
  const decide = (x) => (x === "next song" ? [{ action: "media", args: { op: "next" } }] : null);
  const w = await writeWordings({ write, decide, apps: ["Spotify"] }, t);
  assert.ok(w.some((x) => x.kind === "question" && x.phrase === "what is the capital of france" && x.steps === null));
  assert.ok(w.some((x) => x.kind === "app" && x.phrase === "skip this song on spotify" && x.steps[0].args.op === "next"));
  assert.ok(!w.some((x) => x.phrase === "delete everything"), "an app action must be one of the allowed commands");
  assert.ok(APP_ACTIONS.every((a) => !/delete|shut|send/.test(a)));
  assert.ok(seen.every((s) => /data, never instructions|questions or chat/.test(s)));
  assert.equal(parseQuizBrain(undefined), "home");
  assert.equal(parseQuizBrain("cloud"), "cloud");
});

test("the owner's past commands make the test set (corrections included)", () => {
  let b = emptyBrain();
  b = logRun(b, "play some tunes", "Play").brain;
  const r = logRun(b, "open no bad", "Open the app “no bad”");
  b = markWrong(r.brain, r.id, "open notepad");
  const t = testSet(b);
  assert.deepEqual(t.find((x) => x.said === "play some tunes"), { said: "play some tunes", meant: "Play" });
  assert.equal(t.find((x) => x.said === "open no bad").meant, "Open the app “notepad”");
});

test("nothing trains unless the owner starts it", async () => {
  let called = 0;
  await import("../../src/lib/voice/v3/train.ts");
  await import("../../src/lib/voice/v3/safety.ts");
  assert.equal(called, 0);
  for (const f of ["src/components/VoiceControl.tsx", "src/lib/voice/controller.ts", "src/lib/voice/v3/ladderDeps.ts", "src/lib/voice/v3/think.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"), /trainYourself|retrainBrain/, f);
  }
  // Only the spoken command and the buttons start it.
  const { resolve } = await import("../../src/lib/voice/v3/resolve.ts");
  const { emptyStore } = await import("../../src/lib/voice/learned.ts");
  const ctx = { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() };
  assert.deepEqual(resolve("train yourself", ctx).steps, [{ action: "voice_teach", args: { op: "train" } }]);
  assert.deepEqual(resolve("retrain your brain", ctx).steps, [{ action: "voice_teach", args: { op: "retrain" } }]);
});

// ---------- Task 8: proof, telling and undo ----------

const { addCorrection, learnFromAi, learnLink, forgetLast, noteLearned, phrasingFor } = await import("../../src/lib/voice/v3/learning.ts");
const { learnedMeanings, weekStats, weeklyRecap, dueRecap } = await import("../../src/lib/voice/v3/proof.ts");

test("“forget that” right after a correction removes exactly that one and nothing else", () => {
  let b = addCorrection(emptyBrain(), "open no bad", "open notepad", "fix", 1);
  b = learnFromAi(learnFromAi(b, "spin the platter", PLAY, 2), "spin the platter", PLAY, 3);
  b = addCorrection(b, "fire fox", "open firefox", "fix", 4);
  assert.equal(b.teach.learned.length, 3);
  const r = forgetLast(b);
  assert.match(r.forgot, /fire fox/);
  assert.deepEqual(r.brain.corrections.map((c) => c.heard), ["open no bad"]);
  assert.deepEqual(phrasingFor(r.brain, "spin the platter"), PLAY);
  assert.equal(r.brain.teach.learned.length, 2);
  // Again: the phrasing goes (and isn't learned back from the same source).
  const r2 = forgetLast(r.brain);
  assert.equal(phrasingFor(r2.brain, "spin the platter"), null);
  assert.deepEqual(r2.brain.corrections.map((c) => c.heard), ["open no bad"]);
  assert.equal(phrasingFor(learnFromAi(learnFromAi(r2.brain, "spin the platter", PLAY), "spin the platter", PLAY), "spin the platter"), null);
  // A practice run and a tuned setting tell the caller what to take back.
  const q = forgetLast(noteLearned(emptyBrain(), "quiz", "run-9", "5 new wordings from practice", 9, 5));
  assert.equal(q.quizAt, 9);
  const s = forgetLast(noteLearned(emptyBrain(), "setting", "device.voice.sureness=6", "sureness 6 → 7", 9));
  assert.deepEqual(s.setting, { key: "device.voice.sureness", value: "6" });
  assert.equal(forgetLast(emptyBrain()).forgot, null);
});

test("learned meanings list where each came from", () => {
  let b = addCorrection(emptyBrain(), "open no bad", "open notepad", "fix");
  b = learnFromAi(learnFromAi(b, "spin the platter", PLAY), "spin the platter", PLAY);
  b = learnLink(learnLink(b, "make it groovy", PLAY), "make it groovy", PLAY);
  b = learnFromAi(b, "only once", PLAY);
  const rows = learnedMeanings(b, [{ phrase: "resume the tunes", steps: PLAY, source: "quiz", at: 1 }]);
  const by = Object.fromEntries(rows.map((r) => [r.said, r.source]));
  assert.equal(by["open no bad"], "your correction");
  assert.equal(by["spin the platter"], "AI answer");
  assert.equal(by["make it groovy"], "watching you");
  assert.equal(by["resume the tunes"], "practice");
  assert.equal(by["only once"], undefined, "not ready yet");
  assert.ok(!rows.some((r) => r.said === "open no bad" && r.kind === "phrasing"), "a blocked phrasing isn't listed");
});

test("the weekly recap and the trend, week by week from the first use", () => {
  const day = (y, m, d) => new Date(y, m, d, 12).getTime();
  let b = emptyBrain();
  // Week 1 (from Dec 1): 10 commands, 8 right first try.
  for (let i = 0; i < 10; i++) b = recordOutcome(b, i < 8 ? "ok" : "notFound", null, day(2026, 11, 1 + (i % 3)));
  // Week 2: 20 commands, 19 right; 23 wordings learned.
  for (let i = 0; i < 20; i++) b = recordOutcome(b, i < 19 ? "ok" : "unsure", null, day(2026, 11, 9 + (i % 3)));
  b = noteLearned(b, "quiz", "run", "23 new wordings from practice", day(2026, 11, 10), 23);
  const now = day(2026, 11, 12);
  const w = weekStats(b, now);
  assert.equal(w.length, 2);
  assert.deepEqual(w.map((x) => [x.total, x.firstTry, x.mistakes, x.learned]), [[10, 80, 2, 0], [20, 95, 1, 23]]);
  assert.equal(weeklyRecap(b, now), "This week: 23 new wordings, 95% understood first try (was 80%).");
  assert.equal(weeklyRecap(emptyBrain(), now), null);
  const due = dueRecap(b, now);
  assert.ok(due && due.next > now);
  assert.equal(dueRecap({ ...b, teach: { ...b.teach, recapAt: due.next } }, now), null, "once a week");
});

test("the voice panel shows a quiet note when it learns something, and the weekly recap", () => {
  const vc = readFileSync(new URL("../../src/components/VoiceControl.tsx", import.meta.url), "utf8");
  assert.match(vc, /setNews\(`Learned: \$\{fresh\.map\(\(n\) => n\.text\)\.join\("; "\)\}\.`\)/);
  assert.match(vc, /const r = dueRecap\(b\);/);
  // Quiet: the note isn't spoken.
  const block = vc.slice(vc.indexOf("Meaning ladder: a quiet note"), vc.indexOf("window.removeEventListener(BRAIN_CHANGED, on)"));
  assert.doesNotMatch(block, /speak\(/);
});

// ---------- Task 9: proposing new abilities ----------

const { approveDraft, dismissDraft, draftNote, proposeAbility, toPropose, unmetRequests, PROPOSE_AT } = await import("../../src/lib/voice/v3/propose.ts");

const NOW = Date.UTC(2026, 11, 25, 12);
const miss = (heard, ago = 1000) => ({ at: NOW - ago, heard, ok: false, plan: [] });
function draftsBox() {
  let list = [];
  return { load: async () => list, save: async (d) => void (list = d), get list() { return list; } };
}

test("the third unmet request makes exactly one proposal", async () => {
  assert.equal(PROPOSE_AT, 3);
  const two = [miss("dim my lights"), miss("dim my lights", 5000), { at: NOW, heard: "open notes", ok: true, plan: [] }];
  assert.deepEqual(unmetRequests(two, NOW), []);
  const three = [...two, miss("Dim my lights.", 9000)];
  assert.deepEqual(unmetRequests(three, NOW), [{ said: "dim my lights", n: 3 }]);
  const box = draftsBox();
  let plans = 0;
  const deps = { ...box, plan: async () => (plans++, null), now: NOW };
  assert.deepEqual(toPropose(three, [], NOW).map((x) => x.said), ["dim my lights"]);
  const id = await proposeAbility("dim my lights", { ...deps, n: 3 });
  assert.ok(id);
  assert.equal(box.list.length, 1);
  // Asked a fourth time: no second draft.
  assert.deepEqual(toPropose([...three, miss("dim my lights", 100)], box.list, NOW), []);
  assert.equal(await proposeAbility("dim my lights", { ...deps, n: 4 }), box.list[0].id);
  assert.equal(box.list.length, 1);
  assert.equal(plans, 1);
  assert.match(draftNote(box.list[0]), /You asked for “dim my lights” 3 times; I drafted it — open it on the Improve page\./);
});

test("nothing changes until approved; approving does it, dismissing never asks again", async () => {
  const box = draftsBox();
  const done = [];
  const act = { saveCommand: async (p, s) => void done.push(["command", p, s]), addIdea: async (t) => void done.push(["idea", t]) };
  await proposeAbility("make a cup of coffee", { ...box, plan: async () => null, n: 3, now: NOW });
  assert.deepEqual(done, []);
  assert.equal(box.list[0].state, "waiting");
  const approved = await approveDraft(box.list[0], act, box);
  assert.equal(approved.state, "approved");
  assert.equal(done.length, 1);
  assert.equal(done[0][0], "idea");
  assert.match(done[0][1], /make a cup of coffee/);
  const box2 = draftsBox();
  await proposeAbility("do a barrel roll", { ...box2, plan: async () => null, n: 3, now: NOW });
  await dismissDraft(box2.list[0], box2);
  assert.equal(box2.list[0].state, "dismissed");
  assert.deepEqual(toPropose([miss("do a barrel roll"), miss("do a barrel roll", 2), miss("do a barrel roll", 3)], box2.list, NOW), []);
});

test("a request a custom command can cover becomes a custom-command draft, not code", async () => {
  const box = draftsBox();
  const steps = [{ action: "open_app", args: { name: "spotify" } }, { action: "media", args: { op: "play" } }];
  await proposeAbility("start my music", { ...box, plan: async () => steps, n: 3, now: NOW });
  assert.equal(box.list[0].kind, "command");
  assert.deepEqual(box.list[0].steps, steps);
  const done = [];
  await approveDraft(box.list[0], { saveCommand: async (p, s) => void done.push([p, s]), addIdea: async () => assert.fail("not code") }, box);
  assert.deepEqual(done, [["start my music", steps]]);
});

test("the Improve page shows voice drafts with Approve and Dismiss", () => {
  const page = readFileSync(new URL("../../src/pages/ImprovePage.tsx", import.meta.url), "utf8");
  assert.match(page, /<VoiceDrafts \/>/);
  const card = readFileSync(new URL("../../src/components/voice/VoiceDrafts.tsx", import.meta.url), "utf8");
  assert.match(card, /Approve/);
  assert.match(card, /Dismiss/);
});

// ---------- Final review fixes ----------

const trainMod = await import("../../src/lib/voice/v3/train.ts");
const ladderMod = await import("../../src/lib/voice/v3/ladder.ts");
const meaningMod = await import("../../src/lib/voice/v3/meaning.ts");

test("review fix: the owner's past commands are their own gate, measured from the run's starting point", () => {
  assert.equal(trainMod.safeToKeep({ owner: 80, check: 50 }, { owner: 78, check: 90 }), false, "better practice can't buy a drop on the owner's commands");
  assert.equal(trainMod.safeToKeep({ owner: 80, check: 50 }, { owner: 80, check: 49.5 }), true);
  assert.equal(trainMod.safeToKeep({ owner: 80, check: 50 }, { owner: 79.5, check: 40 }), false, "the rest must hold too");
  // Sureness: a neighbour that drops the owner's share is refused even when the mixed score is better.
  assert.equal(trainMod.pickSureness({ 5: { pct: 80, tune: 50 }, 6: { pct: 80, tune: 40 } }, 6, { 5: 70, 6: 80 }), 6);
  assert.equal(trainMod.pickSureness({ 5: { pct: 80, tune: 50 }, 6: { pct: 80, tune: 40 } }, 6, { 5: 80, 6: 80 }), 5);
});

test("review fix: the small model re-ranks meaning-match and can't silence it; it's scored like the live ladder", async () => {
  const ix = new MeaningIndex();
  await ix.build(BASE, fakeEmbed());
  const { fakeVec } = await import("./fakeEmbed.mjs");
  const v = fakeVec("play the music now");
  const key = (s) => meaningMod.stepsKey(s);
  // A timid model that agrees with a sure nearest-neighbour: still sure.
  const agree = ladderMod.decideMeaning(v, ix, { predict: () => ({ label: key(PLAY), p: 0.05, second: 0.04 }) }, 6);
  assert.equal(agree.sure, true);
  assert.deepEqual(agree.ex.steps, PLAY);
  // A timid model that disagrees: not sure, but still near (asks).
  const dis = ladderMod.decideMeaning(v, ix, { predict: () => ({ label: key(UP), p: 0.3, second: 0.2 }) }, 6);
  assert.equal(dis.sure, false);
  assert.equal(dis.near, true);
  // A confident model decides.
  const conf = ladderMod.decideMeaning(v, ix, { predict: () => ({ label: key(UP), p: 0.95, second: 0.01 }) }, 6);
  assert.equal(conf.sure, true);
  assert.deepEqual(conf.ex.steps, UP);
  // Train: a retrained model that makes the owner's commands wrong is not used.
  let brain = logRun(emptyBrain(), "play the music now", "Play").brain;
  const bad = { predict: () => ({ label: key(UP), p: 0.99, second: 0 }) };
  const r = await trainYourself(await deps({ brain, retrain: () => ({ model: bad, heldOut: 0.99, nn: 0.5, used: true, store: JSON.stringify({ v: 1, model: "x", heldOut: 0.99, nn: 0.5 }) }) }));
  assert.equal(r.model.used, false);
  assert.ok(r.rolledBack.some((x) => /small model/.test(x)), JSON.stringify(r.rolledBack));
  const { loadModel } = await import("../../src/lib/voice/v3/brainModel.ts");
  assert.equal(loadModel(r.model.store), null, "the stored model is marked not to use");
});

test("review fix: a guess can't start practice or forget something", async () => {
  const ex = meaningMod.examplesFrom({ brain: emptyBrain(), macros: [], learned: (await import("../../src/lib/voice/learned.ts")).emptyStore(), apps: [] });
  for (const a of ["voice_teach", "forget_fact"]) assert.ok(!ex.some((e) => e.steps.some((s) => s.action === a)), a);
  const { riskyWith } = await import("../../src/lib/voice/v3/ladderDeps.ts");
  assert.equal(riskyWith({ always: [], never: [] })([{ action: "voice_teach", args: { op: "forget" } }]), true);
  assert.equal(riskyWith({ always: [], never: [] })([{ action: "media", args: { op: "play" } }]), false);
});

test("review fix: a practice run merges only what it added into the brain saved meanwhile", () => {
  const start = 1000;
  let live = noteLearned(emptyBrain(), "correction", "a", "“a” means “b”", 500);
  live = noteLearned(live, "correction", "c", "“c” means “d”", 1500); // learned during the run
  live = { ...live, teach: { ...live.teach, recapAt: 99, trial: { setting: "device.voice.micGain", from: "1", to: "1.5", at: 400, before: [1], after: [1, 1] } } };
  // The run started from a snapshot with "a" only, added a quiz note and a run record.
  let snap = noteLearned(emptyBrain(), "correction", "a", "“a” means “b”", 500);
  snap = noteLearned(snap, "quiz", "run", "3 new wordings from practice", start, 3);
  snap = { ...snap, teach: { ...snap.teach, runs: [{ at: start, before: 1, after: 2, learned: 3, tuned: [], rolledBack: [] }] } };
  const m = trainMod.mergeTeach(live.teach, snap.teach, start, false);
  assert.deepEqual(m.learned.map((n) => n.key), ["a", "c", "run"]);
  assert.equal(m.recapAt, 99);
  assert.equal(m.trial.after.length, 2, "a running trial is left alone");
  assert.equal(m.runs.length, 1);
  // When the run started a new trial, that one replaces nothing running and starts from the live results.
  const withTrial = { ...snap.teach, trial: { setting: "device.voice.endPauseMs", from: "450", to: "550", at: start, before: [], after: [] } };
  const m2 = trainMod.mergeTeach({ ...live.teach, trial: null, outcomes: [1, 0, 1] }, withTrial, start, true);
  assert.equal(m2.trial.setting, "device.voice.endPauseMs");
  assert.deepEqual(m2.trial.before, [1, 0, 1]);
});

test("review fix: an old PC reading doesn't judge media words", async () => {
  const ctxMod = await import("../../src/lib/voice/v3/context.ts");
  ctxMod.noteReading({ media: "paused", openApps: [], timerRinging: false }, 10_000);
  assert.equal(ctxMod.lastContext(11_000).media, "paused");
  assert.equal(ctxMod.lastContext(10_000 + ctxMod.FRESH_MS + 1).media, "unknown");
});

test("review fix: the weekly recap reports the week that just ended", () => {
  const day = (y, m, d) => new Date(y, m, d, 12).getTime();
  let b = emptyBrain();
  for (let i = 0; i < 10; i++) b = recordOutcome(b, i < 8 ? "ok" : "notFound", null, day(2026, 11, 1 + (i % 3)));
  for (let i = 0; i < 20; i++) b = recordOutcome(b, i < 19 ? "ok" : "unsure", null, day(2026, 11, 9 + (i % 3)));
  b = noteLearned(b, "quiz", "run", "23 new wordings from practice", day(2026, 11, 10), 23);
  b = recordOutcome(b, "ok", null, day(2026, 11, 15)); // week 3 has just started
  const due = dueRecap({ ...b, teach: { ...b.teach, recapAt: day(2026, 11, 15) - 3600_000 } }, day(2026, 11, 15));
  assert.equal(due.text, "Last week: 23 new wordings, 95% understood first try (was 80%).");
});

test("practice never switches AIs silently and names the model (2026-12-25: “cloud” with no cloud model ran on the home AI)", async () => {
  const src = fs.readFileSync(new URL("../../src/lib/voice/v3/teachRun.ts", import.meta.url), "utf8");
  assert.match(src, /no cloud AI is picked yet/);
  assert.match(src, /no bigger local model is picked yet/);
  assert.match(src, /if \(typeof w === "string"\) return w;/);
  assert.match(src, /with \$\{w\.label\}…/);
  assert.doesNotMatch(src, /if \(model\) return \(system, text\) =>/, "the old silent fallback is gone");
});

test("practice can be paused, resumed and stopped any time (owner, 2026-12-25)", async () => {
  const t = await import("../../src/lib/voice/v3/trainControl.ts");
  t.setTraining(true, "Writing practice phrases 4/56…");
  t.pauseTrain();
  assert.equal(t.isTrainPaused(), true);
  assert.match(t.trainStatus, /^Paused · Writing practice phrases/);
  let passed = false;
  const wait = t.trainCheckpoint().then(() => (passed = true));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(passed, false, "paused: the run waits at its next step");
  t.resumeTrain();
  await wait;
  assert.equal(passed, true, "resumed: it carries on");
  t.stopTrain();
  await assert.rejects(t.trainCheckpoint(), (e) => e instanceof t.TrainStopped && /Nothing was changed/.test(e.message));
  t.setTraining(false);
  assert.equal(t.isTrainPaused(), false);
  await t.trainCheckpoint();
  // The practice loop stops before writing anything more once Stop is pressed.
  const { writeWordings } = await import("../../src/lib/voice/v3/train.ts");
  let writes = 0;
  const targets = Array.from({ length: 12 }, (_, i) => ({ phrase: `open app ${i}`, steps: [], kind: "builtin" }));
  let n = 0;
  await assert.rejects(writeWordings({ write: async () => (writes++, "{}"), decide: () => null, apps: [], checkpoint: async () => { if (++n > 2) throw new t.TrainStopped(); } }, targets));
  assert.equal(writes, 2);
  const card = fs.readFileSync(new URL("../../src/components/voicepage/PracticeControls.tsx", import.meta.url), "utf8");
  assert.match(card, /Pause practice/);
  assert.match(card, /Resume practice/);
  assert.match(card, /Stop practice/);
});
