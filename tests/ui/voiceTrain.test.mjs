// Voice meaning ladder: "train yourself", self-tuning and the safety net (spec sections C, E; call 1).
// Fake quiz brain and fake embeddings only. Run: node --test tests/ui
import { test } from "node:test";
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
