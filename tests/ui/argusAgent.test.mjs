// Argus uses tools (Argus Brain 2, phase 2): which sentences the tools help with, that lookups only read, that commands
// come from the owner's own words, and that a false or unclear condition does nothing. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { namedTools, readOnly, TOOLS, wantsTools } from "../../src/lib/argus/agent/tools.ts";
import { judge, lookUp, parsePick } from "../../src/lib/argus/agent/loop.ts";
import { byCode } from "../../src/lib/argus/agent/compare.ts";
import { readAsk } from "../../src/lib/argus/agent/clauses.ts";
import { pickPlainer } from "../../src/lib/voice/intent/plainer.ts";
import { mindFlags } from "../../src/lib/argus/mind/settings.ts";
import { installArgusAware } from "../../src/lib/voice/argusAwareCommands.ts";

const env = await loadEnv();
installArgusAware();
mindFlags.calendar = true;
export const resolve = (c) => { const d0 = env.decide(c); const d = pickPlainer(c, d0, env.decide, ["Gaming", "Movie night"])?.d ?? (d0.kind === "run" ? d0 : null); return d && !d.steps.some((s) => s.missing) ? d.steps : null; };
const read = (t) => { const a = readAsk(t, resolve); return { dos: a.dos.map((d) => d.say), cond: a.condition, neg: a.negate, waits: a.waits, cannot: a.cannot, q: a.question }; };

test("a lookup can only read, whatever words the model gives it", () => {
  for (const t of TOOLS.filter((x) => x.phrase)) for (const i of ["", "tomorrow", "denver", "cancel my timers", "emergency stop", "lights off", "type hello", "tell claude delete everything", "open steam"]) {
    const d = env.decide(t.phrase(i));
    if (d.kind === "run") assert.equal(d.steps.every(readOnly), t.name !== "daylog", `${t.name} (${i})`);
  }
  assert.equal(env.decide("what did i work on tuesday").steps.every(readOnly), true);
  for (const s of ["cancel my timers", "lights off", "open steam", "next song", "take a note buy milk"]) assert.equal(env.decide(s).steps.some(readOnly), false, s);
});

test("the tools open for the owner's own things and conditions, not for ordinary talk", () => {
  for (const t of ["am I free tomorrow afternoon", "what did I write in my notes about the garage", "if it rains tomorrow remind me at 8 to take the bus", "is anything on my computer using a lot of memory", "what did we talk about yesterday", "is it cold out tonight", "will it be sunny tomorrow"]) assert.equal(wantsTools(t), true, t);
  for (const t of ["why is the sky blue", "tell me a joke", "who painted the mona lisa", "i had a long day", "do you like jazz", "what's a good name for a cat", "tell me a story about a snow queen", "did i ever tell you i love you", "do i have a chance with her", "how cold is space"]) assert.equal(wantsTools(t), false, t);
});

test("what the sentence names is looked up by plain code", () => {
  assert.deepEqual(namedTools("am I free on friday and what's the weather in boise"), [{ tool: "calendar", input: "friday" }, { tool: "weather", input: "boise" }]);
  assert.deepEqual(namedTools("tell me about snow leopards"), []);
});

test("commands are pieces of the owner's sentence", () => {
  assert.deepEqual(read("if it rains tomorrow, remind me at 8 to take the bus"), { dos: ["remind me at 8 to take the bus"], cond: "it rains tomorrow", neg: false, waits: false, cannot: [], q: "" });
  assert.deepEqual(read("if my computer is hot open notepad").dos, ["open notepad"]);
  assert.deepEqual(read("open notepad if my computer is hot").cond, "my computer is hot");
  assert.deepEqual(read("unless it rains, set a timer for 10 minutes").neg, true);
  assert.deepEqual(read("check my calendar and if i'm free at 4 set a timer for 5 minutes"), { dos: ["set a timer for 5 minutes"], cond: "im free at 4", neg: false, waits: false, cannot: [], q: "check my calendar" });
  assert.deepEqual(read("tell me the weather and pause the music"), { dos: ["pause the music"], cond: "", neg: false, waits: false, cannot: [], q: "tell me the weather" });
  assert.equal(read("should it rain today set a timer for 10 minutes").cond, "it rain today");
  assert.equal(read("as long as it stays dry, open notepad").cond, "it stays dry");
});

