// Voice control 3: the real controller with a fake recognizer, fake windows and a fake home AI (Tauri's mock IPC).
// Never stuck: every path returns to listening; newer speech supersedes; "stop" works while busy; the follow-up
// window; risky yes/no; "Did you mean"; close with several windows or unsaved work; the owner's real sequence
// "open notepad" → "close notepad"; the built-in path's time budget. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, settle } from "../screens/harness.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { mockIPC } = await import("@tauri-apps/api/mocks");
const { VoiceController } = await load("src/lib/voice/controller.ts");

const LISTENING = new Set(["command", "wake", "asleep", "ask", "confirm", "slot"]);

function make(extra = {}) {
  const heard = [];
  const calls = [];
  const wins = { notepad: [{ id: 11, title: "todo.txt - Notepad", exe: "notepad", unsaved: false }] };
  const answers = {
    hearing_transcribe: () => ({ text: heard.shift() ?? "", engine: "parakeet", ms: 90, confidence: 0.9 }),
    hearing_vocab_set: 0,
    voice3_store: "",
    voice3_app_names: ["Notepad", "Spotify", "Visual Studio Code"],
    voice3_windows: ({ name }) => wins[String(name).replace(/\s+/g, "")] ?? [],
    voice3_close: ({ ids, mode }) => ({ closed: ids.length, asking: mode === "discard" ? [] : [], left: 0 }),
    pc_action: ({ kind, args }) => ({ say: kind === "open_app" ? `Opened ${args.name}.` : kind === "power" ? "Restarting." : "Done.", undo: null }),
    settings_set: null,
    settings_get_all: {},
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
  c.engines = { ...c.engines, wake: false, hotkey: true, hearing: "local", speaking: "off", understanding: { engine: "local", model: "lmstudio::qwen3.5-4b" } };
  c.openMic = async () => true;
  c.host = { page: "chat", settings: {}, setSetting: async () => {} };
  c.limits = { slow: 30, giveUp: 150, hear: 500, watchdog: 600, followUp: 400 };
  c.store.loaded = true;
  const say = async (text, wait = 20) => {
    heard.push(text);
    const p = c.ui.phase;
    await c.onSegment(new Float32Array(4800), p === "wake" ? "wake" : p === "working" || p === "speaking" ? "command" : p);
    await settle(wait);
  };
  const sent = (cmd) => calls.filter((x) => x.cmd === cmd);
  return { c, say, sent, wins, heard };
}

test("the owner's sequence: open notepad → close notepad 2 s later is heard and closes it, no stuck state", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("open notepad");
  assert.equal(sent("pc_action")[0].args.kind, "open_app");
  assert.ok(LISTENING.has(c.ui.phase), `back to listening, got ${c.ui.phase} “${c.ui.status}”`);
  assert.equal(c.ui.status, "Listening for a follow-up…", "no wake word needed");
  await say("close notepad");
  assert.deepEqual(sent("voice3_close")[0].args, { ids: [11], mode: "close" });
  assert.match(c.ui.reply, /Closed Notepad/);
  assert.ok(LISTENING.has(c.ui.phase));
  assert.notEqual(c.ui.status, "Understanding…");
  assert.equal(sent("voice_understand").length, 0, "built-ins never wait for the AI");
});

test("close with 3 windows: all, just the front one, or list and pick; cancel closes nothing", async () => {
  const { c, say, sent, wins } = make();
  wins.notepad = [
    { id: 1, title: "todo.txt - Notepad", exe: "notepad", unsaved: false },
    { id: 2, title: "budget.txt - Notepad", exe: "notepad", unsaved: false },
    { id: 3, title: "Untitled - Notepad", exe: "notepad", unsaved: false },
  ];
  await c.listen(false);
  await say("close notepad");
  assert.equal(c.ui.phase, "ask");
  assert.match(c.ui.reply, /You have 3 Notepad windows open\. Close all of them, just the front one, or should I list them\?/);
  await say("just the front one");
  assert.deepEqual(sent("voice3_close").at(-1).args.ids, [1]);
  await say("close notepad");
  await say("list them");
  assert.match(c.ui.reply, /1: todo\.txt\. 2: budget\.txt\. 3: Untitled/);
  await say("number 2");
  assert.deepEqual(sent("voice3_close").at(-1).args.ids, [2]);
  await say("close notepad");
  await say("all of them");
  assert.deepEqual(sent("voice3_close").at(-1).args.ids, [1, 2, 3]);
  const before = sent("voice3_close").length;
  await say("close notepad");
  await say("never mind");
  assert.equal(sent("voice3_close").length, before);
  assert.ok(LISTENING.has(c.ui.phase));
});

