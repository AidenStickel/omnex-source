// Voice control 3: what it learns by itself on this computer, and the answers to its short questions.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../../src/lib/voice/v3/learning.ts";
import { CLOSE_MANY, SAVE_CHOICE, correctionOf, matchChoice, pickFromList, yesNo } from "../../src/lib/voice/v3/choice.ts";
import { EARCONS, earconMs } from "../../src/lib/voice/v3/sounds.ts";
import { fixVerb } from "../../src/lib/voice/v3/resolve.ts";

const day = (d, h = 9) => new Date(2026, 11, d, h, 0, 0).getTime();

test("corrections: remembered, counted, removable, and kept within limits", () => {
  let b = L.addCorrection(L.emptyBrain(), "Tai Pillow.", "type pillow", "fix", 1);
  b = L.addCorrection(b, "tai pillow", "type pillow", "yes", 2);
  assert.equal(b.corrections.length, 1);
  assert.equal(b.corrections[0].n, 2);
  assert.equal(L.correctionFor(b, "TAI pillow!"), "type pillow");
  assert.equal(L.correctionFor(L.removeCorrection(b, "tai pillow"), "tai pillow"), null);
  for (let i = 0; i < L.LIMITS.corrections + 20; i++) b = L.addCorrection(b, `heard ${i}`, "open notes", "fix", i);
  assert.equal(b.corrections.length, L.LIMITS.corrections);
  // Saying exactly the command is not a correction.
  assert.equal(L.addCorrection(L.emptyBrain(), "open notes", "open notes", "fix").corrections.length, 0);
});

test("the mistake log: what ran for what was heard; a fix counts it wrong and teaches the correction", () => {
  let b = L.emptyBrain();
  b = L.recordOutcome(b, "ok", 300, day(24));
  const r = L.logRun(b, "Tai Pillow", "Open the app notepad", day(24));
  b = L.recordOutcome(r.brain, "ok", 420, day(24));
  b = L.recordOutcome(b, "unsure", null, day(24));
  b = L.recordOutcome(b, "notFound", null, day(24));
  let out = L.readout(b, day(24));
  assert.equal(out.total, 4);
  assert.equal(out.accuracy, 100);
  assert.equal(out.askedAgain, 1);
  assert.equal(out.notFound, 1);
  assert.equal(out.medianMs, 420);
  b = L.markWrong(b, r.id, "type pillow", day(24));
  out = L.readout(b, day(24));
  assert.equal(out.accuracy, 50);
  assert.equal(L.mistakes(b)[0].fixed, "type pillow");
  assert.equal(L.correctionFor(b, "tai pillow"), "type pillow");
  // Marking the same run wrong twice doesn't count twice.
  assert.equal(L.readout(L.markWrong(b, r.id, "type pillow"), day(24)).accuracy, 50);
  const back = L.parseBrain(JSON.stringify(b));
  assert.equal(back.mistakes.length, 1);
  assert.equal(back.nextId, b.nextId);
  assert.deepEqual(L.parseBrain("not json"), L.emptyBrain());
});

test("facts: remember, use and forget", () => {
  const f = L.parseFact("Remember my game project is RovePlay.");
  assert.deepEqual(f, { key: "my game project", value: "RovePlay" });
  let b = L.addFact(L.emptyBrain(), f.key, f.value);
  assert.equal(L.applyFacts(b, "open my game"), "open roveplay");
  assert.equal(L.applyFacts(b, "open my game project"), "open roveplay");
  assert.equal(L.applyFacts(b, "open notepad"), "open notepad");
  assert.equal(L.parseForget("forget my game project"), "my game project");
  const out = L.forgetFact(b, "my game project");
  assert.equal(out.removed.value, "RovePlay");
  assert.equal(out.brain.facts.length, 0);
});

test("favorites and a morning routine noticed on 3 days, offered once", () => {
  let b = L.emptyBrain();
  for (const d of [20, 21, 22]) b = L.recordUse(b, [{ action: "open_app", args: { name: "Spotify" } }, { action: "open_app", args: { name: "VS Code" } }], day(d, 8));
  b = L.recordUse(b, [{ action: "open_project", args: { query: "RovePlay" } }], day(23, 15));
  assert.equal(L.favorite(b, "music").value, "Spotify");
  assert.equal(L.favorite(b, "project").value, "RovePlay");
  const r = L.noticedRoutine(b);
  assert.deepEqual(r, ["spotify", "vs code"]);
  b = L.markOffered(b, r);
  assert.equal(L.noticedRoutine(b), null);
});

test("timers survive a restart; missed ones are reported", () => {
  let b = L.emptyBrain();
  const a = L.addTimer(b, "5 minute timer", undefined, 1000);
  b = L.addTimer(a.brain, "Reminder", "check the build", 9000).brain;
  const back = L.parseBrain(JSON.stringify(b));
  const s = L.timersOnStart(back, 5000);
  assert.deepEqual(s.missed.map((t) => t.label), ["5 minute timer"]);
  assert.deepEqual(s.later.map((t) => t.text), ["check the build"]);
  assert.equal(L.removeTimer(back, a.timer.id).timers.length, 1);
});

test("answers to questions: yes/no in natural words, close options, save options, picking from a list", () => {
  for (const y of ["yes", "Yeah.", "yep", "sure", "do it", "go ahead", "OK", "confirm", "yes please"]) assert.equal(yesNo(y), "yes", y);
  for (const n of ["no", "nope", "cancel", "never mind", "stop", "don't"]) assert.equal(yesNo(n), "no", n);
  assert.equal(yesNo("purple monkey"), null);
  assert.equal(matchChoice("all of them", CLOSE_MANY), "all");
  assert.equal(matchChoice("just this one", CLOSE_MANY), "front");
  assert.equal(matchChoice("the front one", CLOSE_MANY), "front");
  assert.equal(matchChoice("list them", CLOSE_MANY), "list");
  assert.equal(matchChoice("never mind", CLOSE_MANY), "cancel");
  assert.equal(matchChoice("don't save", SAVE_CHOICE), "discard");
  assert.equal(matchChoice("save it", SAVE_CHOICE), "save");
  assert.equal(matchChoice("cancel", SAVE_CHOICE), "cancel");
  const titles = ["todo.txt - Notepad", "budget.txt - Notepad", "Untitled - Notepad"];
  assert.equal(pickFromList("number 2", titles), 1);
  assert.equal(pickFromList("the third one", titles), 2);
  assert.equal(pickFromList("two", titles), 1);
  assert.equal(pickFromList("the one called budget", titles), 1);
  assert.equal(pickFromList("number 9", titles), null);
  assert.equal(correctionOf("no, I said open Godot"), "open Godot");
  assert.equal(correctionOf("nope, close chrome"), "close chrome");
  assert.equal(correctionOf("no"), null);
});

test("sounds are short and distinct; a misheard first word is fixed", () => {
  const kinds = Object.keys(EARCONS);
  assert.ok(kinds.includes("listen") && kinds.includes("ok") && kinds.includes("error"));
  for (const k of kinds) assert.ok(earconMs(k) <= 250, k);
  assert.notDeepEqual(EARCONS.ok, EARCONS.error);
  assert.equal(fixVerb("opn notepad"), "open notepad");
  assert.equal(fixVerb("clothes notepad"), "close notepad");
  assert.equal(fixVerb("open notepad"), null);
  assert.equal(fixVerb("tai pillow"), null);
});
