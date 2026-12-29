// Voice control round 2: the big built-in list, multi-step, follow-ups, slot filling, custom commands,
// everyday helpers and the speed pipeline (fake engines). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, matchCommand, needsConfirm } from "../../src/lib/voice/commands.ts";
import { CATALOG, catalogHelp, compilePhrase } from "../../src/lib/voice/catalog.ts";
import { calculate, convertUnits, formatDuration, numberWordsToDigits, parseDuration } from "../../src/lib/voice/everyday.ts";
import { fillSlot, isEcho, macroFrom, parseMacros, remember, splitParts, understand } from "../../src/lib/voice/smart.ts";
import { actThenSpeak, formatTimes, Timings } from "../../src/lib/voice/timing.ts";
import { trimSilence } from "../../src/lib/voice/audio.ts";

const m = (t) => matchCommand(t);
const expect = (t, action, args = {}) => {
  const s = m(t);
  assert.ok(s, `no match for "${t}"`);
  assert.equal(s.action, action, `"${t}" → ${s.action} ${JSON.stringify(s.args)}`);
  for (const [k, v] of Object.entries(args)) assert.equal(s.args[k], v, `"${t}" ${k}`);
  return s;
};

test("well over 150 built-in commands, each with an example that works", () => {
  const total = ACTIONS.length + CATALOG.length;
  assert.ok(total >= 150, `only ${total} commands`);
  for (const e of CATALOG) {
    const s = m(e.example);
    assert.ok(s, `catalog example "${e.example}" doesn't match`);
    assert.equal(s, s); // matched
    assert.ok(ACTIONS.some((a) => a.id === s.action), `"${e.example}" → unknown action ${s.action}`);
  }
  const help = catalogHelp();
  assert.equal(help.length, CATALOG.length);
  assert.ok(new Set(help.map((h) => h.group)).size >= 8, "grouped for help");
});

test("the phrase syntax: alternatives, optional words and slots", () => {
  const re = compilePhrase("(show|check) [me] [my] limits");
  for (const ok of ["show limits", "check my limits", "show me my limits"]) assert.match(ok, re);
  assert.doesNotMatch("open limits", re);
  const slot = compilePhrase("remind me to {text} in {duration}");
  assert.equal("remind me to call mom in 5 minutes".match(slot).groups.text, "call mom");
});

test("many phrasings per command", () => {
  for (const t of ["what time is it", "what's the time", "tell me the time"]) expect(t, "tell_time");
  for (const t of ["what's the date", "what day is it today", "what's today's date"]) expect(t, "tell_date");
  for (const t of ["set a timer for 5 minutes", "timer for ten minutes", "5 minute timer", "start a timer for an hour and a half"]) expect(t, "timer");
  for (const t of ["how much have I used today", "how many tokens did I use today", "what's my usage"]) expect(t, "usage_today");
  expect("when does my Claude limit reset", "limit_reset", { provider: "claude" });
  expect("when do my limits reset", "limit_reset");
  for (const t of ["try again", "regenerate the answer", "redo the last answer"]) expect(t, "regenerate");
  for (const t of ["thumbs up", "good answer", "I like that answer"]) expect(t, "ui_press", { labels: "Thumbs up" });
  for (const t of ["could you please show my limits", "hey can you show my limits for me", "show my limits please"]) expect(t, "open_page", { page: "usage" });
  expect("set volume to forty", "volume", { op: "set", level: "40" });
  expect("set the volume to seventy five percent", "volume", { level: "75" });
  expect("pick a number between one and ten", "random", { kind: "number", min: "1", max: "10" });
  expect("search my notes for groceries", "ui_type", { page: "notes", field: "Search notes", text: "groceries" });
  expect("allow it", "ui_press", { page: "code", labels: "Allow" });
  expect("rename this chat to trip plans", "chat_rename", { title: "trip plans" });
  expect("translate that to spanish", "send_message", { text: "Translate your last answer into spanish." });
  expect("what is 12 times 7", "calc");
  expect("convert 5 miles to km", "convert");
  expect("open file explorer", "open_app", { name: "file explorer" });
  expect("close this tab", "press_keys", { keys: "ctrl+w" });
  expect("snap this window left", "press_keys", { keys: "win+left" });
});

