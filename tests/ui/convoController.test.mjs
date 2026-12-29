// Smarter conversation on the real voice controller (fake recognizer, fake PC, fake Ollama through Tauri's mock IPC):
// "thank you" gets "You're welcome", "thanks, open notepad" still opens Notepad, a plain question is answered in
// place by the local brain with the conversation as context, "tell me more" follows up, and "good answer" is
// logged. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, settle } from "../screens/harness.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");
const { VoiceController } = await load("src/lib/voice/controller.ts");
const { installConvo } = await load("src/lib/convo/runtime.ts");

// The older conversation path is what these test: the JARVIS brain is off (brainApp.test.mjs has it on).
function make(raw0 = {}) {
  const raw = { "device.argus.brain.on": "0", ...raw0 };
  const heard = [];
  const calls = [];
  const answers = {
    hearing_transcribe: () => ({ text: heard.shift() ?? "", engine: "parakeet", ms: 90, confidence: 0.9 }),
    hearing_vocab_set: 0,
    voice3_store: "",
    voice3_app_names: ["Notepad", "Spotify"],
    pc_action: ({ kind, args }) => ({ say: kind === "open_app" ? `Opened ${args.name}.` : "Done.", undo: null }),
    settings_set: null,
    settings_get_all: raw,
    argus_models: ["qwen3:1.7b", "qwen4:35b-a3b"],
    argus_ask: ({ text }) => (String(text).includes("more") ? "The moon drifts away about four centimeters a year. Tides slow the Earth too." : "About 384,000 kilometers."),
    // "Understand any wording": the quick model rewrites the sentence as a plain command.
    argus_intent: ({ text }) => ({ content: JSON.stringify(/jotting/.test(text) ? { kind: "command", command: "open notepad" } : { kind: "chat" }), tool_calls: [] }),
    argus_search: [{ title: "Moon", url: "https://example.org", snippet: "The Moon is 384,400 km away on average." }],
    voice_understand: () => new Promise(() => {}),
  };
  mockIPC(async (cmd, args) => {
    calls.push({ cmd, args });
    const a = answers[cmd];
    if (a === undefined) return null;
    return typeof a === "function" ? a(args) : a;
  });
  const c = new VoiceController();
  c.prefs = { ...c.prefs, enabled: true, speaking: "off", followUp: true, understanding: "local" };
  c.engines = { ...c.engines, wake: false, hotkey: true, hearing: "local", speaking: "off", understanding: { engine: "local", model: "lmstudio::qwen3.5-4b" } };
  c.openMic = async () => true;
  c.host = { page: "chat", settings: {}, setSetting: async () => {} };
  c.limits = { slow: 30, giveUp: 150, hear: 500, watchdog: 600, followUp: 400 };
  c.store.loaded = true;
  installConvo(c, raw);
  const VOICED = Float32Array.from({ length: 48000 }, (_, i) => 0.2 * Math.sin(i / 7));
  const say = async (text, wait = 60) => {
    heard.push(text);
    const p = c.ui.phase;
    // A voiced clip (a tone): the hearing guard drops "thank you" from pure silence as a whisper invention.
    await c.onSegment(VOICED, p === "wake" ? "wake" : p === "working" || p === "speaking" ? "command" : p);
    await settle(wait);
  };
  const sent = (cmd) => calls.filter((x) => x.cmd === cmd);
  return { c, say, sent };
}

test("'thank you' gets a you're-welcome reply, never 'I don't have that command'", async () => {
  const { c, say } = make();
  await c.listen(false);
  await say("thank you");
  assert.ok(["You're welcome.", "No problem.", "Glad to help."].some((l) => c.ui.reply.startsWith(l)), c.ui.reply);
  await say("thanks so much");
  assert.ok(!/command/.test(c.ui.reply), c.ui.reply);
});

test("Argus answers in its butler voice with 'sir'", async () => {
  const { c, say } = make({ "companion.on": "1", "companion.character": "hologram" });
  await c.listen(false);
  await say("thanks Argus");
  assert.ok(/sir/.test(c.ui.reply), c.ui.reply);
});

test("'thanks, open notepad' still opens Notepad", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("thanks, open notepad", 120);
  assert.ok(sent("pc_action").some((x) => x.args.kind === "open_app" && /notepad/i.test(x.args.args.name)), JSON.stringify(sent("pc_action")));
});

test("understand any wording: the model's rewrite really runs in the app", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("i feel like jotting something in the notepad thing", 200);
  assert.equal(sent("argus_intent").length, 1);
  assert.ok(sent("pc_action").some((x) => x.args.kind === "open_app" && /notepad/i.test(x.args.args.name)), JSON.stringify(sent("pc_action")));
  assert.equal(sent("argus_ask").length, 0, "not answered as chat");
});