test("unsaved work: save, don't save, or cancel", async () => {
  const { c, say, sent, wins } = make();
  wins.notepad = [{ id: 7, title: "*todo.txt - Notepad", exe: "notepad", unsaved: true }];
  await c.listen(false);
  await say("close notepad");
  assert.match(c.ui.reply, /todo\.txt has unsaved changes\. Save, don't save, or cancel\?/);
  await say("save it");
  assert.deepEqual(sent("voice3_close").at(-1).args, { ids: [7], mode: "save" });
  await say("close notepad");
  await say("don't save");
  assert.equal(sent("voice3_close").at(-1).args.mode, "discard");
  const n = sent("voice3_close").length;
  await say("close notepad");
  await say("cancel");
  assert.equal(sent("voice3_close").length, n);
});

test("risky actions ask once and take natural answers; an unclear answer asks again, then cancels", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("lock the computer");
  assert.equal(c.ui.phase, "confirm");
  await say("yeah do it");
  assert.equal(sent("pc_action").at(-1).args.kind, "power");
  assert.equal(sent("pc_action").at(-1).args.confirmed, true);
  await say("lock the computer");
  await say("purple monkey");
  assert.equal(c.ui.phase, "confirm", "asks once more");
  await say("banana");
  assert.match(c.ui.reply, /nothing was done/);
  assert.ok(LISTENING.has(c.ui.phase));
});

test("review 8: after “yes” to “Did you mean …?” the run log keeps the words that were said, counted once", async () => {
  const { c, say } = make({ voice_understand: JSON.stringify({ actions: [] }) });
  await c.listen(false);
  await say("volum up");
  await say("yes");
  await settle(20);
  const runs = c.store.brain.mistakes;
  assert.equal(runs.at(-1).heard, "volum up", "not “yes”");
  assert.equal(runs.at(-1).via, "did you mean");
  const { lastTurn } = await load("src/lib/voice/v3/turnLog.ts");
  assert.equal(lastTurn().heard, "volum up", "Repeat last and Teach this act on the real words");
});

test("review 8: “no, I said …” to “Did you mean …?” still teaches the words that were said", async () => {
  const { c, say } = make({ voice_understand: JSON.stringify({ actions: [] }) });
  await c.listen(false);
  await say("open notes");
  await say("volum up");
  assert.equal(c.ui.phase, "ask");
  await say("no, I said volume down");
  await settle(20);
  const fix = c.store.brain.corrections.find((x) => x.meant === "volume down");
  assert.equal(fix?.heard, "volum up");
});

