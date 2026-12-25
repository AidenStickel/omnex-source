// The owner's own voice commands (Settings → Voice control): phrases with blanks, up to 20 steps from the voice
// action list, other phrasings, shortcut, schedule and event, the home AI's plan checked, clashes refused, and
// matching with blanks filled in. src/lib/voice/custom.ts, customStore.ts, learned.ts. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCustomSystem, checkCustomStep, cleanTemplate, fillSteps, groupsOf, isRisky, matchTemplate, parseCustomPlan, scheduleDue, scheduleText, slotsOf,
} from "../../src/lib/voice/custom.ts";
import { customProblem, makeCustom, nearDuplicate, putCustom } from "../../src/lib/voice/customStore.ts";
import { emptyStore, matchLearned, onLearnedUsed, parseLearned } from "../../src/lib/voice/learned.ts";

const yt = { action: "web_search", args: { query: "{thing}", engine: "youtube" } };

test("phrases keep their blanks, typed or not", () => {
  assert.equal(cleanTemplate("Search YouTube for {Thing}!"), "search youtube for {thing}");
  assert.equal(cleanTemplate("set a timer for {minutes:number} please"), "set a timer for {minutes:number} please");
  assert.equal(cleanTemplate("{thing}"), "", "not only blanks");
  assert.equal(cleanTemplate("open {a} and {a}"), "", "a blank only once");
  assert.equal(cleanTemplate("one two three four five six seven eight nine ten eleven"), "", "at most 10 words");
  assert.deepEqual(slotsOf("play {song} on {app:app}"), [{ name: "song", type: "text" }, { name: "app", type: "app" }]);
});

test("what was said fills the blanks", () => {
  assert.deepEqual(matchTemplate("Search YouTube for cat videos.", "search youtube for {thing}"), { thing: "cat videos" });
  assert.deepEqual(matchTemplate("set a timer for five minutes", "set a timer for {minutes:number} minutes"), { minutes: "5" });
  assert.equal(matchTemplate("set a timer for a while minutes", "set a timer for {minutes:number} minutes"), null);
  assert.equal(matchTemplate("search youtube", "search youtube for {thing}"), null);
  assert.deepEqual(fillSteps([yt], { thing: "lofi" }), [{ action: "web_search", args: { query: "lofi", engine: "youtube" } }]);
});

test("steps come only from the voice action list; blanks only where the phrase has them", () => {
  const slots = new Set(["thing"]);
  assert.deepEqual(checkCustomStep(yt, slots), yt);
  assert.equal(checkCustomStep(yt, new Set()), null, "a blank the phrase doesn't have");
  assert.equal(checkCustomStep({ action: "run_shell", args: { cmd: "rm -rf /" } }), null);
  assert.equal(checkCustomStep({ action: "open_app", args: {} }), null, "required detail missing");
  assert.equal(checkCustomStep({ action: "volume", args: { op: "louder" } }), null, "not one of the choices");
  assert.equal(checkCustomStep({ action: "macro_delete", args: { phrase: "x" } }), null, "no command-editing steps inside a routine");
  assert.ok(checkCustomStep({ action: "new_chat", args: { text: "plan my week" } }));
  assert.ok(checkCustomStep({ action: "open_page", args: { page: "settings" } }));
  assert.ok(checkCustomStep({ action: "press_keys", args: { keys: "ctrl+s" } }));
});

test("the home AI's plan is checked; one bad step rejects it", () => {
  const ok = parseCustomPlan('<think>x</think>```json\n{"actions":[{"action":"open_app","args":{"name":"steam"}},{"action":"volume","args":{"op":"set","level":"30"}},{"action":"web_search","args":{"query":"{thing}","engine":"youtube"}}]}\n```', "game time {thing}");
  assert.equal(ok.ok, true);
  assert.equal(ok.steps.length, 3);
  assert.equal(parseCustomPlan('{"actions":[{"action":"open_app","args":{"name":"steam"}},{"action":"format_disk","args":{}}]}', "x y").ok, false);
  assert.equal(parseCustomPlan('{"actions":[]}', "x y").ok, false);
  assert.equal(parseCustomPlan("nope", "x y").ok, false);
  const many = JSON.stringify({ actions: Array.from({ length: 21 }, () => ({ action: "media", args: { op: "next" } })) });
  assert.match(parseCustomPlan(many, "skip a lot").error, /more than 20/);
  const sys = buildCustomSystem();
  assert.match(sys, /at most 20/);
  assert.ok(!/macro_delete/.test(sys) && /web_search/.test(sys));
});

