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
