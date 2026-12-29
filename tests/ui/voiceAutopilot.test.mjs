// Voice extras, goal 13: the Self-improve autopilot (owner approved 2026-12-25). Runs only while the PC is idle
// and not in Game mode, pauses the moment the owner is back, downloads at most one model at a time up to the
// size limit (10 GB), switches models only through the slot test (with a note), and its practice keeps the
// safety net (a change that lowers the score is rolled back). Fakes only. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueJobs, idleOk, parseApState, pickDownloads, runJob, superviseStep, turnOnState, DEFAULT_MAX_GB, parseMaxGb, AUTO_DOWNLOAD_GB, askText, needsOk } from "../../src/lib/voice/v3/autopilot.ts";
import fs from "node:fs";
import { benchAndRecommend } from "../../src/lib/voice/v3/benchReal.ts";
import { trainYourself } from "../../src/lib/voice/v3/train.ts";
import { reviewFor } from "../../src/lib/voice/v3/practicePrefs.ts";
import { emptyBrain, logRun } from "../../src/lib/voice/v3/learning.ts";
import { MeaningIndex } from "../../src/lib/voice/v3/meaning.ts";
import { dueRecap } from "../../src/lib/voice/v3/proof.ts";
import { fakeEmbed } from "./fakeEmbed.mjs";

const H = 3_600_000;
const DAY = 24 * H;
const at = (d, h) => new Date(2026, 11, d, h).getTime();

test("idle gating: only after 10 minutes without input, never in Game mode or while practising", () => {
  assert.equal(idleOk({ idleSecs: 900, gameMode: false }, false), true);
  assert.equal(idleOk({ idleSecs: 120, gameMode: false }, false), false);
  assert.equal(idleOk({ idleSecs: 900, gameMode: true }, false), false);
  assert.equal(idleOk({ idleSecs: 900, gameMode: false }, true), false, "already practising");
});

test("what is due: nightly at night (or after 36 h), weekly, monthly; turning it on starts the clocks", () => {
  const s = turnOnState(at(25, 12));
  assert.deepEqual(dueJobs(s, at(25, 13)), [], "not at midday on the first day");
  assert.deepEqual(dueJobs(s, at(26, 2)), ["nightly"]);
  assert.deepEqual(dueJobs({ ...s, nightly: at(26, 2) }, at(26, 14)), [], "ran last night");
  assert.deepEqual(dueJobs({ ...s, nightly: at(26, 2) }, at(27, 15)), ["nightly"], "missed nights catch up after 36 h");
  assert.deepEqual(dueJobs({ ...s, nightly: at(26, 2) }, at(25, 12) + 7 * DAY + H), ["weekly"], "weekly also covers that night's practice");
  assert.deepEqual(dueJobs({ nightly: at(26, 2), weekly: at(26, 2), monthly: at(25, 12) }, at(25, 12) + 31 * DAY), ["monthly", "weekly"]);
  assert.deepEqual(parseApState("junk"), { nightly: 0, weekly: 0, monthly: 0, schedule: 0 });
});

test("pause the moment the owner is back; resume only once idle again", () => {
  const calls = [];
  const ctl = { paused: false, pause: () => (calls.push("pause"), (ctl.paused = true)), resume: () => (calls.push("resume"), (ctl.paused = false)), isPaused: () => ctl.paused };
  superviseStep({ idleSecs: 700, gameMode: false }, ctl);
  assert.deepEqual(calls, []);
  superviseStep({ idleSecs: 3, gameMode: false }, ctl);
  assert.deepEqual(calls, ["pause"]);
  superviseStep({ idleSecs: 20, gameMode: false }, ctl);
  assert.deepEqual(calls, ["pause"], "still here");
  superviseStep({ idleSecs: 90, gameMode: true }, ctl);
  assert.deepEqual(calls, ["pause"], "Game mode keeps it paused");
  superviseStep({ idleSecs: 90, gameMode: false }, ctl);
  assert.deepEqual(calls, ["pause", "resume"]);
});