test("saving refuses clashes with built-ins, quick commands and other commands' phrases or phrasings", () => {
  let store = emptyStore();
  const game = makeCustom("game time", [{ action: "open_app", args: { name: "steam" } }, { action: "volume", args: { op: "set", level: "30" } }], "mine", { alts: ["game on now"] });
  assert.equal(customProblem(store, game), null);
  store = putCustom(store, game);
  assert.match(customProblem(store, makeCustom("game on now", [{ action: "media", args: { op: "play" } }], "mine")), /already used by “game time”/);
  assert.match(customProblem(store, makeCustom("open settings", [{ action: "media", args: { op: "play" } }], "mine")), /built-in/);
  assert.match(customProblem(store, makeCustom("work mode", [{ action: "media", args: { op: "play" } }], "mine"), [{ phrase: "work mode", commands: ["open notes"] }]), /quick commands/);
  assert.match(customProblem(store, makeCustom("my thing {x}", [{ action: "web_search", args: { query: "{y}" } }], "mine")), /Step 1/);
  assert.match(customProblem(store, makeCustom("x y", Array.from({ length: 21 }, () => ({ action: "media", args: { op: "next" } })), "mine")), /20 steps/);
  // Editing keeps its own phrase.
  assert.equal(customProblem(store, { ...game, note: "edited" }, [], "game time"), null);
  assert.equal(nearDuplicate(store, "game times"), "game time");
});

test("custom commands save, load and match: phrase, other phrasings and blanks, 20 steps, usage counted", () => {
  const routine = Array.from({ length: 20 }, (_, i) => ({ action: "media", args: { op: i % 2 ? "next" : "play" } }));
  let store = putCustom(emptyStore(), makeCustom("party mode", routine, "mine", { alts: ["start the party"], hotkey: "ctrl+alt+p", schedule: { days: [5, 6], time: "20:00" }, event: "game_start" }));
  store = putCustom(store, makeCustom("search youtube for {thing}", [yt], "mine"));
  store = putCustom(store, makeCustom("ask about {topic}", [{ action: "new_chat", args: { text: "Tell me about {topic}" } }], "auto", { on: false, status: "suggested" }));
  const back = parseLearned(JSON.stringify(store));
  assert.deepEqual(back.commands.map((c) => c.phrase), ["party mode", "search youtube for {thing}", "ask about {topic}"]);
  const party = back.commands[0];
  assert.equal(party.steps.length, 20);
  assert.deepEqual([party.origin, party.alts, party.hotkey, party.schedule, party.event], ["mine", ["start the party"], "ctrl+alt+p", { days: [5, 6], time: "20:00" }, "game_start"]);
  const used = [];
  onLearnedUsed((p) => used.push(p));
  try {
    assert.equal(matchLearned("start the party", back)?.phrase, "party mode");
    assert.deepEqual(matchLearned("Search YouTube for lofi beats", back)?.steps, [{ action: "web_search", args: { query: "lofi beats", engine: "youtube" } }]);
    assert.equal(matchLearned("ask about rome", back), null, "suggested ones wait for the OK");
  } finally {
    onLearnedUsed(null);
  }
  assert.deepEqual(used, ["party mode", "search youtube for {thing}"]);
  // A tampered entry is dropped: a shell step, or 21 steps.
  const bad = parseLearned(JSON.stringify({ commands: [{ phrase: "evil", origin: "mine", on: true, steps: [{ action: "shell", args: { cmd: "x" } }] }, { phrase: "long", origin: "mine", on: true, steps: [...routine, routine[0]] }], targets: {} }));
  assert.equal(bad.commands.length, 0);
});

test("groups, risk, schedules", () => {
  assert.deepEqual(groupsOf({ kind: "group", steps: [yt, yt], origin: "mine" }), ["Made by me", "Routines", "Websites"]);
  assert.deepEqual(groupsOf({ kind: "app", steps: [{ action: "open_app", args: { name: "x" } }] }), ["Apps"]);
  assert.deepEqual(groupsOf({ kind: "project", steps: [{ action: "open_target", args: { target: "project:x" } }], origin: "auto" }), ["Made by Omnex", "Projects"]);
  assert.equal(isRisky([{ action: "open_app", args: { name: "x" } }, yt]), false);
  assert.equal(isRisky([{ action: "window", args: { op: "close", name: "notepad" } }]), true);
  assert.equal(isRisky([{ action: "type_text", args: { text: "hi" } }]), true);
  assert.equal(isRisky([{ action: "power", args: { op: "lock" } }]), true);
  const fri2000 = new Date(2026, 11, 25, 20, 0, 10); // a Friday
  assert.equal(scheduleDue({ days: [5], time: "20:00" }, fri2000), true);
  assert.equal(scheduleDue({ days: [5], time: "20:00" }, fri2000, fri2000.getTime() - 5_000), false, "once a minute");
  assert.equal(scheduleDue({ days: [1], time: "20:00" }, fri2000), false);
  assert.equal(scheduleText({ days: [1, 2, 3, 4, 5], time: "09:00" }), "Weekdays at 09:00");
  assert.equal(scheduleText({ days: [0, 1, 2, 3, 4, 5, 6], time: "18:30" }), "Every day at 18:30");
});
