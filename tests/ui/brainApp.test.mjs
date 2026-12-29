// Argus JARVIS brain on the real voice controller (fake recognizer, fake PC, fake Ollama through Tauri's mock IPC):
// a sentence no command list knows is understood by the brain and done with Omnex's own code; two asks in one
// sentence run both; a risky ability waits for a spoken yes; reflexes and exact built-ins never wait for the model.
// Run: node --test tests/ui/brainApp.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, settle } from "../screens/harness.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");
const { VoiceController } = await load("src/lib/voice/controller.ts");
const { installConvo } = await load("src/lib/convo/runtime.ts");

const call = (name, args = {}) => ({ function: { name, arguments: args } });

function make(turns, raw = {}, extra = {}) {
  const heard = [];
  const calls = [];
  let turn = 0;
  const answers = {
    hearing_transcribe: () => ({ text: heard.shift() ?? "", engine: "parakeet", ms: 90, confidence: 0.9 }),
    hearing_vocab_set: 0,
    voice3_store: "",
    voice3_app_names: ["Notepad", "Spotify", "RovePlay"],
    pc_action: ({ kind, args }) => ({ say: kind === "open_app" ? `Opened ${args.name}.` : "Done.", undo: null }),
    settings_set: null,
    settings_get_all: raw,
    argus_models: ["qwen3:4b", "qwen4:35b-a3b"],
    argus_brain_turn: () => turns[Math.min(turn++, turns.length - 1)],
    argus_intent: () => ({ content: JSON.stringify({ kind: "chat" }), tool_calls: [] }),
    voice_understand: () => new Promise(() => {}),
    ...extra,
  };
  mockIPC(async (cmd, args) => {
    calls.push({ cmd, args });
    const a = answers[cmd];
    if (a === undefined) return null;
    return typeof a === "function" ? a(args) : a;
  });
  const c = new VoiceController();
  c.prefs = { ...c.prefs, enabled: true, speaking: "off", followUp: true, understanding: "local" };
  c.engines = { ...c.engines, wake: false, hotkey: true, hearing: "local", speaking: "off", understanding: { engine: "local", model: "ollama::qwen3:4b" } };
  c.openMic = async () => true;
  c.host = { page: "chat", settings: {}, setSetting: async () => {} };
  c.limits = { slow: 30, giveUp: 150, hear: 500, watchdog: 600, followUp: 400 };
  c.store.loaded = true;
  c.apps = ["Notepad", "Spotify", "RovePlay"];
  installConvo(c, raw);
  const VOICED = Float32Array.from({ length: 48000 }, (_, i) => 0.2 * Math.sin(i / 7));
  const say = async (text, wait = 250) => {
    heard.push(text);
    const p = c.ui.phase;
    await c.onSegment(VOICED, p === "wake" ? "wake" : p === "working" || p === "speaking" ? "command" : p);
    await settle(wait);
  };
  const sent = (cmd) => calls.filter((x) => x.cmd === cmd);
  return { c, say, sent };
}

test("a sentence no command knows is understood by the brain and done with Omnex's code", async () => {
  const { c, say, sent } = make([{ content: "", tool_calls: [call("open_app", { name: "RovePlay" })] }, { content: "RovePlay is opening, sir.", tool_calls: [] }], { "device.voice.localModel": "ollama::qwen3:4b" });
  await c.listen(false);
  await say("get my little game thing going would you", 1500);
  const turns = sent("argus_brain_turn");
  // One clear action that reports what it did ends without a second model pass (brain speed fix, 2026-12-28).
  assert.ok(turns.length >= 1, `brain turns: ${turns.length}`);
  assert.equal(turns[0].args.model, "qwen3:4b", "the fast brain (the voice model setting) goes first");
  assert.ok(turns[0].args.tools.some((t) => t.function.name === "open_app"));
  assert.ok(sent("pc_action").some((x) => x.args.kind === "open_app" && x.args.args.name === "RovePlay"), JSON.stringify(sent("pc_action")));
  assert.ok(c.ui.reply && !/not sure|couldn/i.test(c.ui.reply), `reply: ${c.ui.reply}`);
});

test("two asks in one sentence run both, in order", async () => {
  const { c, say, sent } = make([{ content: "", tool_calls: [call("change_volume", { direction: "down" }), call("open_app", { name: "Spotify" })] }, { content: "Done, sir.", tool_calls: [] }]);
  await c.listen(false);
  await say("turn the music down and open spotify");
  const kinds = sent("pc_action").map((x) => x.args.kind);
  assert.deepEqual(kinds.filter((k) => k === "volume" || k === "open_app"), ["volume", "open_app"], JSON.stringify(kinds));
});

test("a risky ability asks out loud and does nothing without a yes", async () => {
  const { c, say, sent } = make([{ content: "", tool_calls: [call("lock_pc")] }, { content: "Very well.", tool_calls: [] }]);
  await c.listen(false);
  await say("lock it all down im heading out");
  assert.match(c.ui.reply, /Shall I lock the computer/);
  await say("no");
  assert.ok(!sent("pc_action").some((x) => x.args.kind === "power"), "nothing locked");
});

test("reflexes and exact built-ins never wait for the brain; the brain off sends nothing to it", async () => {
  const { c, say, sent } = make([{ content: "x", tool_calls: [] }]);
  await c.listen(false);
  await say("volume up", 120);
  await say("open notepad", 120);
  const mine = sent("argus_brain_turn").filter((x) => /volume up|open notepad/.test(JSON.stringify(x.args.messages)));
  assert.deepEqual(mine.map((x) => x.args.messages.at(-1).content), []);
  assert.ok(sent("pc_action").some((x) => x.args.kind === "open_app"));
  const off = make([{ content: "x", tool_calls: [] }], { "device.argus.brain.on": "0" });
  await off.c.listen(false);
  await off.say("get my little game thing going would you", 150);
  assert.equal(off.sent("argus_brain_turn").length, 0);
});

test("a big goal: a spoken plan, then a background job with its own panel and a report", async () => {
  const plan = { content: JSON.stringify({ steps: ["Open the downloads folder", "Make a folder for old files"] }), tool_calls: [] };
  const { c, say, sent } = make([{ content: "", tool_calls: [call("open_folder", { place: "downloads" })] }, { content: "Downloads is open and tidy, sir.", tool_calls: [] }], {}, { argus_intent: () => plan });
  await c.listen(false);
  await say("clean up my downloads", 4200);
  const turns = sent("argus_brain_turn");
  assert.ok(turns.length >= 2, `job turns: ${turns.length}`);
  assert.equal(turns[0].args.model, "qwen4:35b-a3b", "a job thinks with the smart brain");
  // The plan rides in the note next to the request, so the system prompt stays the same (brain speed fix).
  assert.match(turns[0].args.messages.map((m) => m.content).join("\n"), /background job\. The plan: 1\. Open the downloads folder/);
  assert.ok(sent("pc_action").some((x) => x.args.kind === "open_folder"), JSON.stringify(sent("pc_action").map((x) => x.args.kind)));
  const panels = sent("plugin:event|emit").filter((x) => JSON.stringify(x.args).includes("job-"));
  assert.ok(panels.length > 0, "the job's HUD panel");
});
