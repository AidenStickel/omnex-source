// Voice extras: fixes from the whole-branch review (each test failed before its fix). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyBrain, dayKey } from "../../src/lib/voice/v3/learning.ts";
import { logFail, logOk } from "../../src/lib/voice/v3/turnLog.ts";
import { entriesIn, firstTryChart, sources, sourceOf, stepSpeed } from "../../src/lib/voice/v3/analytics.ts";
import { dueSchedule, parseSchedule } from "../../src/lib/voice/v3/practicePrefs.ts";
import { pickWinner, runBench } from "../../src/lib/voice/v3/bench.ts";
import { pickDownloads, stopAutopilot } from "../../src/lib/voice/v3/autopilot.ts";
import { setTraining, trainStatus as _ts } from "../../src/lib/voice/v3/trainControl.ts";
import * as tc from "../../src/lib/voice/v3/trainControl.ts";

const PLAY = [{ action: "media", args: { op: "play" } }];
const t = (via, heard = 100) => ({ heardMs: heard, understoodMs: 2, doneMs: 40, totalMs: heard + 42, via });

test("review 1: turning the autopilot off doesn't stop a practice the owner started", () => {
  setTraining(true, "Writing practice phrases 4/56…");
  stopAutopilot();
  assert.notEqual(tc.trainStatus, "Stopping…");
  setTraining(false);
});

test("review 3: a scheduled practice fires within 30 minutes of its time, not hours later", () => {
  const s = parseSchedule('{"on":true,"at":"03:00","kind":"full"}');
  const day = (h, m) => new Date(2026, 11, 25, h, m).getTime();
  assert.equal(dueSchedule(s, 0, day(3, 10)), true);
  assert.equal(dueSchedule(s, 0, day(9, 0)), false, "Omnex opened at 9 AM: the 3 AM practice is skipped");
  assert.equal(dueSchedule(s, 0, day(15, 0)), false, "turned on in the afternoon: waits for 3 AM");
});

test("review 4: the thinking benchmark checks the gate before every prompt", async () => {
  const b = { ...emptyBrain(), mistakes: [1, 2, 3].map((i) => ({ id: i, at: i, heard: `odd thing ${i}`, ran: "Play the music", via: "local AI" })) };
  let gates = 0;
  await runBench("thinking", { brain: b, quiz: [], thinkingModels: async () => [{ id: "m", name: "M", current: true, key: "lmstudio::m" }], understand: async () => "{}", gate: async () => void gates++ });
  assert.ok(gates >= 3, String(gates));
});

test("review 5: a 0% model never wins on speed alone", () => {
  const row = (model, passed, total, ms, current = false) => ({ model, name: model, passed, total, ms, current });
  assert.equal(pickWinner([row("a", 0, 20, 900, true), row("b", 0, 20, 100)]), null);
  assert.equal(pickWinner([row("a", 10, 20, 900, true), row("b", 10, 20, 100)]), null, "50% is below the floor for a speed win");
  assert.equal(pickWinner([row("a", 18, 20, 900, true), row("b", 18, 20, 100)])?.row.model, "b");
});

test("review 6: entries with no recorded step are 'not recorded', not 'asked you'", () => {
  assert.equal(sourceOf(undefined), "unknown");
  assert.equal(sourceOf(""), "unknown");
  assert.equal(sourceOf("asked"), "asked");
  assert.equal(sourceOf("did you mean"), "asked");
  const b = { ...emptyBrain(), mistakes: [{ id: 1, at: Date.now() - 1000, heard: "x", ran: "Y" }] };
  assert.equal(sources(entriesIn(b, "today")).unknown, 1);
});

test("review 7: “Did you mean …? → yes” is one utterance: counted once, not a first-try success", () => {
  const now = Date.now();
  let b = logFail(emptyBrain(), "play the musik", "unsure", t(""), now - 2000).brain;
  b = logOk(b, "play the musik", PLAY, t(""), now - 1000).brain;
  assert.equal(b.mistakes[1].via, "did you mean");
  const d = b.days[dayKey(now)];
  assert.deepEqual([d.total, d.ok], [1, 0], "the day counts the utterance once, as not understood first try");
  const today = firstTryChart(b, "today", now).find((x) => x.total);
  assert.deepEqual([today.total, today.ok], [1, 0]);
});

test("review 7: a run after a confirm or a missing detail is 'asked' and still counts as understood first try", () => {
  const now = Date.now();
  const b = logOk(emptyBrain(), "shut down the pc", [{ action: "power", args: { op: "shutdown" } }], t(""), now).brain;
  assert.equal(b.mistakes[0].via, "asked");
  assert.equal(b.days[dayKey(now)].ok, 1);
});

test("review 13: typed commands don't count as 0 ms hearing", () => {
  const b = logOk(emptyBrain(), "open notes", PLAY, t("built-in", 0), Date.now()).brain;
  assert.equal(b.mistakes[0].ms[0], null);
  assert.equal(stepSpeed(b.mistakes).hear.n, 0);
});

test("review 16: no download for a slot that has no model in use", () => {
  const rec = (id, sizeMb, score) => ({ model: { id, name: id, sizeMb, installed: false }, fit: { color: "green" }, score, current: false });
  assert.deepEqual(pickDownloads({ slots: [{ slot: "speaking", recs: [rec("big", 4096, 0.9)] }], jobs: [] }, 10), []);
});