const rec = (id, sizeMb, score, extra = {}) => ({ model: { id, name: id, sizeMb, installed: false, source: "huggingface" }, fit: { color: "green" }, score, current: false, ...extra });
const board = (recs, jobs = []) => ({ slots: [{ slot: "hearing", recs }], jobs });

test("downloads: at most one at a time, within the size limit, only models that fit and beat the current one", () => {
  assert.equal(DEFAULT_MAX_GB, 10);
  assert.equal(parseMaxGb("abc"), 10);
  assert.equal(parseMaxGb("4"), 4);
  const cur = rec("now", 500, 0.6, { current: true, model: { id: "now", name: "now", sizeMb: 500, installed: true } });
  const picks = pickDownloads(board([cur, rec("big", 12 * 1024, 0.95), rec("good", 3 * 1024, 0.8), rec("ok", 1024, 0.7), rec("red", 900, 0.99, { fit: { color: "red" } })]), 10);
  assert.deepEqual(picks.map((p) => p.model), ["good"], "one, the best that fits under 10 GB");
  assert.deepEqual(pickDownloads(board([cur, rec("big", 12 * 1024, 0.95)]), 10), [], "12 GB is over the limit");
  assert.deepEqual(pickDownloads(board([cur, rec("big", 12 * 1024, 0.95)]), 20).map((p) => p.model), ["big"], "the owner raised the limit");
  assert.deepEqual(pickDownloads(board([cur, rec("good", 3 * 1024, 0.8)], [{ stage: "downloading" }]), 10), [], "one is already downloading");
  assert.deepEqual(pickDownloads(board([cur, rec("worse", 300, 0.5)]), 10), [], "not better");
});

