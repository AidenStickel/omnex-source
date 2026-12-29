// Voice meaning ladder: ordinary wordings work on the first try, judged by what is happening on the PC,
// and guesses only act when they are sure and safe. Run: node --test tests/ui
// Spec: docs/superpowers/specs/2026-12-25-voice-meaning-ladder-design.md
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { rewriteSynonyms } from "../../src/lib/voice/v3/synonyms.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const ctx = (extra = {}) => ({ brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore(), ...extra });
const steps = (text, extra) => {
  const d = resolve(text, ctx(extra));
  assert.equal(d.kind, "run", `${text} → ${JSON.stringify(d)}`);
  return d.steps;
};

// ---------- Task 1: the synonym list ----------

test("“unpause” and friends play the music", () => {
  const play = [{ action: "media", args: { op: "play" } }];
  for (const t of ["unpause", "Unpause.", "un pause", "unpause the music", "keep playing", "resume the song", "continue the music", "carry on playing", "unfreeze the music", "keep it going"]) {
    assert.deepEqual(steps(t), play, t);
  }
  const d = resolve("unpause", ctx());
  assert.equal(d.via, "synonym");
});

test("“kill notepad”, “quit notepad” and “end notepad” close it", () => {
  const close = steps("close notepad");
  for (const t of ["kill notepad", "quit notepad", "end notepad", "terminate notepad", "get rid of notepad"]) assert.deepEqual(steps(t), close, t);
});

test("volume wordings", () => {
  const up = steps("volume up");
  for (const t of ["crank it up", "crank it", "pump up the volume", "make it louder", "raise the volume", "turn up the sound", "boost the volume"]) assert.deepEqual(steps(t), up, t);
  const down = steps("volume down");
  for (const t of ["make it quieter", "lower the volume", "turn down the sound", "less volume", "bring the volume down"]) assert.deepEqual(steps(t), down, t);
  const mute = steps("mute");
  for (const t of ["kill the sound", "silence the sound", "cut the audio", "sound off"]) assert.deepEqual(steps(t), mute, t);
});

test("media: skip, go back, hold", () => {
  assert.deepEqual(steps("skip this one"), steps("next song"));
  assert.deepEqual(steps("skip this track"), steps("next song"));
  assert.deepEqual(steps("go back a song"), steps("previous song"));
  assert.deepEqual(steps("last track"), steps("previous song"));
  assert.deepEqual(steps("hold the music"), steps("pause the music"));
  assert.deepEqual(steps("freeze the video"), steps("pause the music"));
});

test("windows: hide, blow up, bring back, fire up", () => {
  assert.deepEqual(steps("hide notepad"), steps("minimize notepad"));
  assert.deepEqual(steps("blow up notepad"), steps("maximize notepad"));
  assert.deepEqual(steps("make notepad full size"), steps("maximize notepad"));
  assert.deepEqual(steps("bring back notepad"), steps("restore notepad"));
  assert.deepEqual(steps("fire up spotify"), steps("open spotify"));
  assert.deepEqual(steps("boot up spotify"), steps("open spotify"));
  assert.deepEqual(steps("minimize everything"), steps("show desktop"));
});

test("pages, theme, timers and more", () => {
  assert.deepEqual(steps("head over to notes"), steps("go to notes"));
  assert.deepEqual(steps("jump to the code page"), steps("go to the code page"));
  assert.deepEqual(steps("lights out"), steps("dark mode"));
  assert.deepEqual(steps("night mode"), steps("dark mode"));
  assert.deepEqual(steps("day mode"), steps("light mode"));
  assert.deepEqual(steps("kill the timer"), steps("cancel my timers"));
  assert.deepEqual(steps("clear all my alarms"), steps("cancel my timers"));
  assert.deepEqual(steps("time left"), steps("how much time is left"));
  assert.deepEqual(steps("kill all agents"), steps("emergency stop"));
  assert.deepEqual(steps("grab a screenshot"), steps("take a screenshot"));
  assert.deepEqual(steps("snap the screen"), steps("take a screenshot"));
  assert.deepEqual(steps("begin a fresh conversation"), steps("new chat"));
  assert.deepEqual(steps("take that back"), steps("undo that"));
  assert.deepEqual(steps("one more time"), steps("do that again"));
  assert.deepEqual(steps("what can you do"), steps("help"));
  assert.deepEqual(steps("google cats"), steps("search the web for cats"));
  assert.deepEqual(steps("jot down buy milk"), steps("take a note buy milk"));
});