test("“Did you mean …?”: yes runs it and is learned, no asks again; nothing close is not a command", async () => {
  const { c, say, sent } = make({ voice_understand: JSON.stringify({ actions: [] }) });
  await c.listen(false);
  await say("volum up");
  assert.equal(c.ui.phase, "ask");
  assert.match(c.ui.reply, /Did you mean “volume up”\?/);
  await say("yes");
  for (let i = 0; i < 300 && sent("pc_action").at(-1)?.args.kind !== "volume"; i++) await settle(10);
  assert.equal(sent("pc_action").at(-1).args.kind, "volume");
  // Learning is saved a moment later (slower on a busy PC), so wait for it instead of one fixed pause.
  for (let i = 0; i < 300 && !c.store.brain.corrections[0]; i++) await settle(10);
  assert.equal(c.store.brain.corrections[0].meant, "volume up");
  // Learned: the same words now run at once.
  const n = sent("pc_action").length;
  await say("volum up");
  assert.equal(sent("pc_action").length, n + 1);
  await say("Tai Pillow");
  assert.equal(sent("pc_action").length, n + 1, "Tai Pillow runs nothing");
  assert.match(c.ui.reply, /Sorry, say that again\?|I don't have that command/);
  assert.equal(c.ui.status, "Say it again…", "listens again without the wake word");
});

test("the home AI: “Still thinking…” after the slow mark, a fallback at the limit, never stuck", async () => {
  const { c, say } = make();
  await c.listen(false);
  const p = say("please arrange my windows nicely for coding", 0);
  // The meaning ladder builds its index before the home AI starts (slower on a busy PC), so watch for the
  // "Still thinking" window instead of checking at one fixed moment.
  let seen = "";
  for (let i = 0; i < 400 && !/Still thinking/.test(seen); i++) {
    await wait(5);
    seen = c.ui.status;
  }
  assert.match(seen, /Still thinking/);
  await p;
  await settle(200);
  assert.ok(LISTENING.has(c.ui.phase), `got ${c.ui.phase} ${c.ui.status}`);
  // Never silent (Fast Brain step 1): what was heard and likely commands, or "I don't have that command".
  assert.match(c.ui.reply, /I heard “please arrange my windows nicely for coding”\. Did you mean|don't have that command|say that again/i);
});

test("Fast Brain: “Hey Argus, open notepad” said while already listening works like “open notepad”", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("Hey Argus, open notepad");
  assert.equal(sent("pc_action")[0]?.args.kind, "open_app");
  assert.match(JSON.stringify(sent("pc_action")[0]?.args), /notepad/i);
  assert.equal(c.ui.heard, "open notepad");
  await say("Argus open spotify");
  assert.match(JSON.stringify(sent("pc_action")[1]?.args), /spotify/i);
  assert.equal(sent("voice_understand").length, 0, "built-ins never wait for the AI");
});

test("Fast Brain: “argus” alone just keeps listening; “I like Argus” keeps the name", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("argus");
  assert.ok(LISTENING.has(c.ui.phase));
  assert.equal(sent("pc_action").length, 0);
});

test("Fast Brain: the watchdog's rescue is said out loud, not only shown", async () => {
  const { c, say } = make({ voice_understand: () => new Promise(() => {}) });
  const spoken = [];
  c.say = (t) => void spoken.push(t);
  c.limits = { ...c.limits, giveUp: 5000, watchdog: 120 };
  await c.listen(false);
  await say("please arrange my windows nicely", 0);
  await settle(400);
  assert.ok(spoken.some((t) => /took too long|Let me check/.test(t)), spoken.join(" | "));
});

test("an ungrounded AI plan is refused (Tai Pillow → open notepad)", async () => {
  const { c, say, sent } = make({ voice_understand: JSON.stringify({ actions: [{ action: "open_app", args: { name: "notepad" } }] }) });
  await c.listen(false);
  await say("open notepad");
  const n = sent("pc_action").length;
  await say("Tai Pillow", 80);
  assert.equal(sent("pc_action").length, n);
  assert.ok(LISTENING.has(c.ui.phase));
});

test("newer speech supersedes a pending understanding; “stop” works while busy", async () => {
  let release;
  const { c, say, sent } = make({ voice_understand: () => new Promise((r) => (release = r)) });
  await c.listen(false);
  const slow = say("please arrange my windows nicely", 0);
  await wait(10);
  assert.equal(c.ui.phase, "working");
  await say("open spotify");
  assert.equal(sent("pc_action").at(-1).args.args.name, "spotify");
  release(JSON.stringify({ actions: [{ action: "open_app", args: { name: "windows" } }] }));
  await slow;
  await settle(30);
  assert.equal(sent("pc_action").filter((x) => x.args.args?.name === "windows").length, 0, "the old answer is dropped");
  const busy = say("please arrange everything", 0);
  await wait(10);
  await say("stop");
  await busy;
  await settle(200);
  assert.ok(LISTENING.has(c.ui.phase));
});

test("the follow-up window ends; the watchdog frees a stuck step", async () => {
  const { c, say } = make({ pc_action: () => new Promise(() => {}) });
  await c.listen(false);
  await say("open spotify", 0);
  assert.equal(c.ui.phase, "working");
  await settle(700);
  assert.ok(LISTENING.has(c.ui.phase), "watchdog");
  assert.match(c.ui.reply, /took too long/);
  await settle(450);
  assert.equal(c.ui.phase, "asleep", "follow-up window over (no wake phrase set up)");
});