test("a benchmark winner is switched only through its test, with a note saying how to put it back", async () => {
  const rows = [{ model: "a", name: "A", passed: 6, total: 10, ms: 400, current: true }, { model: "b", name: "Whisper B", passed: 9, total: 10, ms: 500, current: false }];
  const notes = [];
  const switched = [];
  const io = { switchTo: async (slot, model) => (switched.push([slot, model]), { report: { applied: true, message: "Better." } }), note: (t) => notes.push(t), changed: () => {} };
  const out = await benchAndRecommend("hearing", { brain: emptyBrain(), quiz: [], hearing: async () => rows }, true, io);
  assert.deepEqual(switched, [["hearing", "b"]]);
  assert.equal(out.switched, true);
  assert.match(notes[0], /Autopilot switched hearing to Whisper B.*Put it back any time: Voice → Models → Put back/);
  const failed = { ...io, switchTo: async () => ({ report: { applied: false, message: "It did worse on the slot test." } }) };
  notes.length = 0;
  const no = await benchAndRecommend("hearing", { brain: emptyBrain(), quiz: [], hearing: async () => rows }, true, failed);
  assert.equal(no.switched, false);
  assert.match(notes[0], /didn't switch: It did worse on the slot test/);
  notes.length = 0;
  await benchAndRecommend("hearing", { brain: emptyBrain(), quiz: [], hearing: async () => rows }, false, io);
  assert.equal(switched.length, 1, "without the autopilot it only recommends");
});

test("autopilot practice skips review but keeps the safety net: a change that lowers the score is rolled back", async () => {
  const PLAY = [{ action: "media", args: { op: "play" } }];
  const UP = [{ action: "volume", args: { op: "up" } }];
  const BASE = [{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "turn the volume up", steps: UP, source: "builtin" }, { phrase: "open settings", steps: [{ action: "open_page", args: { page: "settings" } }], source: "builtin" }];
  const ix = new MeaningIndex();
  await ix.build(BASE, fakeEmbed());
  const brain = logRun(emptyBrain(), "play the music loud", "Play").brain;
  const write = async (system, text) => (/turn the volume up/.test(text) ? JSON.stringify({ items: [{ n: 2, say: ["play the music loud please", "play the music very loud please"] }] }) : null);
  const logged = [];
  const lines = await runJob("nightly", {
    practice: async (kind) => {
      assert.equal(kind, "quick");
      const review = reviewFor(kind, "always", true) ? async () => [] : undefined;
      assert.equal(review, undefined, "nobody is there to tick boxes");
      const r = await trainYourself({ brain, index: ix, examples: BASE, oldQuiz: [], embed: fakeEmbed(), write, decide: (t) => (t === "play the music" ? PLAY : t === "turn the volume up" ? UP : null), macros: [], apps: [], projects: [], sureness: 6, audio: { wakeSensitivity: 4, endPauseMs: 450, micGain: 1 }, now: 1, review });
      assert.equal(r.learned, 0);
      return `Put back: ${r.rolledBack.join("; ")}`;
    },
    retrain: async () => "Retrained.",
    log: (l) => logged.push(l),
  });
  assert.match(lines.join(" "), /Put back: 2 new wordings/);
  assert.deepEqual(logged, lines);
});

test("weekly and monthly jobs, and a failed step doesn't stop the rest", async () => {
  const did = [];
  const deps = {
    practice: async (k) => (did.push(`practice ${k}`), "practised"),
    retrain: async () => "retrained",
    selfMade: async () => { did.push("self-made"); throw new Error("no AI"); },
    bench: async (k) => (did.push(`bench ${k}`), { note: k === "thinking" ? "Benchmark: X" : null, switched: false }),
    downloads: async () => (did.push("downloads"), null),
    log: () => {},
  };
  const w = await runJob("weekly", deps);
  assert.deepEqual(did, ["practice full", "self-made"]);
  assert.match(w.join(" "), /Making commands didn't work: no AI/);
  did.length = 0;
  const m = await runJob("monthly", deps);
  assert.deepEqual(did, ["bench hearing", "bench thinking", "bench voice", "downloads"]);
  assert.ok(m.includes("Benchmark: X"));
});

test("the weekly Inbox recap lists what the autopilot did that week", () => {
  const first = at(1, 9);
  let b = emptyBrain();
  b = { ...b, days: { "2026-12-01": { total: 4, ok: 3, wrong: 0, unsure: 0, notFound: 1, ms: [] } } };
  b = { ...b, teach: { ...b.teach, log: [{ at: first + DAY, what: "Autopilot: practised: 3 new wordings" }, { at: first + 2 * DAY, what: "Autopilot: switched hearing to Whisper B" }, { at: first + DAY, what: "Rolled back 2 practice wordings" }] } };
  const r = dueRecap(b, first + 7 * DAY + H);
  assert.ok(r);
  assert.match(r.text, /Autopilot: practised: 3 new wordings; switched hearing to Whisper B\./);
});

test("downloads over 5 GB ask first (owner's autonomy rule, 2026-12-28); up to 5 GB go ahead", () => {
  assert.equal(AUTO_DOWNLOAD_GB, 5);
  assert.equal(needsOk(3 * 1024), false);
  assert.equal(needsOk(5 * 1024), false, "exactly 5 GB is fine");
  assert.equal(needsOk(5 * 1024 + 1), true);
  assert.equal(needsOk(9.5 * 1024), true, "the old 10 GB limit no longer means automatic");
  assert.equal(needsOk(0), true, "an unknown size asks");
  assert.match(askText({ name: "Big model", slot: "thinking", sizeMb: 7 * 1024 }), /Big model \(7\.0 GB\) would make thinking better\. Downloads over 5 GB wait for your OK/);
  const src = fs.readFileSync(new URL("../../src/lib/voice/v3/autopilot.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("downloads: async () => {"), src.indexOf("chatTune:"));
  assert.ok(body.indexOf("needsOk(pick.sizeMb)") > 0 && body.indexOf("needsOk(pick.sizeMb)") < body.indexOf("modelSlots.download("), "asks before it could download");
});