test("known wordings are left alone, and risky words aren't invented", () => {
  assert.equal(rewriteSynonyms("open notes"), null);
  assert.equal(rewriteSynonyms("volume up"), null);
  assert.equal(rewriteSynonyms(""), null);
  assert.equal(rewriteSynonyms("unpause"), "play");
  // "shut down" alone is not turned into anything (power stays an exact, asked-first command).
  assert.equal(rewriteSynonyms("shut down"), null);
  // A synonym never makes "unpause the music" into "pause the music".
  const d = resolve("unpause the music", ctx());
  assert.equal(d.kind, "run");
  assert.equal(d.steps[0].args.op, "play");
});

test("synonyms work inside a chain of commands", () => {
  const s = steps("unpause and then crank it up");
  assert.deepEqual(s.map((x) => [x.action, x.args.op]), [["media", "play"], ["volume", "up"]]);
});

// ---------- Task 2: what is happening on the PC ----------

const { applyContext, noteTimerRang, timerRinging, contextFrom } = await import("../../src/lib/voice/v3/context.ts");
const pc = (extra = {}) => ({ media: "none", openApps: [], timerRinging: false, ...extra });

test("“stop” with music playing pauses it and says so", () => {
  const d = resolve("stop", ctx({ pc: pc({ media: "playing" }) }));
  assert.equal(d.kind, "run");
  assert.ok(d.steps.some((s) => s.action === "media" && s.args.op === "pause"), JSON.stringify(d));
  assert.equal(d.picked, "Stopped the music.");
});

test("“stop” with a timer ringing stops the timer, not the music", () => {
  const d = resolve("stop", ctx({ pc: pc({ media: "playing", timerRinging: true }) }));
  assert.equal(d.kind, "run");
  assert.deepEqual(d.steps, [{ action: "stop", args: {} }]);
  assert.equal(d.picked, "Stopped the timer.");
});

test("“unpause” with nothing paused resumes the last thing played, or presses play", () => {
  const d = resolve("unpause", ctx({ pc: pc({ media: "none", lastMedia: "Daft Punk - One More Time" }) }));
  assert.equal(d.kind, "run");
  assert.deepEqual(d.steps, [{ action: "play_media", args: { query: "Daft Punk - One More Time" } }]);
  assert.match(d.picked, /Nothing was paused, so I played Daft Punk - One More Time/);
  // No session and nothing remembered: press play anyway (players without a Windows media session), and say so.
  const none = resolve("unpause", ctx({ pc: pc({ media: "none" }) }));
  assert.equal(none.kind, "run");
  assert.deepEqual(none.steps, [{ action: "media", args: { op: "play" } }]);
  assert.equal(none.picked, "Pressed play.");
  assert.deepEqual(steps("kill the music", { pc: pc({ media: "none" }) }), [{ action: "media", args: { op: "pause" } }]);
  // Paused: the play key resumes it, as before.
  assert.deepEqual(steps("unpause", { pc: pc({ media: "paused", lastMedia: "x" }) }), [{ action: "media", args: { op: "play" } }]);
});

test("play and pause don't flip what's already happening (the media key toggles)", () => {
  const playing = resolve("keep playing", ctx({ pc: pc({ media: "playing" }) }));
  assert.equal(playing.kind, "none");
  assert.equal(playing.reply, "It's already playing.");
  const paused = resolve("pause the music", ctx({ pc: pc({ media: "paused" }) }));
  assert.equal(paused.kind, "none");
  assert.equal(paused.reply, "It's already paused.");
});

