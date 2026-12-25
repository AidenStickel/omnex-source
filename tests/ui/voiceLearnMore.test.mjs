// Voice meaning ladder: where it learns from (spec section B, C). AI answers become rules after twice with no
// correction; "wrong" / "undo" undo and ask; the ✗ button; typed text learns like speech; watching 15 s after a
// failure links the phrase to what the owner did, used only after the same link twice. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { addCorrection, emptyBrain, learnFromAi, learnLink, logRun, markWrong, phrasingFor } from "../../src/lib/voice/v3/learning.ts";
import { applyVoiceSettings } from "../../src/lib/voice/v3/switches.ts";
import { isWrong } from "../../src/lib/voice/v3/choice.ts";
import { diffContext, endWatch, endWatchTyped, startWatch, WATCH_MS } from "../../src/lib/voice/v3/watch.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";
import { close, load, settle } from "../screens/harness.mjs";

after(close);
const PLAY = [{ action: "media", args: { op: "play" } }];
const ctx = (brain) => ({ brain, memory: {}, macros: [], learned: emptyStore() });

test("an AI answer seen twice with no correction becomes a rule; once is not enough; a correction blocks it", () => {
  let b = learnFromAi(emptyBrain(), "put the tunes back on", PLAY);
  assert.equal(phrasingFor(b, "put the tunes back on"), null);
  b = learnFromAi(b, "put the tunes back on", PLAY);
  assert.deepEqual(phrasingFor(b, "put the tunes back on"), PLAY);
  assert.equal(b.phrasings[0].source, "ai");
  // Corrected in between: never learned, even after more AI answers.
  let c = learnFromAi(emptyBrain(), "fire it up", PLAY);
  c = addCorrection(c, "fire it up", "open spotify", "fix");
  c = learnFromAi(learnFromAi(c, "fire it up", PLAY), "fire it up", PLAY);
  assert.equal(phrasingFor(c, "fire it up"), null);
  // Marked wrong from the log (no fix given) blocks it too.
  let d = learnFromAi(emptyBrain(), "do the thing", PLAY);
  const r = logRun(d, "do the thing", "Play");
  d = markWrong(r.brain, r.id, "");
  d = learnFromAi(learnFromAi(d, "do the thing", PLAY), "do the thing", PLAY);
  assert.equal(phrasingFor(d, "do the thing"), null);
});

test("a learned meaning never overrides a built-in", () => {
  let b = learnFromAi(emptyBrain(), "open notes", PLAY);
  b = learnFromAi(b, "open notes", PLAY);
  b = learnLink(learnLink(b, "open notes", PLAY), "open notes", PLAY);
  const d = resolve("open notes", ctx(b));
  assert.equal(d.kind, "run");
  assert.deepEqual(d.steps, [{ action: "open_page", args: { page: "notes" } }]);
  // A miss is still filled by it.
  let m = learnFromAi(learnFromAi(emptyBrain(), "spin the platter", PLAY), "spin the platter", PLAY);
  const hit = resolve("spin the platter", ctx(m));
  assert.equal(hit.kind, "run");
  assert.deepEqual(hit.steps, PLAY);
});

test("“wrong” and “undo” are recognised", () => {
  for (const t of ["wrong", "Wrong.", "that's wrong", "not that", "no that's wrong", "that was wrong", "undo", "undo that", "undo it"]) assert.ok(isWrong(t), t);
  for (const t of ["wrong window", "undo the last note", "open notes"]) assert.equal(isWrong(t), false, t);
});

