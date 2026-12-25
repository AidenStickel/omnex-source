// Voice extras: practice controls (Quick / Full practice, Review before keeping, Schedule a practice).
// Fake quiz brain and fake embeddings only. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { quizTargets, trainYourself } from "../../src/lib/voice/v3/train.ts";
import { emptyBrain, logRun, markWrong } from "../../src/lib/voice/v3/learning.ts";
import { MeaningIndex } from "../../src/lib/voice/v3/meaning.ts";
import { dueSchedule, fixTargets, parseSchedule, PRACTICE_LIMITS, reviewFor } from "../../src/lib/voice/v3/practicePrefs.ts";
import { answerReview, askReview, pendingReview, setTraining, stopTrain } from "../../src/lib/voice/v3/trainControl.ts";
import { fakeEmbed } from "./fakeEmbed.mjs";

const PLAY = [{ action: "media", args: { op: "play" } }];
const BASE = [{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "open settings", steps: [{ action: "open_page", args: { page: "settings" } }], source: "builtin" }];
const many = Array.from({ length: 40 }, (_, i) => ({ phrase: `command ${i}`, steps: [{ action: `act_${i}`, args: {} }], source: "builtin" }));

test("quick practice covers about 10 commands; full practice covers every built-in", () => {
  assert.deepEqual(PRACTICE_LIMITS.quick, { targets: 8, apps: 2 });
  const apps = Array.from({ length: 20 }, (_, i) => `app${i}`);
  const quick = quizTargets({ examples: many, macros: [], apps, projects: [], limits: PRACTICE_LIMITS.quick });
  assert.equal(quick.length, 10);
  const full = quizTargets({ examples: many, macros: [], apps, projects: [], limits: PRACTICE_LIMITS.full });
  assert.equal(full.filter((t) => t.kind === "builtin").length, 40);
});

test("the day's fixes become practice targets", () => {
  const now = new Date(2026, 11, 25, 12).getTime();
  const r = logRun(emptyBrain(), "tai pillow", "", now, { failed: "notFound" });
  const b = markWrong(r.brain, r.id, "play the music", now);
  const old = logRun(b, "yesterday thing", "", now - 2 * 86_400_000, { failed: "notFound" });
  const b2 = markWrong(old.brain, old.id, "open settings", now);
  const t = fixTargets(b2, (x) => (x === "play the music" ? PLAY : x === "open settings" ? [{ action: "open_page", args: {} }] : null), now);
  assert.deepEqual(t.map((x) => x.phrase), ["play the music"]);
  assert.deepEqual(t[0].steps, PLAY);
});

test("review before keeping: on for Full practice by default, never for autopilot or schedule runs", () => {
  assert.equal(reviewFor("full", undefined, false), true);
  assert.equal(reviewFor("quick", undefined, false), false);
  assert.equal(reviewFor("quick", "always", false), true);
  assert.equal(reviewFor("full", "never", false), false);
  assert.equal(reviewFor("full", "always", true), false, "nobody is there to tick boxes");
});

async function practise(review) {
  const ix = new MeaningIndex();
  await ix.build(BASE, fakeEmbed());
  const write = async (system, text) => (/1\. play the music/.test(text) ? JSON.stringify({ items: [{ n: 1, say: ["resume the tunes", "resume the tunes please"] }] }) : null);
  return trainYourself({
    brain: emptyBrain(), index: ix, examples: BASE, oldQuiz: [], embed: fakeEmbed(), write, decide: (t) => (t === "play the music" ? PLAY : null),
    macros: [], apps: [], projects: [], sureness: 6, audio: { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now: 1, review,
  });
}

test("review keeps only the ticked wordings", async () => {
  let shown = [];
  const r = await practise(async (items) => ((shown = items.map((x) => x.phrase)), items.filter((x) => x.phrase === "resume the tunes")));
  assert.ok(shown.includes("resume the tunes please"), JSON.stringify(shown));
  assert.deepEqual(r.quiz.map((q) => q.phrase), ["resume the tunes"]);
  assert.equal(r.learned, 1);
});

test("the review list waits for the owner; Stop keeps nothing", async () => {
  setTraining(true, "Testing myself…");
  const wait = askReview([{ phrase: "a", steps: PLAY, source: "quiz" }]);
  assert.equal(pendingReview()?.items.length, 1);
  answerReview([]);
  assert.deepEqual(await wait, []);
  assert.equal(pendingReview(), null);
  const again = askReview([{ phrase: "b", steps: PLAY, source: "quiz" }]);
  stopTrain();
  assert.deepEqual(await again, []);
  setTraining(false);
});

test("a scheduled practice runs once a day after its time, never when off", () => {
  const s = parseSchedule('{"on":true,"at":"03:30","kind":"full"}');
  assert.deepEqual(s, { on: true, at: "03:30", kind: "full" });
  assert.deepEqual(parseSchedule("nonsense"), { on: false, at: "03:00", kind: "quick" });
  assert.deepEqual(parseSchedule('{"on":true,"at":"25:99"}'), { on: true, at: "03:00", kind: "quick" });
  const day = (h, m) => new Date(2026, 11, 25, h, m).getTime();
  assert.equal(dueSchedule(s, 0, day(3, 0)), false, "too early");
  assert.equal(dueSchedule(s, 0, day(3, 31)), true);
  assert.equal(dueSchedule(s, day(3, 31), day(9, 0)), false, "already ran today");
  assert.equal(dueSchedule({ ...s, on: false }, 0, day(9, 0)), false);
});
