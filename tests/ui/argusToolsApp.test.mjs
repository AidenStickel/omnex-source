// Argus's tools on the real voice controller (fake recognizer, fake PC, fake Ollama): a question about the PC is
// looked up and answered from the result, "if … then …" does it only when true, a risky command still asks, and
// words that name no tool go to chat as before. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, settle } from "../screens/harness.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");
const { VoiceController } = await load("src/lib/voice/controller.ts");
const { installConvo } = await load("src/lib/convo/runtime.ts");

const PC = { cpu: 12, memUsedGb: 20, memTotalGb: 64, gpu: null, disks: [], tempC: 84 };
function make(picks) {
  const heard = [];
  const calls = [];
  const asked = [...picks];
  mockIPC(async (cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "hearing_transcribe") return { text: heard.shift() ?? "", engine: "parakeet", ms: 90, confidence: 0.9 };
    if (cmd === "voice3_app_names") return ["Notepad", "Spotify"];
    // The older tools path (Argus Brain 2) is what these test: the JARVIS brain is off here (brainApp.test.mjs has it on).
    if (cmd === "settings_get_all") return { "device.argus.brain.on": "0" };
    if (cmd === "voice3_store") return "";
    if (cmd === "argus_models") return ["qwen3:4b"];
    if (cmd === "voice3_pc") return args.op === "pc_status" ? PC : null;
    if (cmd === "pc_action") return args.kind === "pc_status" ? PC : { say: `Opened ${args.args.name}.`, undo: null };
    if (cmd === "argus_intent") return { content: JSON.stringify(asked.shift() ?? { tool: "answer", input: "" }), tool_calls: [] };
    if (cmd === "argus_ask") return "As you wish.";
    return null;
  });
  const c = new VoiceController();
  c.prefs = { ...c.prefs, enabled: true, speaking: "off", followUp: true, understanding: "local" };
  c.engines = { ...c.engines, wake: false, hotkey: true, hearing: "local", speaking: "off" };
  c.openMic = async () => true;
  c.host = { page: "chat", settings: {}, setSetting: async () => {} };
  c.limits = { slow: 30, giveUp: 150, hear: 500, watchdog: 5000, followUp: 400 };
  c.store.loaded = true;
  installConvo(c, {});
  const clip = Float32Array.from({ length: 48000 }, (_, i) => 0.2 * Math.sin(i / 7));
  const say = async (text) => {
    await c.listen(false);
    heard.push(text);
    await c.onSegment(clip, "command");
    await settle(400);
  };
  return { c, say, sent: (cmd) => calls.filter((x) => x.cmd === cmd) };
}

test("a question about the PC is looked up and answered from the result", async () => {
  const { say, sent } = make([]);
  await say("is my computer using a lot of memory");
  const ask = sent("argus_ask");
  assert.equal(ask.length, 1);
  assert.match(ask[0].args.system, /What you just looked up[\s\S]*20\.0 of 64 gigabytes/);
  assert.equal(sent("argus_intent").length, 0, "plain code picked the tool");
});

test("“if … then …” runs the command only when the condition is true", async () => {
  for (const met of ["yes", "no", "unclear", true]) {
    const { c, say, sent } = make([{ why: "x", met }]);
    await say("if my computer is using a lot of memory open notepad");
    assert.equal(sent("pc_action").some((x) => x.args.kind === "open_app"), met === "yes", String(met));
    assert.match(c.ui.reply, met === "yes" ? /Opened/ : /haven't done anything/);
    assert.equal(sent("argus_ask").length, 0, "what happened is said in fixed words, not by the model");
  }
});

test("a risky command is never run by the tools: it goes to the normal question", async () => {
  const { c, say, sent } = make([{ why: "x", met: "yes" }]);
  await say("if my computer is using a lot of memory restart the computer");
  assert.ok(!sent("pc_action").some((x) => x.args.kind === "power"));
  assert.equal(c.ui.phase, "confirm");
});

test("a condition judged from an email always asks first, and commands off the easy list too", async () => {
  const { c, say, sent } = make([{ why: "x", met: "yes" }]);
  await say("if my email says the meeting is off open notepad");
  assert.ok(!sent("pc_action").some((x) => x.args.kind === "open_app"), "nothing opened without a yes");
  const b = make([{ why: "x", met: "yes" }]);
  await b.say("if my computer is using a lot of memory take a screenshot");
  assert.ok(!b.sent("pc_action").some((x) => x.args.kind === "screenshot"));
  assert.equal(b.c.ui.phase, "ask");
  void c;
});

test("ordinary talk never waits for the tools", async () => {
  const { say, sent } = make([]);
  await say("why is the sky blue");
  assert.equal(sent("argus_intent").length, 0);
  assert.equal(sent("argus_ask").length, 1);
});