test("exact answers and plainer wordings run with no model call", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("what's 7.5 times 8", 120);
  assert.equal(c.ui.reply, "That's 60.");
  await say("and times 2", 120);
  assert.equal(c.ui.reply, "That's 120.");
  await say("could you get notepad going for me", 120);
  assert.ok(sent("pc_action").some((x) => x.args.kind === "open_app" && /notepad/i.test(x.args.args.name)), JSON.stringify(sent("pc_action")));
  assert.equal(sent("argus_ask").length + sent("argus_intent").length, 0);
});

test("a change of mind mid-sentence runs only what was meant", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("open spotify, no, notepad", 150);
  const names = sent("pc_action").filter((x) => x.args.kind === "open_app").map((x) => x.args.args.name.toLowerCase());
  assert.deepEqual(names, ["notepad"]);
});

test("a plain question is answered in place by the local brain (web facts), then 'tell me more' follows up", async () => {
  const { c, say, sent } = make({ "argus.knowledge": "web" });
  await c.listen(false);
  await say("how far is the moon", 200);
  const ask = sent("argus_ask");
  assert.equal(ask.length, 1);
  assert.equal(ask[0].args.model, "qwen3:1.7b"); // a short fact with web results: the quick model is enough
  assert.ok(ask[0].args.system.includes("384,400"), "web facts in the prompt");
  assert.equal(sent("argus_search").length, 1);
  assert.equal(c.ui.reply, "About 384,000 kilometers.");
  await say("tell me more", 200);
  const more = sent("argus_ask");
  assert.equal(more.length, 2);
  assert.ok(more[1].args.text.includes("how far is the moon"));
  assert.ok(more[1].args.system.includes("About 384,000 kilometers."), "the conversation so far");
  await say("good answer");
  assert.equal(c.store.brain.chat.ratings.length, 1);
  assert.equal(c.store.brain.chat.ratings[0].good, true);
});

test("default knowledge is offline; 'look it up online' searches the web for that one question", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("who invented the radio", 200);
  assert.equal(sent("argus_search").length, 0, "offline by default");
  assert.equal(sent("search_everything").length, 1);
  await say("how far is the moon, look it up online", 200);
  assert.equal(sent("argus_search").length, 1, "the web for this one question");
  assert.ok(!/online/i.test(sent("argus_search")[0].args.query ?? ""), JSON.stringify(sent("argus_search")[0].args));
});

test("offline knowledge: no web search, the offline Wikipedia instead", async () => {
  const { c, say, sent } = make({ "argus.knowledge": "offline" });
  await c.listen(false);
  await say("who invented the radio", 200);
  assert.equal(sent("argus_search").length, 0);
  assert.equal(sent("search_everything").length, 1);
  assert.equal(sent("argus_ask").length, 1);
});

/** The wake check is slow; the clips in `later` end meanwhile. Resolves when everything settled. */
async function wakeWith(later, opts = {}) {
  const m = make();
  const { c } = m;
  const sounds = [];
  c.sound = (k) => sounds.push(k);
  c.prefs = { ...c.prefs, wakePhrase: "Hey Pal", followUp: opts.followUp ?? true };
  const clip = Float32Array.from({ length: 48000 }, (_, i) => 0.2 * Math.sin(i / 7));
  const texts = [opts.first ?? "Hey Pal.", ...later];
  let free;
  let n = 0;
  const gate = new Promise((r) => (free = r));
  c.transcribe = async () => { const t = texts[n++]; if (n === 1) await gate; return t ?? ""; };
  // Clips held together are heard together.
  if (later.length > 1) texts.splice(1, later.length, later.join(" "));
  c.ui = { ...c.ui, phase: "wake" };
  const first = c.onSegment(clip, "wake");
  for (let k = 0; k < later.length; k++) await c.onSegment(clip, "wake");
  if (opts.talking) c.seg = [clip];
  free();
  await first;
  await settle(150);
  return { ...m, sounds };
}
const opened = (m, name) => m.sent("pc_action").some((x) => x.args.kind === "open_app" && new RegExp(name, "i").test(x.args.args.name));

test("words said while the wake phrase is still being checked are the command", async () => {
  assert.ok(opened(await wakeWith(["open notepad"]), "notepad"));
  assert.ok(opened(await wakeWith(["open notepad"], { talking: true }), "notepad"), "also when another sound has started");
  assert.ok(opened(await wakeWith(["open notepad"], { first: "Hey Pal, um" }), "notepad"), "added to what came with the wake phrase");
  const both = await wakeWith(["open notepad", "and open spotify"]);
  assert.ok(opened(both, "notepad") && opened(both, "spotify"), "every piece counts");
});

test("a repeated wake phrase or noise during the check leaves the normal listening, with its beep", async () => {
  assert.ok(opened(await wakeWith(["Hey Pal, open notepad"]), "notepad"));
  for (const heard of ["Hey Pal.", ""]) {
    const m = await wakeWith([heard], { followUp: false });
    assert.equal(m.c.ui.phase, "command", JSON.stringify(heard));
    assert.deepEqual(m.sounds, ["listen"]);
  }
});

test("a second try right after ordinary noise still wakes it", async () => {
  assert.equal((await wakeWith(["Hey Pal."], { first: "" })).c.ui.phase, "command");
});