test("“close it” is the window in front; “open it” is the last thing or asks", () => {
  const d = resolve("close it", ctx({ pc: pc({ frontApp: "Notepad" }) }));
  assert.equal(d.kind, "run");
  assert.deepEqual(d.steps[0].args, { op: "close", name: "Notepad" });
  assert.equal(d.picked, "Closing Notepad.");
  const open = resolve("open it", ctx({ pc: pc() }));
  assert.equal(open.kind, "run");
  assert.equal(open.steps[0].missing, "name");
});

test("unknown context changes nothing, and every other built-in is unchanged", () => {
  assert.deepEqual(steps("stop", { pc: pc({ media: "unknown" }) }), [{ action: "stop", args: {} }]);
  assert.deepEqual(steps("unpause", { pc: pc({ media: "unknown" }) }), [{ action: "media", args: { op: "play" } }]);
  for (const t of ["open settings", "volume up", "close notepad", "next song", "dark mode", "take a screenshot"]) {
    assert.deepEqual(steps(t, { pc: pc({ media: "playing", timerRinging: true, frontApp: "Notepad" }) }), steps(t), t);
  }
  const d = { kind: "run", steps: [{ action: "volume", args: { op: "up" } }], via: "built-in", text: "volume up" };
  assert.equal(applyContext(d, "volume up", pc({ media: "playing" })), d);
});

test("a timer counts as ringing for 30 s after it went off; the context reads Rust's answer", () => {
  noteTimerRang(1000);
  assert.equal(timerRinging(1000 + 29_000), true);
  assert.equal(timerRinging(1000 + 31_000), false);
  const c = contextFrom({ media: "paused", lastMedia: "Song", frontApp: null, openApps: ["Notepad"] }, { now: 100_000, lastCommand: "open notepad" });
  assert.deepEqual(c, { media: "paused", lastMedia: "Song", frontApp: undefined, openApps: ["Notepad"], timerRinging: false, lastCommand: "open notepad" });
  assert.equal(contextFrom(null, { now: 0 }).media, "unknown");
});

// ---------- Task 4: the async ladder, sureness and the guess setting ----------

const { understandMore, bars, saidDone, DEFAULT_SURENESS, parseGuessMode, parseSureness } = await import("../../src/lib/voice/v3/ladder.ts");
const { MeaningIndex } = await import("../../src/lib/voice/v3/meaning.ts");
const { FakeClock } = await import("../../src/lib/voice/v3/flow.ts");
const { fakeVec, fakeEmbed } = await import("./fakeEmbed.mjs");

const PLAY = [{ action: "media", args: { op: "play" } }];
const CLOSE_NOTEPAD = [{ action: "window", args: { op: "close", name: "notepad" } }];
async function index(list) {
  const ix = new MeaningIndex();
  await ix.build(list, fakeEmbed());
  return ix;
}
const NONE = { kind: "none", suggestions: [] };
const deps = (extra = {}) => ({ index: null, embed: fakeEmbed(), model: null, askAi: null, pc: pc(), mode: "guess", sureness: DEFAULT_SURENESS, risky: (s) => s.some((x) => x.action === "window"), ...extra });

