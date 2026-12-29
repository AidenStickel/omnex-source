// Voice extras: the run log's new fields (ladder step, sureness, per-step times, failures) and the Analytics
// sheet's math (ranges, first try %, speed per step, top and most-failed commands, where answers came from,
// goals). Pure functions on fake brains. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyBrain, logRun, markWrong, parseBrain, recordOutcome, dayKey, LIMITS } from "../../src/lib/voice/v3/learning.ts";
import { testSet } from "../../src/lib/voice/v3/safety.ts";
import { logFail, logOk, noteSure, lastTurn, noteClip } from "../../src/lib/voice/v3/turnLog.ts";
import {
  buckets, DEFAULT_GOALS, entriesIn, firstTryChart, goalProgress, mostFailed, parseGoals, sourceOf, sources, stepSpeed, topCommands,
} from "../../src/lib/voice/v3/analytics.ts";

const NOW = new Date(2026, 11, 25, 15, 30).getTime();
const H = 3_600_000;
const PLAY = [{ action: "media", args: { op: "play" } }];
const t = (via, heard = 120, understood = 3, done = 40) => ({ heardMs: heard, understoodMs: understood, doneMs: done, totalMs: heard + understood + done, via });

test("a run keeps its ladder step, sureness and the time of each step", () => {
  const r = logOk(emptyBrain(), "play the music", PLAY, t("built-in"), NOW);
  const e = r.brain.mistakes[0];
  assert.equal(e.via, "built-in");
  assert.equal(e.sure, 100, "built-in rules are sure");
  assert.deepEqual(e.ms, [120, 3, 40, null]);
  assert.equal(e.failed, undefined);
  assert.equal(r.brain.days[dayKey(NOW)].ok, 1);
  assert.equal(lastTurn().heard, "play the music");
});

test("meaning-match sureness comes from the ladder; the home AI has none", () => {
  noteSure(83);
  let b = logOk(emptyBrain(), "resume the tunes", PLAY, t("meaning match"), NOW).brain;
  assert.equal(b.mistakes[0].sure, 83);
  b = logOk(b, "something odd", PLAY, t("local AI"), NOW).brain;
  assert.equal(b.mistakes[1].sure, undefined, "the AI gives no sureness, and the old note is used once only");
});

test("a failure is logged with what was heard and counted for the day", () => {
  const b = logFail(emptyBrain(), "tai pillow", "notFound", t(""), NOW).brain;
  assert.equal(b.mistakes[0].failed, "notFound");
  assert.equal(b.mistakes[0].ran, "");
  assert.equal(b.days[dayKey(NOW)].notFound, 1);
});

test("a recording saved for the command is linked to it", () => {
  noteClip("C:\\data\\voice\\commands\\20261225-153000-123.wav");
  const b = logOk(emptyBrain(), "play", PLAY, t("built-in"), NOW).brain;
  assert.equal(b.mistakes[0].clip, "20261225-153000-123");
  const b2 = logOk(b, "play", PLAY, t("built-in"), NOW).brain;
  assert.equal(b2.mistakes[1].clip, undefined, "used once");
});

test("fixing a failed entry leaves today's ok count alone and learns the fix", () => {
  let b = recordOutcome(emptyBrain(), "ok", 100, NOW);
  const f = logFail(b, "tai pillow", "notFound", t(""), NOW);
  b = markWrong(f.brain, f.id, "play the music", NOW);
  assert.equal(b.days[dayKey(NOW)].ok, 1);
  assert.equal(b.days[dayKey(NOW)].wrong, 0);
  assert.equal(b.corrections[0].meant, "play the music");
});

test("the test set skips failures nobody fixed, keeps fixed ones", () => {
  let b = logFail(emptyBrain(), "mumble", "notFound", t(""), NOW).brain;
  const f = logFail(b, "tai pillow", "notFound", t(""), NOW);
  b = markWrong(f.brain, f.id, "play the music", NOW);
  const set = testSet(b);
  assert.deepEqual(set.map((x) => x.said), ["tai pillow"]);
});