test("confirm rules hold for the new commands", () => {
  assert.equal(needsConfirm(m("delete this chat")), true);
  assert.equal(needsConfirm(m("allow it")), true, "Allow in Code");
  assert.equal(needsConfirm(m("deny it")), false);
  assert.equal(needsConfirm(m("commit the changes")), true);
  assert.equal(needsConfirm(m("close this tab")), true, "keys go to another program");
  assert.equal(needsConfirm(m("send files to my phone")), true, "sends outside Omnex");
  assert.equal(needsConfirm(m("delete my last note")), true);
  assert.equal(needsConfirm(m("forget the command work mode")), true);
  assert.equal(needsConfirm(m("what time is it")), false);
  assert.equal(needsConfirm(m("thumbs up")), false);
  assert.equal(needsConfirm(m("full screen")), false);
});

test("number words, durations, sums and units", () => {
  assert.equal(numberWordsToDigits("set volume to forty two"), "set volume to 42");
  assert.equal(numberWordsToDigits("one hundred and five"), "105");
  assert.equal(numberWordsToDigits("between one and ten"), "between 1 and 10");
  assert.equal(numberWordsToDigits("take a note"), "take a note");
  assert.equal(parseDuration("5 minutes"), 300);
  assert.equal(parseDuration("an hour and a half"), 5400);
  assert.equal(parseDuration("1 hour 20 minutes"), 4800);
  assert.equal(parseDuration("half an hour"), 1800);
  assert.equal(parseDuration("ninety seconds"), 90);
  assert.equal(parseDuration("soon"), null);
  assert.equal(formatDuration(4800), "1 hour 20 minutes");
  assert.equal(calculate("what is 12 times 7"), 84);
  assert.equal(calculate("15 percent of 80"), 12);
  assert.equal(calculate("2 to the power of 10"), 1024);
  assert.equal(calculate("(3 plus 4) times 2"), 14);
  assert.equal(calculate("square root of 81"), 9);
  assert.equal(calculate("what is the capital of france"), null);
  assert.equal(calculate("alert(1)"), null);
  assert.equal(calculate("12"), null, "a number alone is not a sum");
  assert.match(convertUnits("convert 5 miles to km").text, /8\.047 km/);
  assert.equal(Math.round(convertUnits("100 fahrenheit in celsius").value), 38);
  assert.equal(convertUnits("how many feet in 3 meters").value.toFixed(2), "9.84");
  assert.equal(convertUnits("convert 5 miles to kg"), null, "different kinds");
});

test("several commands in one sentence", () => {
  const a = understand("take a note call mom tomorrow and then open notes", {}, []);
  assert.equal(a.source, "multi");
  assert.deepEqual(a.steps.map((s) => s.action), ["new_note", "open_page"]);
  assert.equal(a.steps[0].args.text, "call mom tomorrow");
  const b = understand("open Chrome, go to youtube and search lofi", {}, []);
  assert.deepEqual(b.steps.map((s) => s.action), ["open_app", "open_website", "web_search"]);
  assert.equal(b.steps[1].args.browser, "chrome", "the site opens in the Chrome you just opened");
  assert.equal(b.steps[2].args.engine, "youtube", "search on the site you just opened");
  // "and" inside a note stays in the note.
  const c = understand("take a note buy bread and milk", {}, []);
  assert.equal(c.source, "single");
  assert.equal(c.steps[0].args.text, "buy bread and milk");
  assert.deepEqual(splitParts("volume up and next song"), ["volume up", "next song"]);
});

test("follow-ups use what you just did, for a few minutes", () => {
  const t0 = 1_000_000;
  let mem = remember({}, [{ action: "open_app", args: { name: "godot" } }], t0);
  assert.deepEqual(understand("close it", mem, [], t0 + 1000).steps[0], { action: "window", args: { op: "close", name: "godot" } });
  assert.equal(understand("minimize it", mem, [], t0 + 1000).steps[0].args.name, "godot");
  assert.deepEqual(understand("open it", mem, [], t0 + 1000).steps[0], { action: "open_app", args: { name: "godot" } });
  assert.equal(understand("do the same for blender", mem, [], t0 + 1000).steps[0].args.name, "blender");
  assert.equal(understand("do that again", mem, [], t0 + 1000).steps[0].args.name, "godot");
  // Too late: no follow-up any more.
  assert.notEqual(understand("close it", mem, [], t0 + 10 * 60_000).steps[0]?.args?.name, "godot");
  mem = remember(mem, [{ action: "open_website", args: { target: "youtube" } }], t0 + 2000);
  assert.deepEqual(understand("open it", mem, [], t0 + 3000).steps[0], { action: "open_website", args: { target: "youtube" } });
  // "undo" doesn't replace what follow-ups refer to.
  const after = remember(mem, [{ action: "undo", args: {} }], t0 + 4000);
  assert.equal(after.target.value, "youtube");
});