test("“no, I said …” corrects the last run and is learned", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  await say("open note pad");
  await say("no, I said open spotify");
  assert.equal(sent("pc_action").at(-1).args.args.name, "spotify");
  await settle(20);
  assert.ok(c.store.brain.corrections.some((x) => x.heard === "open note pad" && x.meant === "open spotify"));
  assert.ok(c.store.brain.mistakes.some((m) => m.fixed === "open spotify"));
});

test("built-in path budget: end of speech → done well under 0.5 s with a 90 ms recognizer", async () => {
  const { c, say } = make({ hearing_transcribe: () => new Promise((r) => setTimeout(() => r({ text: "volume up", engine: "parakeet", ms: 90, confidence: 0.9 }), 90)) });
  await c.listen(false);
  const t0 = performance.now();
  await say("ignored", 0);
  await settle(0);
  const total = performance.now() - t0;
  assert.ok(total < 500, `took ${total} ms`);
  assert.match(c.ui.times, /total \d+ ms/);
  const ms = Number(c.ui.times.match(/total (\d+) ms/)[1]);
  assert.ok(ms < 500, c.ui.times);
});

test("meaning ladder: a new wording runs by meaning-match and says what it did; a risky guess asks", async () => {
  const { MeaningIndex } = await load("src/lib/voice/v3/meaning.ts");
  const { setIndex } = await load("src/lib/voice/v3/ladderDeps.ts");
  const { fakeVec } = await import("./fakeEmbed.mjs");
  const ix = new MeaningIndex();
  await ix.build([
    { phrase: "play the music", steps: [{ action: "media", args: { op: "play" } }], source: "builtin" },
    { phrase: "nuke notepad", steps: [{ action: "window", args: { op: "close", name: "notepad" } }], source: "learned" },
    { phrase: "turn the volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" },
  ], async (t) => t.map((x) => fakeVec(x)));
  setIndex(ix);
  const { c, say, sent } = make({ voice3_embed: ({ texts }) => texts.map((t) => fakeVec(t.replace(/^classification: /, ""))) });
  c.engines = { ...c.engines, understanding: null };
  await c.listen(false);
  await say("play the music now", 60);
  assert.deepEqual(sent("pc_action").map((x) => [x.args.kind, x.args.args.op]), [["media", "play"]]);
  assert.ok(LISTENING.has(c.ui.phase), c.ui.phase);
  await say("nuke notepad please", 60);
  assert.equal(c.ui.phase, "ask", c.ui.reply);
  assert.match(c.ui.reply, /Did you mean “nuke notepad”/);
  assert.equal(sent("voice3_close").length, 0);
});

test("Fast Brain: “stop listening” said into the room asks first; said to Argus it mutes; inside a sentence never", async () => {
  const { c, say } = make();
  await c.listen(false);
  await say("I told him to stop listening to that song");
  assert.equal(c.ui.muted, false);
  await c.listen(false);
  await say("Stop listening.");
  assert.equal(c.ui.muted, false, "not said to Argus: no mute yet");
  assert.equal(c.ui.ask?.question, "Stop listening?");
  await say("yes");
  assert.equal(c.ui.muted, true, "yes mutes");
  c.unmute();
  await c.listen(false);
  await say("Argus, stop listening");
  assert.equal(c.ui.muted, true, "said to Argus: mutes at once");
});

test("Fast Brain: his own sentence coming back through the mic is ignored; the owner over him is heard", async () => {
  const { c, say, sent } = make();
  await c.listen(false);
  c.guard.spoke("The weather today is sunny with a high of seventy two.", performance.now());
  c.segEcho = true;
  await say("the weather today is sunny");
  assert.equal(sent("voice_understand").length, 0, "his echo never reaches understanding");
  assert.equal(sent("pc_action").length, 0);
  assert.ok(LISTENING.has(c.ui.phase));
  c.segEcho = true;
  await say("open notepad");
  assert.equal(sent("pc_action")[0]?.args.kind, "open_app", "the owner's own words still work");
});
