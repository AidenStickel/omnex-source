// "Understand any wording": the tool list the local model picks from is generated from the real command lists
// (never kept by hand), deterministic, and every intent renders back to itself. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { buildIntents, choiceSchema, intentLine, keyOf, ollamaTools, render, wordsOf, allowed } from "../../src/lib/voice/intent/tools.ts";

const env = await loadEnv();
const src = () => ({ catalog: env.K.CATALOG, actions: env.C.ACTIONS, match: env.C.matchCommand, norm: (s) => env.C.forms(s).n, compile: env.K.compilePhrase });
const list = buildIntents(src());

test("built from the live catalogs: hundreds of intents, unique readable ids, same list every time", () => {
  assert.ok(list.length > 300, `only ${list.length}`);
  assert.equal(new Set(list.map((i) => i.id)).size, list.length);
  for (const i of list) assert.match(i.id, /^[a-z0-9_]+$/);
  assert.deepEqual(buildIntents(src()).map(intentLine), list.map(intentLine));
});

test("covers every area: lights, media, volume, apps, camera, gestures, monitors, timers, briefings, weather", () => {
  const has = (action, part = "") => list.some((i) => i.action === action && i.key.includes(part));
  assert.ok(has("argus_control", "op=rgb_on"));
  assert.ok(has("argus_control", "arg=brighter"));
  assert.ok(has("media", "op=pause"));
  assert.ok(has("volume", "op=up"));
  assert.ok(has("open_app"));
  assert.ok(has("camera", "op=power"));
  assert.ok(has("camera", "op=ghub"));
  assert.ok(has("companion", "op=atalkmove"));
  assert.ok(has("timer") && has("reminder"));
  assert.ok(has("companion", "op=atalkbrief"));
  assert.ok(list.some((i) => /weather/.test(i.describe)));
});

test("every intent's template renders its example back to the same command", () => {
  for (const it of list) {
    const ex = it.examples[0];
    const st = env.C.matchCommand(ex);
    assert.ok(st, `${it.id}: example "${ex}" doesn't run`);
    // Slot values of the example, read back from the template.
    const re = new RegExp(`^${it.template.split(/\{\w+\}/).map((p) => p.replace(/[.*+?^$()|[\]\\]/g, "\\$&")).join("(.+?)")}$`);
    const m = env.C.forms(ex).n.match(re);
    assert.ok(m, `${it.id}: template "${it.template}" vs "${ex}"`);
    const vals = Object.fromEntries(it.slots.map((s, k) => [s, m[k + 1]]));
    assert.equal(keyOf(env.C.matchCommand(render(it.template, vals)), Object.values(vals)), it.key, it.id);
  }
});

test("never offers sending to an AI chat, typing, pressing keys or deleting", () => {
  for (const a of ["send_message", "new_chat", "type_text", "press_keys", "chat_delete", "delete_last_note", "macro_delete", "code_send"]) assert.ok(!list.some((i) => i.action === a), a);
  assert.equal(allowed({ action: "send_message", args: {} }), false);
  assert.equal(allowed({ action: "volume", args: { op: "up" } }), true);
});

test("a new catalog entry becomes an intent with no hand edits", () => {
  const extra = { group: "Test", describe: "Feed the cat", example: "feed the cat", phrases: ["feed [the] cat"], to: () => ({ action: "volume", args: { op: "mute", level: "7" } }) };
  const more = buildIntents({ ...src(), catalog: [extra, ...env.K.CATALOG], match: (p) => (/^feed (the )?cat$/.test(env.C.forms(p).n) ? extra.to() : env.C.matchCommand(p)) });
  assert.ok(more.some((i) => i.id === "feed_cat" && i.template === "feed the cat"));
});

test("slots: free-text details become {slots} (timer duration, reminder text, app name, light color)", () => {
  const find = (action, part = "") => list.find((i) => i.action === action && i.key.includes(part));
  assert.deepEqual(find("timer", "duration=\u0001").slots, ["duration"]);
  assert.deepEqual([...find("reminder").slots].sort(), ["duration", "text"]);
  assert.deepEqual(find("open_app", "name=\u0001").slots, ["name"]);
  assert.equal(render("set a timer for {duration}", { duration: " 5 minutes " }), "set a timer for 5 minutes");
  assert.deepEqual(wordsOf("(dim|set) [the] {n} lights 30"), ["dim", "set", "the", "lights"]);
});

test("tool and schema shapes for Ollama: one function per intent; the schema only allows the ids shown", () => {
  const few = list.slice(0, 5);
  const tools = ollamaTools(few);
  assert.equal(tools.length, 5);
  assert.equal(tools[0].type, "function");
  assert.equal(tools[0].function.name, few[0].id);
  const sch = choiceSchema(few);
  assert.deepEqual(sch.properties.intent.enum, [...few.map((i) => i.id), "chat", "none"]);
  assert.deepEqual(sch.required, ["intent", "sure"]);
});