test("a missing detail is asked for, then filled from the answer", () => {
  const timer = m("set a timer");
  assert.equal(timer.missing, "duration");
  assert.match(timer.ask, /how long/i);
  assert.equal(fillSlot(timer, "ten minutes").args.duration, "ten minutes");
  assert.equal(fillSlot(timer, "banana"), null, "not a duration");
  assert.equal(fillSlot(timer, "never mind"), null, "cancelled");
  const app = m("open");
  assert.equal(app.missing, "name");
  assert.equal(fillSlot(app, "Godot.").args.name, "godot");
  assert.equal(m("take a note").missing, "text");
  assert.equal(m("switch to").ask, "Which app?");
  const vol = m("set the volume");
  assert.equal(fillSlot(vol, "40 percent").args.level, "40");
  const rem = m("remind me to call mom");
  assert.equal(rem.missing, "duration");
  assert.equal(fillSlot(rem, "in an hour").args.text, "call mom");
});

test("teach a custom command, use it, and rename it", () => {
  const teach = m("When I say work mode, open VS Code and open Chrome and open Godot");
  assert.equal(teach.action, "macro_create");
  assert.equal(needsConfirm(teach), false);
  const macro = macroFrom(teach);
  assert.equal(macro.phrase, "work mode");
  assert.deepEqual(macro.commands, ["open VS Code", "open Chrome", "open Godot"]);
  const used = understand("work mode", {}, [macro]);
  assert.equal(used.source, "macro");
  assert.deepEqual(used.steps.map((s) => s.args.name), ["vs code", "chrome", "godot"]);
  // A custom command never skips a step's own confirm (Voice control 3: closing goes through the close flow,
  // which asks for several windows or unsaved work; power changes still ask).
  const closer = macroFrom(m("when I say done for today, close chrome and restart the computer"));
  const steps = understand("done for today", {}, [closer]).steps;
  assert.deepEqual(steps.map((s) => needsConfirm(s)), [false, true]);
  const mem = remember({}, [teach]);
  assert.equal(mem.lastMacro, "work mode");
  assert.equal(m("call it focus instead").args.phrase, "focus");
  assert.deepEqual(parseMacros(JSON.stringify([macro, { bad: 1 }])), [macro]);
  assert.deepEqual(parseMacros("not json"), []);
});

test("echo of Omnex's own reply is not a command", () => {
  assert.ok(isEcho("opened notes", "Opened Notes."));
  assert.ok(isEcho("the capital of france is paris", "The capital of France is Paris, a city of light."));
  assert.ok(!isEcho("open settings", "Opened Notes."));
});

test("speed: the action finishes before the reply is spoken, and timings are measured", async () => {
  let clock = 0;
  const t = new Timings(() => clock);
  t.mark("speechEnd");
  clock = 120;
  t.mark("heard");
  clock = 125;
  t.mark("understood");
  t.via = "built-in";
  let spokenDone = false;
  let releaseSpeech;
  const { result, spoken } = await actThenSpeak(
    async () => {
      clock = 140;
      return "Opened Notes.";
    },
    () => new Promise((r) => (releaseSpeech = () => { spokenDone = true; r(); })),
  );
  t.mark("done");
  assert.equal(result, "Opened Notes.");
  assert.equal(spokenDone, false, "listening can start again while the reply plays");
  const s = t.summary();
  assert.deepEqual([s.heardMs, s.understoodMs, s.doneMs, s.totalMs], [120, 5, 15, 140]);
  assert.ok(s.totalMs < 1000, "a built-in command is done in under a second (fake engines)");
  assert.match(formatTimes(s), /heard 120 ms.*built-in.*total 140 ms/);
  releaseSpeech();
  await spoken;
  assert.equal(spokenDone, true);
});

test("silence is trimmed before hearing, so whisper reads less", () => {
  const rate = 16000;
  const s = new Float32Array(rate * 3);
  for (let i = rate; i < rate * 2; i++) s[i] = Math.sin(i / 5) * 0.3;
  const out = trimSilence(s, rate);
  assert.ok(out.length < rate * 1.5 && out.length > rate * 0.9, `kept ${out.length / rate} s`);
  assert.equal(trimSilence(new Float32Array(rate), rate).length, 0);
});
