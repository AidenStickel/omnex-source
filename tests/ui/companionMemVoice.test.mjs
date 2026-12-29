// Memory of you and lessons by voice: the phrases match their entries, the camera's "teach me about this" and the
// fun fact keep their meaning, "quiz me" stays trivia unless a lesson topic is due, and while a lesson runs "next",
// "repeat", "stop" and quiz answers (voice words, thumbs as yes / no, fingers as digits) reach the lesson.
// Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forms, matchCommand } from "../../src/lib/voice/commands.ts";
import { compilePhrase } from "../../src/lib/voice/catalog.ts";
import "../../src/lib/voice/v3/teachActions.ts";
import "../../src/lib/voice/cameraCommands.ts";
import "../../src/lib/voice/gameCommands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { COMPANION_MEM } from "../../src/lib/voice/companionCommandsMem.ts";
import { live, resetLive } from "../../src/lib/companion/live.ts";
import { usualWhat } from "../../src/lib/companion/memory/routine.ts";

installCompanion({ "companion.on": "1" });
beforeEach(() => {
  resetLive();
  live.on = true;
});

const op = (t) => {
  const s = matchCommand(t);
  return s?.action === "companion" ? [s.args.op, s.args.arg ?? ""] : s ? [s.action, String(s.args?.op ?? s.args?.game ?? "")] : null;
};

test("every memory and lesson example matches its own entry", () => {
  for (const e of COMPANION_MEM) {
    assert.ok(matchCommand(e.example), `no match: ${e.example}`);
    assert.ok(e.phrases.some((p) => compilePhrase(p).test(forms(e.example).n)), `not its own pattern: ${e.example}`);
  }
});

test("memory phrases", () => {
  assert.deepEqual(op("what's my usual start time"), ["memusual", "start time"]);
  assert.deepEqual(op("when do I usually take a break"), ["memusual", "take a break"]);
  assert.deepEqual(op("Bot, what's my usual music"), ["memusual", "music"]);
  assert.deepEqual(op("stop learning my routine"), ["memlearn", "off"]);
  assert.deepEqual(op("start learning my routine again"), ["memlearn", "on"]);
  assert.deepEqual(op("forget everything"), ["memwipe", ""]);
  assert.deepEqual(op("forget everything about me"), ["memwipe", ""]);
  assert.deepEqual(op("what do you remember about me"), ["recall", ""], "Part 1b's recall (now with his own memory)");
  assert.equal(usualWhat("start time"), "start");
  assert.equal(usualWhat("take a break"), "break");
  assert.equal(usualWhat("listen to"), "music");
  assert.equal(usualWhat("play games"), "games");
  assert.equal(usualWhat("anything"), "all");
});

test("forget that: the moment he just brought up, else the last thing you told him", () => {
  assert.notEqual(op("forget that")?.[0], "memforget", "nothing he brought up: forget keeps its old meaning");
  live.lastMoment = { id: "m1", at: Date.now() };
  assert.deepEqual(op("forget that"), ["memforget", ""]);
  live.lastMemory = { id: "x", text: "t", at: Date.now() + 5 };
  assert.deepEqual(op("forget that"), ["forgetmem", ""], "what you told him just now wins");
  live.lastMemory = null;
  live.lastMoment = { id: "m1", at: Date.now() - 5 * 60000 };
  assert.notEqual(op("forget that")?.[0], "memforget", "too long ago");
});

test("lesson phrases; the camera lesson, fun facts and trivia keep their meaning", () => {
  assert.deepEqual(op("show me how to calibrate the camera"), ["lessonshow", "calibrate the camera"]);
  assert.deepEqual(op("teach me how to use hand gestures"), ["lessonshow", "use hand gestures"]);
  assert.deepEqual(op("teach me about volcanoes"), ["lessonteach", "volcanoes"]);
  assert.deepEqual(op("give me a lesson on black holes"), ["lessonteach", "black holes"]);
  assert.deepEqual(op("quiz me again on volcanoes"), ["lessonquiz", "volcanoes"]);
  assert.deepEqual(op("quiz me again"), ["lessonquiz", ""]);
  assert.deepEqual(op("quiz me again on volcanoes in 3 days"), ["lessonagain", "volcanoes|3"]);
  assert.deepEqual(op("what lessons are there"), ["lessonlist", ""]);
  assert.deepEqual(op("stop the lesson"), ["lessonstop", ""]);
  assert.notEqual(op("teach me about this")?.[0], "lessonteach", "the camera's “teach me about this”");
  assert.notEqual(op("show me how this works")?.[0], "lessonshow");
  assert.deepEqual(op("teach me something new"), ["fact", ""], "still a fun fact");
  assert.notEqual(op("quiz me")?.[0], "lessonquiz", "quiz me stays the trivia game without a due lesson");
  live.lessonsDue = ["volcanoes"];
  assert.deepEqual(op("quiz me"), ["lessonquiz", ""], "a due lesson topic: its review quiz");
  live.lessonsDue = [];
  live.lessonTopics = ["volcanoes"];
  assert.deepEqual(op("quiz me on volcanoes"), ["lessonquiz", "volcanoes"]);
  assert.notEqual(op("quiz me on history")?.[0], "lessonquiz", "not a lesson topic: trivia");
});

test("while a lesson runs: next, back, repeat, stop and quiz answers by voice, thumbs and fingers", () => {
  assert.notEqual(op("next")?.[0], "lessonnext", "no lesson, no lesson next");
  live.lesson = "guided";
  assert.deepEqual(op("next"), ["lessonnext", ""]);
  assert.deepEqual(op("I did it"), ["lessonnext", ""]);
  assert.deepEqual(op("go back"), ["lessonback", ""]);
  assert.deepEqual(op("say that again"), ["lessonrepeat", ""]);
  assert.deepEqual(op("stop"), ["lessonstop", ""]);
  assert.notEqual(op("true")?.[0], "lessonanswer", "no question waits in a guided lesson");
  live.lesson = "quiz";
  live.quiz = "tf";
  assert.deepEqual(op("true"), ["lessonanswer", "true"]);
  assert.deepEqual(op("yes"), ["lessonanswer", "yes"], "a thumbs up arrives as yes");
  assert.deepEqual(op("no"), ["lessonanswer", "no"], "a thumbs down arrives as no");
  live.quiz = "mc";
  assert.deepEqual(op("3"), ["lessonanswer", "3"], "three fingers arrive as 3");
  assert.deepEqual(op("the second one"), ["lessonanswer", "the second 1"], "number words arrive as digits");
  assert.deepEqual(op("Bot, pacific"), ["lessonanswer", "pacific"]);
  assert.deepEqual(op("repeat the question"), ["lessonrepeat", ""]);
  assert.deepEqual(op("stop the quiz"), ["lessonstop", ""]);
});