test("watching after a failure: one clear change makes a link; two links make a rule; switch off learns nothing", () => {
  const before = { media: "paused", openApps: ["Notepad"], timerRinging: false, page: "chat" };
  assert.deepEqual(diffContext(before, { ...before, media: "playing" }), PLAY);
  assert.deepEqual(diffContext(before, { ...before, page: "notes" }), [{ action: "open_page", args: { page: "notes" } }]);
  assert.deepEqual(diffContext(before, { ...before, openApps: ["Notepad", "Spotify"] }), [{ action: "open_app", args: { name: "spotify" } }]);
  assert.deepEqual(diffContext(before, { ...before, openApps: [] }), [{ action: "window", args: { op: "close", name: "notepad" } }]);
  assert.equal(diffContext(before, before), null);
  assert.equal(diffContext(before, { ...before, media: "playing", page: "notes" }), null, "two changes are unclear");
  // The window: 15 s.
  startWatch("spin the platter", before, 1000);
  assert.equal(endWatch({ ...before, media: "playing" }, 1000 + WATCH_MS + 1), null);
  startWatch("spin the platter", before, 1000);
  const link = endWatch({ ...before, media: "playing" }, 1000 + 5000);
  assert.deepEqual(link, { said: "spin the platter", steps: PLAY });
  assert.equal(endWatch({ ...before, media: "playing" }, 1000 + 6000), null, "a watch ends once");
  let b = learnLink(emptyBrain(), link.said, link.steps);
  assert.equal(phrasingFor(b, "spin the platter"), null);
  b = learnLink(b, link.said, link.steps);
  assert.deepEqual(phrasingFor(b, "spin the platter"), PLAY);
  // A typed command in the voice box right after the failure links too.
  startWatch("make it groovy", before, 0);
  assert.deepEqual(endWatchTyped({ kind: "run", steps: PLAY, via: "built-in", text: "play" }, 2000), { said: "make it groovy", steps: PLAY });
  startWatch("make it groovy", before, 0);
  assert.equal(endWatchTyped({ kind: "none", suggestions: [] }, 2000), null);
  // "Learn from my corrections" off: nothing learned.
  applyVoiceSettings({ "device.voice.sw.learnFixes": "0" });
  assert.equal(learnLink(learnLink(emptyBrain(), "x y", PLAY), "x y", PLAY).phrasings.length, 0);
  assert.equal(learnFromAi(emptyBrain(), "x y", PLAY).phrasings.length, 0);
  applyVoiceSettings({});
});

// ---------- the controller: “wrong”, ✗, typed text ----------

globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");
const { VoiceController } = await load("src/lib/voice/controller.ts");

function make(extra = {}) {
  const heard = [];
  const calls = [];
  const answers = { hearing_transcribe: () => ({ text: heard.shift() ?? "", engine: "parakeet", ms: 90, confidence: 0.9 }), hearing_vocab_set: 0, voice3_store: "", voice3_app_names: [], voice3_windows: [], pc_action: ({ kind, args }) => ({ say: "Done.", undo: kind === "volume" ? { action: "volume", args: { op: "down" } } : null, args }), settings_set: null, settings_get_all: {}, voice_understand: () => new Promise(() => {}), ...extra };
  mockIPC(async (cmd, args) => {
    calls.push({ cmd, args });
    const a = answers[cmd];
    return a === undefined ? null : typeof a === "function" ? a(args) : a;
  });
  const c = new VoiceController();
  c.prefs = { ...c.prefs, enabled: true, speaking: "off", followUp: true, understanding: "local" };
  c.engines = { ...c.engines, wake: false, hotkey: true, hearing: "local", speaking: "off", understanding: { engine: "local", model: "lmstudio::qwen3.5-4b" } };
  c.openMic = async () => true;
  c.host = { page: "chat", settings: {}, setSetting: async () => {} };
  c.limits = { slow: 30, giveUp: 150, hear: 500, watchdog: 600, followUp: 400 };
  c.store.loaded = true;
  const say = async (text, wait = 30) => {
    heard.push(text);
    const p = c.ui.phase;
    await c.onSegment(new Float32Array(4800), p === "wake" ? "wake" : p === "working" || p === "speaking" ? "command" : p);
    await settle(wait);
  };
  return { c, say, sent: (cmd) => calls.filter((x) => x.cmd === cmd) };
}

test("“wrong” right after a command marks it wrong and asks what was meant; the answer is learned and runs", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("volume up");
  assert.equal(sent("pc_action").length, 1);
  await say("wrong");
  assert.equal(c.ui.phase, "ask", c.ui.reply);
  assert.match(c.ui.reply, /What did you mean/);
  await say("mute");
  assert.equal(c.store.brain.corrections.at(-1)?.heard, "volume up");
  assert.equal(c.store.brain.corrections.at(-1)?.meant, "mute");
  assert.equal(c.store.brain.mistakes.find((m) => m.heard === "volume up")?.fixed !== undefined, true);
  assert.ok(sent("pc_action").some((x) => x.args.kind === "volume" && x.args.args.op === "mute"));
});