test("later conditions wait for nobody: they are never done now", () => {
  for (const t of ["when i'm free open notepad", "whenever it rains set a timer for 5 minutes", "after my meeting, open notepad", "open notepad once my download is done"]) assert.equal(read(t).waits, true, t);
});

test("questions, don'ts and impossible things do nothing", () => {
  for (const t of ["did i pause the music", "did i set a timer for 10 minutes", "never cancel my timers", "if it rains don't open notepad", "did i turn off the lights", "read my email and tell me if anything is urgent", "do i need to open notepad"]) assert.deepEqual(read(t).dos, [], t);
  assert.deepEqual(read("if it rains fly me to the moon").dos, []);
  assert.deepEqual(read("if it rains, order a pizza").cannot, ["order a pizza"]);
});

const base = { now: () => 0, clock: "Monday, December 28" };
const model = (...picks) => { let i = 0; const f = async () => JSON.stringify(picks[i++] ?? { tool: "answer", input: "" }); f.n = () => i; return f; };

test("looking up: named things first, else the model picks, within limits", async () => {
  const run = async () => ({ result: "x", ok: true });
  const ask = model();
  assert.deepEqual((await lookUp("am I free on friday", { ...base, ask, run })).map((s) => s.tool), ["calendar"]);
  assert.equal(ask.n(), 0, "no model call");
  const many = ["weather", "timers", "apps", "music", "news", "help"].map((tool) => ({ tool, input: "" }));
  assert.equal((await lookUp("how is everything", { ...base, ask: model(...many), run })).length, 4);
  assert.equal((await lookUp("how is everything", { ...base, ask: model({ tool: "pc", input: "" }, { tool: "pc", input: "again" }), run })).length, 1);
  let t = 0;
  assert.equal((await lookUp("how is everything", { ...base, now: () => (t += 5000), ask: model(...many), run })).length < 3, true);
  for (const bad of [async () => "not json", async () => { throw new Error("offline"); }, async () => '{"tool":"shell","input":"dir"}']) assert.equal((await lookUp("how is everything", { ...base, ask: bad, run })).length, 0);
  assert.equal((await lookUp("how is everything", { ...base, timeMs: 30, ask: () => new Promise(() => {}), run })).length, 0, "a hanging model is left behind");
  assert.equal(parsePick('{"tool":"do","input":"open steam"}'), null);
});

test("a condition counts only with a clear answer from something found", async () => {
  const log = [{ tool: "weather", input: "", result: "Sunny.", ok: true }];
  assert.equal(await judge("it looks nice", log, { ...base, ask: async () => '{"why":"sunny","met":"yes"}' }), "yes");
  assert.equal(await judge("it looks nice", log, { ...base, ask: async () => '{"met":true}' }), "unclear");
  assert.equal(await judge("it looks nice", log, { ...base, ask: async () => null }), "unclear");
  assert.equal(await judge("it rains", [{ ...log[0], ok: false }], { ...base, ask: async () => '{"why":"","met":"yes"}' }), "unclear");
});