test("old entries without the new fields still parse and chart", () => {
  const b = parseBrain(JSON.stringify({ mistakes: [{ id: 1, at: NOW - H, heard: "open notes", ran: "Open Notes" }], days: { [dayKey(NOW)]: { total: 1, ok: 1, wrong: 0, unsure: 0, notFound: 0, ms: [] } } }));
  const e = entriesIn(b, "today", NOW);
  assert.equal(e.length, 1);
  assert.deepEqual(sources(e).unknown, 1, "no via: not recorded (review 6)");
  const s = stepSpeed(e);
  assert.equal(s.hear.median, null);
  assert.ok(firstTryChart(b, "7d", NOW).length === 7);
});

test("the run log keeps up to 1,000 entries and days for over a year", () => {
  assert.equal(LIMITS.mistakes, 1000);
  assert.ok(LIMITS.days >= 366);
  let b = emptyBrain();
  for (let i = 0; i < 1010; i++) b = logRun(b, `cmd ${i}`, "x", NOW).brain;
  assert.equal(b.mistakes.length, 1000);
});

test("day buckets: today by hour, 7 and 30 days by day, all time by week", () => {
  assert.equal(buckets("today", NOW).length, 24);
  assert.equal(buckets("7d", NOW).length, 7);
  assert.equal(buckets("30d", NOW).length, 30);
  const first = NOW - 20 * 86_400_000;
  assert.equal(buckets("all", NOW, first).length, 3);
  const b = buckets("today", NOW);
  assert.equal(b[0].start, new Date(2026, 11, 25).getTime());
  assert.equal(b[15].label, "15");
});

test("first try %: today from the run log, longer ranges from the day counts", () => {
  let b = emptyBrain();
  b = logOk(b, "play", PLAY, t("built-in"), NOW - 2 * 60_000).brain;
  b = logFail(b, "uh what", "notFound", t(""), NOW - 60_000).brain;
  const today = firstTryChart(b, "today", NOW);
  assert.deepEqual([today[15].total, today[15].pct], [2, 50]);
  const week = firstTryChart(b, "7d", NOW);
  assert.deepEqual([week[6].total, week[6].pct], [2, 50]);
  assert.equal(week[0].pct, null, "no commands that day");
});

test("speed per step: median and slowest", () => {
  let b = emptyBrain();
  for (const ms of [100, 200, 900]) b = logOk(b, "play", PLAY, t("built-in", ms, 2, 30), NOW).brain;
  const s = stepSpeed(entriesIn(b, "today", NOW));
  assert.deepEqual(s.hear, { median: 200, slowest: 900, n: 3 });
  assert.deepEqual(s.speak, { median: null, slowest: null, n: 0 });
});

test("top commands and most-failed commands", () => {
  let b = emptyBrain();
  for (let i = 0; i < 3; i++) b = logOk(b, "play", PLAY, t("built-in"), NOW).brain;
  b = logOk(b, "open notes", [{ action: "open_page", args: { page: "notes" } }], t("built-in"), NOW).brain;
  b = logFail(b, "tai pillow", "notFound", t(""), NOW).brain;
  b = logFail(b, "tai pillow", "unsure", t(""), NOW).brain;
  const e = entriesIn(b, "all", NOW);
  assert.equal(topCommands(e, 5)[0].n, 3);
  assert.deepEqual(mostFailed(e, 5)[0], { text: "tai pillow", n: 2 });
});