test("a sure meaning-match acts in “guess” mode and says what it did; “ask” mode asks", async () => {
  const ix = await index([{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" }]);
  const d = await understandMore("play the music now", NONE, deps({ index: ix }));
  assert.equal(d.kind, "run", JSON.stringify(d));
  assert.deepEqual(d.steps, PLAY);
  assert.equal(d.via, "meaning match");
  assert.equal(d.say, "Played the music.");
  const a = await understandMore("play the music now", NONE, deps({ index: ix, mode: "ask" }));
  assert.equal(a.kind, "ask");
  assert.match(a.question, /Did you mean “play the music”/);
});

test("two close meanings ask; a risky best match asks even in “guess” mode", async () => {
  const ix = await index([{ phrase: "close the music app", steps: CLOSE_NOTEPAD, source: "builtin" }, { phrase: "pause the music app", steps: [{ action: "media", args: { op: "pause" } }], source: "builtin" }]);
  const tie = await understandMore("the music app", NONE, deps({ index: ix, risky: () => false }));
  assert.equal(tie.kind, "ask", JSON.stringify(tie));
  const ix2 = await index([{ phrase: "nuke notepad", steps: CLOSE_NOTEPAD, source: "learned" }, { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" }]);
  const risky = await understandMore("nuke notepad", NONE, deps({ index: ix2 }));
  assert.equal(risky.kind, "ask", JSON.stringify(risky));
  assert.deepEqual(risky.steps, CLOSE_NOTEPAD);
});

test("the sureness slider: a higher bar asks where a lower one acts", async () => {
  assert.ok(bars(9).score > bars(6).score && bars(6).score > bars(2).score);
  assert.ok(bars(9).margin > bars(2).margin);
  const ix = await index([{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" }]);
  const loose = await understandMore("play music loudly in the kitchen", NONE, deps({ index: ix, sureness: 1 }));
  const strict = await understandMore("play music loudly in the kitchen", NONE, deps({ index: ix, sureness: 10 }));
  assert.equal(loose.kind, "run", JSON.stringify(loose));
  assert.notEqual(strict.kind, "run", JSON.stringify(strict));
  assert.equal(parseSureness(undefined), DEFAULT_SURENESS);
  assert.equal(parseSureness("12"), 10);
  assert.equal(parseGuessMode(undefined), "guess");
  assert.equal(parseGuessMode("ask"), "ask");
});

test("embedding fails → the home AI answers; a slow AI gives up at 5 s; nothing running returns at once", async () => {
  const ix = await index([{ phrase: "play the music", steps: PLAY, source: "builtin" }]);
  const broken = async () => Promise.reject(new Error("The meaning model isn't running"));
  const ai = await understandMore("put some tunes on", NONE, deps({ index: ix, embed: broken, askAi: async () => PLAY }));
  assert.equal(ai.kind, "run");
  assert.equal(ai.via, "home AI");
  // The AI never answers: at 5 s (fake clock) it stops waiting; "Still thinking" fired at 1 s.
  const clock = new FakeClock();
  let slow = 0;
  const p = understandMore("put some tunes on", NONE, deps({ index: ix, embed: broken, askAi: () => new Promise(() => {}), clock, onSlow: () => slow++ }));
  await new Promise((r) => setImmediate(r));
  await clock.tick(1000);
  assert.equal(slow, 1);
  await clock.tick(4000);
  const late = await p;
  assert.ok(late.kind === "none" || late.kind === "ask", JSON.stringify(late));
  assert.equal(late.why, "The AI took too long.");
  // Neither the meaning model nor the home AI is there: back within 200 ms.
  const t0 = Date.now();
  const nothing = await understandMore("put some tunes on", NONE, deps({ index: ix, embed: broken, askAi: null }));
  assert.ok(Date.now() - t0 < 200, `${Date.now() - t0} ms`);
  assert.equal(nothing.kind, "none");
  const noAi = await understandMore("put some tunes on", NONE, deps({ embed: broken, askAi: async () => Promise.reject(new Error("NO_LOCAL_AI")) }));
  assert.equal(noAi.why, "No local AI is running to understand that.");
});

test("a meaning-match below the bar but close is offered as “Did you mean …?”", async () => {
  const ix = await index([{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" }]);
  const d = await understandMore("play music please", NONE, deps({ index: ix, sureness: 10, askAi: async () => null }));
  assert.equal(d.kind, "ask", JSON.stringify(d));
  assert.equal(d.candidate, "play the music");
});

test("an answer from the context check (“Nothing is paused”) is passed straight through", async () => {
  const d = await understandMore("unpause", { kind: "none", suggestions: [], reply: "Nothing is paused right now." }, deps({ askAi: async () => PLAY }));
  assert.equal(d.reply, "Nothing is paused right now.");
});

test("past-tense lines for what a guess did", () => {
  assert.equal(saidDone(PLAY), "Played the music.");
  assert.equal(saidDone([{ action: "media", args: { op: "pause" } }]), "Paused the music.");
  assert.equal(saidDone([{ action: "volume", args: { op: "up" } }]), "Turned the volume up.");
  assert.equal(saidDone([{ action: "open_page", args: { page: "notes" } }]), "Opened Notes.");
});

test("the Mic & switches sheet has “When I'm not sure” and the sureness slider; settings are read on start", async () => {
  const { readFileSync } = await import("node:fs");
  const sheet = readFileSync(new URL("../../src/components/voicepage/SwitchesSheet.tsx", import.meta.url), "utf8");
  assert.match(sheet, /Do the closest safe guess and say what I did/);
  assert.match(sheet, /Always ask “Did you mean…\?”/);
  assert.match(sheet, /aria-label="Sureness"/);
  const vc = readFileSync(new URL("../../src/components/VoiceControl.tsx", import.meta.url), "utf8");
  assert.match(vc, /applyLadderSettings\(raw\)/);
  const { applyLadderSettings, ladderPrefs } = await import("../../src/lib/voice/v3/ladderPrefs.ts");
  applyLadderSettings({ "device.voice.guessMode": "ask", "device.voice.sureness": "9" });
  assert.deepEqual(ladderPrefs(), { mode: "ask", sureness: 9 });
  applyLadderSettings({});
  assert.deepEqual(ladderPrefs(), { mode: "guess", sureness: 6 });
});

test("the controller: a stale plan is cleared when the answer is “none”, and the AI limit is 5 s", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../src/lib/voice/controller.ts", import.meta.url), "utf8");
  assert.match(src, /suggestions: sugg, plan: \[\] \}/);
  const { GIVE_UP_MS, SLOW_MS } = await import("../../src/lib/voice/v3/flow.ts");
  assert.equal(GIVE_UP_MS, 5000);
  assert.equal(SLOW_MS, 700, "Fast Brain step 1: something is said within 1 s");
});

test("the owner's small model, when used, decides the meaning-match rung", async () => {
  const { stepsKey } = await import("../../src/lib/voice/v3/meaning.ts");
  const ix = await index([{ phrase: "play the music", steps: PLAY, source: "builtin" }, { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" }]);
  const sure = { predict: () => ({ label: stepsKey([{ action: "volume", args: { op: "up" } }]), p: 0.95, second: 0.03 }) };
  const d = await understandMore("play the music now", NONE, deps({ index: ix, model: sure }));
  assert.equal(d.kind, "run");
  assert.equal(d.steps[0].action, "volume", "the model's answer wins over nearest-neighbour");
  const unsure = { predict: () => ({ label: stepsKey([{ action: "volume", args: { op: "up" } }]), p: 0.55, second: 0.35 }) };
  const a = await understandMore("play the music now", NONE, deps({ index: ix, model: unsure, askAi: async () => null }));
  assert.equal(a.kind, "ask");
});

test("odd synonyms fixed after review: kill the music pauses it; the computer is never closed as an app", async () => {
  const { rewriteSynonyms } = await import("../../src/lib/voice/v3/synonyms.ts");
  assert.equal(rewriteSynonyms("kill the music"), "pause the music");
  assert.equal(rewriteSynonyms("stop the song"), "pause the music");
  const shut = rewriteSynonyms("shut the computer down");
  assert.ok(shut === null || !/^close /.test(shut), `got ${shut}`);
  assert.equal(rewriteSynonyms("kill notepad"), "close notepad");
});
