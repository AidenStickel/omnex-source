// "Understand any wording": a model's pick is checked before anything runs. Unknown intents, missing or unsaid
// slots, phrases that run something else and ungrounded app names are all rejected. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { checkChoice, parseChoice, slotSaid } from "../../src/lib/voice/intent/check.ts";

const env = await loadEnv();
const L = env.layer.intentLists();
const by = (action, part = "") => L.intents.find((i) => i.action === action && i.key.includes(part));
const lightsOn = by("argus_control", "op=rgb_on");
const openApp = by("open_app", "name=\u0001");
const timer = by("timer", "duration=\u0001");
const shown = [lightsOn, openApp, timer];

test("parses strict JSON, thinking, fences and tool calls", () => {
  assert.deepEqual(parseChoice({ content: '{"intent":"lights_on","slots":{},"sure":0.9}' }), { intent: "lights_on", slots: {}, sure: 0.9 });
  assert.equal(parseChoice({ content: '<think>hmm</think>```json\n{"intent":"x","sure":7}\n```' }).sure, 0.7);
  assert.deepEqual(parseChoice({ content: "", tool_calls: [{ function: { name: "set_timer", arguments: { duration: "5 minutes" } } }] }), { intent: "set_timer", slots: { duration: "5 minutes" }, sure: 0.8 });
  assert.equal(parseChoice({ content: "not json" }), null);
  assert.equal(parseChoice({ content: "Sure thing!", tool_calls: [] }).intent, "chat");
});

test("a valid pick runs exactly like the built-in phrase", () => {
  const c = checkChoice({ intent: lightsOn.id, slots: {}, sure: 0.9 }, shown, "i can't see anything", env.decide);
  assert.equal(c.ok && c.kind, "run");
  assert.deepEqual(c.steps[0], { action: "argus_control", args: { op: "rgb_on" } });
  const t = checkChoice({ intent: timer.id, slots: { duration: "15 minutes" }, sure: 1 }, shown, "time 15 minutes for the pasta", env.decide);
  assert.equal(t.ok && t.steps[0].action, "timer");
  assert.equal(t.steps[0].args.duration, "15 minutes");
});

test("rejects unknown actions, actions that weren't shown, and chat/none pass through", () => {
  assert.equal(checkChoice({ intent: "format_hard_drive", slots: {}, sure: 1 }, shown, "format it", env.decide).ok, false);
  const notShown = by("media", "op=pause");
  assert.equal(checkChoice({ intent: notShown.id, slots: {}, sure: 1 }, shown, "pause", env.decide).ok, false);
  assert.equal(checkChoice(null, shown, "x", env.decide).ok, false);
  assert.deepEqual(checkChoice({ intent: "chat", slots: {}, sure: 0.8 }, shown, "why is the sky blue", env.decide), { ok: true, kind: "chat", sure: 0.8 });
});

test("rejects bad args: a missing slot, an over-long one, and one that wasn't said", () => {
  assert.equal(checkChoice({ intent: timer.id, slots: {}, sure: 1 }, shown, "set a timer", env.decide).ok, false);
  assert.equal(checkChoice({ intent: timer.id, slots: { duration: "x".repeat(300) }, sure: 1 }, shown, "set a timer", env.decide).ok, false);
  // The small model filled a city nobody said ("is it gonna rain today" → Chicago).
  const r = checkChoice({ intent: openApp.id, slots: { name: "notepad" }, sure: 1 }, shown, "Tai Pillow", env.decide);
  assert.equal(r.ok, false);
  assert.match(r.error, /said|grounded/);
  // Slots it doesn't have are dropped, not fatal.
  assert.equal(checkChoice({ intent: lightsOn.id, slots: { what: "here" }, sure: 1 }, shown, "make it brighter in here", env.decide).ok, true);
});

test("slot words must come from the sentence (numbers in words count)", () => {
  assert.equal(slotSaid("spotify", "open spot a fly"), true);
  assert.equal(slotSaid("3", "hop onto monitor three"), true);
  assert.equal(slotSaid("chicago", "is it gonna rain today"), false);
  assert.equal(slotSaid("the", "the"), false);
});