test("where answers came from", () => {
  assert.equal(sourceOf("built-in"), "builtin");
  assert.equal(sourceOf("built-in, several"), "builtin");
  assert.equal(sourceOf("follow-up"), "builtin");
  assert.equal(sourceOf("your command “work mode”"), "builtin");
  assert.equal(sourceOf("synonym"), "synonym");
  assert.equal(sourceOf("your correction"), "learned");
  assert.equal(sourceOf("your phrasing"), "learned");
  assert.equal(sourceOf("made for this computer"), "learned");
  assert.equal(sourceOf("context"), "context");
  assert.equal(sourceOf("meaning match"), "meaning");
  assert.equal(sourceOf("small model"), "smallModel");
  assert.equal(sourceOf("local AI"), "homeAI");
  assert.equal(sourceOf(""), "unknown");
  assert.equal(sourceOf("asked"), "asked");
});

test("goals: defaults, editing and progress", () => {
  assert.deepEqual(DEFAULT_GOALS, { firstTry: 95, builtinMs: 400, homeAiMs: 2000 });
  assert.deepEqual(parseGoals('{"firstTry":90}'), { ...DEFAULT_GOALS, firstTry: 90 });
  assert.deepEqual(parseGoals("broken"), DEFAULT_GOALS);
  assert.deepEqual(parseGoals('{"firstTry":500,"builtinMs":-3}'), DEFAULT_GOALS, "nonsense values fall back");
  let b = emptyBrain();
  b = logOk(b, "play", PLAY, t("built-in", 100, 2, 98), NOW).brain; // 200 ms total
  b = logOk(b, "odd", PLAY, t("local AI", 100, 3800, 100), NOW).brain; // 4 s
  const g = goalProgress(b, DEFAULT_GOALS, "today", NOW);
  const by = Object.fromEntries(g.map((x) => [x.key, x]));
  assert.equal(by.firstTry.pct, 100);
  assert.equal(by.builtinMs.met, true);
  assert.equal(by.homeAiMs.met, false);
  assert.equal(by.homeAiMs.pct, 50);
});

// ---------- Task 2: the ladder notes its step and sureness ----------

const { understandMore, DEFAULT_SURENESS } = await import("../../src/lib/voice/v3/ladder.ts");
const { MeaningIndex } = await import("../../src/lib/voice/v3/meaning.ts");
const { applyContext, contextFrom } = await import("../../src/lib/voice/v3/context.ts");
const { fakeEmbed } = await import("./fakeEmbed.mjs");
const { firstAudio, speakStart, bindTurnStore } = await import("../../src/lib/voice/v3/turnLog.ts");

test("a meaning-match answer carries its sureness into the log", async () => {
  const ix = new MeaningIndex();
  await ix.build([{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" }], fakeEmbed());
  const pc = contextFrom(null);
  const d = await understandMore("play the music now", { kind: "none", suggestions: [] }, { index: ix, embed: fakeEmbed(), model: null, askAi: null, pc, mode: "guess", sureness: DEFAULT_SURENESS, risky: () => false });
  assert.equal(d.via, "meaning match");
  const e = logOk(emptyBrain(), "play the music now", d.steps, t(d.via), NOW).brain.mistakes[0];
  assert.ok(typeof e.sure === "number" && e.sure > 50 && e.sure < 100, String(e.sure));
});

test("a meaning the context changed says so: the step is “context”", () => {
  const d = { kind: "run", steps: PLAY, via: "built-in", text: "play" };
  const r = applyContext(d, "play", { ...contextFrom(null), media: "none" });
  assert.equal(r.via, "context");
});

test("the reply's first sound is saved as the speaking time of the command it belongs to", () => {
  let b = logOk(emptyBrain(), "what time is it", [{ action: "tell_time", args: {} }], t("built-in"), NOW).brain;
  const store = { update: (fn) => void (b = fn(b)) };
  bindTurnStore(store);
  speakStart();
  firstAudio(performance.now() + 180);
  assert.ok(b.mistakes[0].ms[3] >= 170, JSON.stringify(b.mistakes[0].ms));
  firstAudio(performance.now() + 900);
  assert.ok(b.mistakes[0].ms[3] < 900, "counted once");
  bindTurnStore(null);
});
