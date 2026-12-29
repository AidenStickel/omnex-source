// Argus JARVIS brain, Task 1: the ability registry (universal abilities as tools).
// Run: node --test tests/ui/brainAbilities.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { coerceArgs, findAbility, MAX_DESCRIPTION, NAME_RE, riskOf, toOllamaTools, validateArgs } from "../../src/lib/argus/brain/abilities.ts";
import { allAbilities, fromAction, generateAbilities, HAND_MADE } from "../../src/lib/argus/brain/generated.ts";
import { ACTIONS } from "../../src/lib/voice/commands.ts";

const all = allAbilities();
const TYPES = new Set(["string", "number", "integer", "boolean", "array"]);
const fakeCtx = () => {
  const steps = [], phrases = [];
  return {
    steps, phrases,
    ctx: {
      step: async (st) => (steps.push(st), { ok: true, say: "Done.", undo: st.action === "volume" ? { action: "volume", args: { op: "set", level: "20" } } : undefined }),
      phrase: async (t, ro) => (phrases.push([t, ro]), { ok: true, say: `said ${t}` }),
      call: async () => [],
      now: () => 0,
    },
  };
};

test("every ability has a unique snake_case name, a short description and a valid schema", () => {
  assert.ok(all.length >= 60, `only ${all.length} abilities`);
  const names = new Set();
  for (const a of all) {
    assert.match(a.name, NAME_RE, a.name);
    assert.ok(!names.has(a.name), `duplicate ${a.name}`);
    names.add(a.name);
    assert.ok(a.description.length > 8 && a.description.length <= MAX_DESCRIPTION, `${a.name}: ${a.description.length} chars`);
    assert.equal(a.params.type, "object");
    for (const [k, p] of Object.entries(a.params.properties)) {
      assert.ok(TYPES.has(p.type), `${a.name}.${k}: ${p.type}`);
      if (p.enum) assert.ok(p.enum.length > 0, `${a.name}.${k} empty enum`);
    }
    for (const r of a.params.required ?? []) assert.ok(r in a.params.properties, `${a.name} requires unknown ${r}`);
    assert.ok(["safe", "undoable", "ask"].includes(a.risk));
  }
});

test("the hand-made groups cover apps, windows, sound, Spotify, time, notes, files, web, system, Omnex, memory and knowledge", () => {
  for (const n of ["open_app", "close_app", "window_control", "set_volume", "change_volume", "media_control", "play_music", "spotify_queue", "whats_playing", "set_timer", "set_reminder", "save_note", "find_file", "create_folder", "web_search", "web_lookup", "open_website", "pc_status", "lock_pc", "open_omnex_page", "show_panel", "camera_power", "hands_on_screen", "ask_owner", "remember", "recall", "forget", "search_my_stuff", "wiki_lookup", "undo_last", "whats_new"])
    assert.ok(findAbility(all, n), `missing ${n}`);
});

test("voice actions no hand-made ability covers are generated; voice control's own controls are not", () => {
  const gen = generateAbilities(ACTIONS, HAND_MADE);
  const names = gen.map((a) => a.name);
  assert.ok(names.includes("chat_delete") && names.includes("set_theme") && names.includes("run_automation"));
  for (const n of ["stop", "voice_sleep", "macro_create", "macro_list", "help", "open_app", "volume", "timer"]) assert.ok(!names.includes(n), `${n} should not be generated`);
  assert.equal(findAbility(all, "chat_delete").risk, "ask", "a confirm action always asks");
});

test("validateArgs rejects wrong types, missing and unknown arguments; coerceArgs fixes loose model answers", () => {
  const vol = findAbility(all, "set_volume");
  assert.equal(validateArgs(vol, { level: 40 }), null);
  assert.match(validateArgs(vol, {}), /Missing "level"/);
  assert.match(validateArgs(vol, { level: "loud" }), /must be a number/);
  assert.match(validateArgs(vol, { level: 400 }), /between/);
  assert.match(validateArgs(vol, { level: 40, foo: 1 }), /no "foo"/);
  assert.match(validateArgs(vol, null), /object/);
  assert.deepEqual(coerceArgs(vol, { level: "40%" }), { level: 40 });
  assert.deepEqual(coerceArgs(vol, '{"level":"55"}'), { level: 55 });
  const media = findAbility(all, "media_control");
  assert.deepEqual(coerceArgs(media, { op: "Pause" }), { op: "pause" });
  assert.match(validateArgs(media, { op: "rewind" }), /one of/);
  const ask = findAbility(all, "ask_owner");
  assert.equal(validateArgs(ask, { question: "Which?", choices: ["a", "b"] }), null);
  assert.match(validateArgs(ask, { question: "Which?", choices: "a, b" }), /list/);
});

test("toOllamaTools matches Ollama's tools format", () => {
  const t = toOllamaTools([findAbility(all, "open_app")]);
  assert.deepEqual(Object.keys(t[0]), ["type", "function"]);
  assert.equal(t[0].type, "function");
  assert.equal(t[0].function.name, "open_app");
  assert.equal(t[0].function.parameters.type, "object");
  assert.deepEqual(t[0].function.parameters.required, ["name"]);
  JSON.parse(JSON.stringify(toOllamaTools(all)));
});

test("delete, send, post and buy always ask, whatever an ability says", () => {
  const fake = { name: "delete_folder", description: "x", params: { type: "object", properties: {} }, risk: "undoable", run: async () => ({ ok: true }) };
  assert.equal(riskOf(fake, {}), "ask");
  assert.equal(riskOf({ ...fake, name: "send_email" }), "ask");
  assert.equal(riskOf(findAbility(all, "open_app"), { name: "x" }), "undoable");
  const win = fromAction(ACTIONS.find((a) => a.id === "press"));
  assert.equal(riskOf(win, { label: "Delete everything" }), "ask", "a risky button label asks (needsConfirm)");
  assert.equal(riskOf(win, { label: "Save" }), "undoable");
});

test("abilities run Omnex's own code: a voice step, a quiet phrase, and undo", async () => {
  const f = fakeCtx();
  const r = await findAbility(all, "set_volume").run({ level: 30 }, f.ctx);
  assert.deepEqual(f.steps[0], { action: "volume", args: { op: "set", level: "30" } });
  assert.ok(r.ok && typeof r.undo === "function");
  await r.undo();
  assert.equal(f.steps[1].args.level, "20");
  await findAbility(all, "whats_playing").run({}, f.ctx);
  assert.deepEqual(f.phrases[0], ["whats playing", true]);
  await findAbility(all, "play_music").run({ query: "lo-fi", app: "spotify" }, f.ctx);
  assert.deepEqual(f.steps[2], { action: "play_media", args: { query: "lo-fi", app: "spotify" } });
  const missing = await findAbility(all, "recall").run({ query: "x" }, f.ctx);
  assert.equal(missing.ok, false, "a driver ability with no helper says so");
});