test("the ✗ button learns what was meant for the last run", async () => {
  const { c, say } = make();
  await c.listen(false);
  await say("volume up");
  c.fixLast("play the music");
  assert.equal(c.store.brain.corrections.at(-1)?.heard, "volume up");
  assert.equal(c.store.brain.corrections.at(-1)?.meant, "play the music");
});

test("typed text learns like speech: an AI answer typed twice becomes a rule", async () => {
  const { c } = make({ voice_understand: () => JSON.stringify({ actions: [{ action: "media", args: { op: "play" } }], say: "" }) });
  await c.handleTyped("spin the platter");
  await settle(40);
  await c.handleTyped("spin the platter");
  await settle(40);
  assert.deepEqual(phrasingFor(c.store.brain, "spin the platter"), PLAY);
  assert.equal(c.store.brain.phrasings.at(-1).source, "ai");
});

test("the panel shows the ✗ next to the last action", async () => {
  const { readFileSync } = await import("node:fs");
  const vc = readFileSync(new URL("../../src/components/VoiceControl.tsx", import.meta.url), "utf8");
  assert.match(vc, /<WrongMark key=\{ui\.times\} onFix=\{\(m\) => ctl\.fixLast\(m\)\} \/>/);
  const { WrongMark } = await load("src/components/voice/WrongMark.tsx");
  assert.equal(typeof WrongMark, "function");
});

test("a live audio trial that made things worse puts the setting back by itself; a wake miss is counted", async () => {
  const { c, sent } = make();
  const { startTrial } = await load("src/lib/voice/v3/safety.ts");
  const { firstTry } = await load("src/lib/voice/v3/learning.ts");
  const { BRAIN_CHANGED } = await load("src/lib/voice/v3/brainStore.ts");
  let b = c.store.brain;
  for (let i = 0; i < 20; i++) b = firstTry(b, true);
  b = startTrial(b, "device.voice.micGain", "1", "1.5");
  for (let i = 0; i < 20; i++) b = firstTry(b, false);
  c.store.brain = b;
  window.dispatchEvent(new Event(BRAIN_CHANGED));
  await settle(20);
  assert.equal(c.store.brain.teach.trial, null);
  assert.ok(sent("settings_set").some((x) => x.args.key === "device.voice.micGain" && x.args.value === "1"), JSON.stringify(sent("settings_set")));
  c.wakeMissAt = Date.now();
  await c.listen(false);
  const day = Object.values(c.store.brain.days).at(-1);
  assert.equal(day.wakeMiss, 1);
});

test("the third time a request can't be done, a draft is made and the panel gets a note", async () => {
  const kept = {};
  const now = Date.now();
  const { c, say } = make({
    voice3_store: ({ kind, json }) => (json !== undefined && json !== null ? ((kept[kind] = json), "") : (kept[kind] ?? "")),
    voice_history_recent: [{ at: now - 60000, heard: "dim my lights", ok: false, plan: [] }, { at: now - 30000, heard: "dim my lights", ok: false, plan: [] }],
  });
  c.engines = { ...c.engines, understanding: null };
  const notes = [];
  const { VOICE_DRAFT } = await load("src/lib/voice/events.ts");
  const on = (e) => notes.push(e.detail.note);
  window.addEventListener(VOICE_DRAFT, on);
  await c.listen(false);
  await say("dim my lights", 150);
  window.removeEventListener(VOICE_DRAFT, on);
  const drafts = JSON.parse(kept.drafts ?? "[]");
  assert.equal(drafts.length, 1, JSON.stringify(kept));
  assert.equal(drafts[0].state, "waiting");
  assert.match(notes[0] ?? "", /You asked for “dim my lights” 3 times; I drafted it/);
});

test("review fix: “never mind” after “wrong” learns nothing and runs nothing", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("volume up");
  await say("wrong");
  assert.equal(c.ui.phase, "ask");
  const before = c.store.brain.corrections.length;
  const ran = sent("pc_action").length; // volume up, then its undo
  await say("never mind");
  assert.equal(c.store.brain.corrections.length, before);
  assert.equal(sent("pc_action").length, ran, "nothing more ran");
});