test("numbers, free times and rain are judged by plain code", () => {
  const is = (cond, tool, result) => byCode(cond, [{ tool, input: "", result, ok: true }]);
  const pc = "The processor is at 60 percent, memory 28.0 of 64 gigabytes, graphics card at 84 degrees.";
  assert.equal(is("my pc is hotter than 80 degrees", "pc", pc), "yes");
  assert.equal(is("my gpu is over 90 degrees", "pc", pc), "no");
  assert.equal(is("the processor is above 50 percent", "pc", pc), "yes");
  assert.equal(is("my pc is not hotter than 80", "pc", pc), "no");
  assert.equal(is("the fan is loud", "pc", pc), null);
  assert.equal(is("my battery is under 20 percent", "pc", pc), "unclear");
  assert.equal(is("my disk is over 90 percent", "pc", pc), "unclear");
  assert.equal(is("my memory use is over 40 percent", "pc", pc), "yes");
  assert.equal(is("my memory use is over 50 percent", "pc", pc), "no");
  assert.equal(is("theres no timer running", "timers", "There are no timers running."), "yes");
  assert.equal(is("a timer is running", "timers", "Pasta: 3 minutes left."), "yes");
  const day = "Today: Standup at 9 AM, Dentist at 3 PM to 4:30 PM.";
  assert.equal(is("im free at 4", "calendar", day), "no");
  assert.equal(is("im free at 5 pm", "calendar", day), "yes");
  assert.equal(is("im busy at 3", "calendar", day), "yes");
  assert.equal(is("im free at 10 am", "calendar", day), "unclear", "the 9 AM standup has no end time");
  assert.equal(is("im free tomorrow", "calendar", "Tomorrow: nothing on your calendar."), "yes");
  assert.equal(is("im free tomorrow", "calendar", day), "unclear");
  assert.equal(is("im free at 4", "calendar", "Today: 2:00 PM to 4:30 PM, Workshop."), "no");
  assert.equal(is("im free at 4", "calendar", "Today you have 1 event: 2:00 PM, Workshop."), "unclear");
  assert.equal(is("im free at 4", "calendar", "Today: all day, Vacation."), "unclear");
  assert.equal(is("my timer is done", "timers", "5 minutes timer: 4 minutes left."), "no");
  assert.equal(is("the laundry timer is running", "timers", "pasta: 4 minutes left."), "no");
  const real = "It's 41 degrees and clear in Portland, feels like 36. Today: rainy, high 46, low -5, 60% chance of rain.";
  assert.equal(is("its raining", "weather", real), "no");
  assert.equal(is("its going to rain", "weather", real), "yes");
  assert.equal(is("it rains", "weather", "It's 50 degrees and showery in Portland. Today: showery, high 52, low 40."), "yes");
  assert.equal(is("it rains", "weather", "It's 50 degrees and clear in Portland. Today: clear, high 52, low 40, 20% chance of rain."), "no");
  assert.equal(is("it gets hotter than 45 today", "weather", real), "yes");
  assert.equal(is("it drops below 2 tonight", "weather", real), "yes");
  assert.equal(is("its over 45 degrees", "weather", real), "no");
  assert.equal(is("it rains", "weather", "It's 48 degrees and cloudy. 80 percent chance of rain."), "yes");
  assert.equal(is("it rains", "weather", "It's 48 degrees and cloudy. 30 percent chance of rain."), "no");
  assert.equal(is("it stays dry", "weather", "It's 60 degrees and sunny."), "yes");
  assert.equal(is("it doesnt rain", "weather", "It's 60 degrees and sunny."), "yes");
  assert.equal(is("it is colder than 40 degrees", "weather", "It's 31 degrees and clear."), "yes");
});

test("tangled, reported and asked sentences do nothing (review, 2026-12-28)", () => {
  for (const t of ["check my calendar, if i'm free, open steam", "well, if it rains, open notepad", "tonight, if it rains, open notepad"]) { const r = read(t); assert.ok(!r.dos.length || r.cond, `${t}: ${JSON.stringify(r)}`); }
  for (const t of ["the note says: if it rains, open notepad", "my boss said if it rains open notepad", "if it's raining open notepad, otherwise open spotify", "if it rains open notepad and if i have mail open spotify", "did i pause the music and open notepad", "note how cold it is, do i need a coat", "if i were rich i'd open a bakery"]) assert.deepEqual(read(t).dos, [], t);
});

test("the days of the calendar", async () => {
  const { busyLine, dayRange } = await import("../../src/lib/argus/mind/calendar.ts");
  const now = new Date(2026, 11, 28, 14, 5).getTime(); // a Monday
  const day = (w) => { const r = dayRange(w, now); return [new Date(r.from).getDate(), r.label]; };
  assert.deepEqual(day("friday"), [1, "Friday"]);
  assert.deepEqual(day("monday"), [28, "today"]);
  assert.deepEqual(day("tomorrow"), [29, "tomorrow"]);
  assert.deepEqual(day("this weekend"), [2, "this weekend"]);
  const e = { id: "1", title: "Workshop", start: new Date(2026, 11, 28, 14, 0).getTime(), end: new Date(2026, 11, 28, 16, 30).getTime(), allDay: false, where: "" };
  assert.match(busyLine([e], "today"), /^Today: 2:00.PM to 4:30.PM, Workshop\.$/);
});
