// Voice page screen (Concept 3 "Launcher"): drawn in a fake page with Tauri's mock IPC. Tiles and counts,
// the command box running through the voice controller, sheets with Back and Esc, live service chips,
// Waiting for your OK, the commands sheet's filters, Test and on/off, and the Settings link.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
// In the app `Event` and `CustomEvent` are the page's own; Node has its own with the same names, which the
// fake page's dispatchEvent refuses. Point them at the page's, as in the real window.
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const LEARNED = JSON.stringify({
  v: 1, scannedAt: 1, targets: {},
  commands: [
    { phrase: "open roveplay", kind: "project", steps: [{ action: "open_app", args: { name: "Godot" } }], targets: [], source: "scan", on: true },
    { phrase: "open downloads", kind: "folder", steps: [{ action: "open_app", args: { name: "Downloads" } }], targets: [], source: "scan", on: true },
  ],
});
const SETTINGS = {
  "device.voice.enabled": "1",
  "device.voice.start": "wake",
  "device.voice.wakePhrase": "Hey Omnex",
  "device.voice.macros": JSON.stringify([{ phrase: "work mode", commands: ["open vs code", "open chrome"] }]),
};
/** The scan's review, kept until answered: one new command waits for an OK. */
const PENDING = JSON.stringify({
  v: 1, at: 1,
  report: { targets: [{ id: "app:blender", kind: "app", name: "Blender", path: "C:/Blender/blender.exe", shortcut: true, label: "Blender", tags: [] }], candidates: [], ai: "", note: null, roots: [], tookMs: 1 },
  items: [{ key: "k1", phrase: "open blender", kind: "app", steps: [{ action: "open_app", args: { name: "Blender" } }], targets: ["app:blender"], source: "plain", on: true, deleted: false, conflict: null }],
});
const SERVICES = [
  { key: "whisper-server", name: "whisper", item: "whisper-cpp", port: 8081, running: true, canStart: false, canStop: false },
  { key: "clone-api", name: "Voice-copy API", item: "voicelab", port: 8095, running: false, canStart: true, canStop: false },
  { key: "lmstudio", name: "LM Studio server", item: "lmstudio", port: 1234, running: true, canStart: false, canStop: false },
];

/** A stand-in for the voice controller: records what the page asks it to do. */
function fakeController(ui = {}) {
  const calls = [];
  const listeners = new Set();
  const ctl = {
    ui: { phase: "asleep", micOn: false, status: "", heard: "", plan: [], reply: "", error: "", notes: [], level: 0, help: false, panel: false, wakePaused: false, suggestions: [], times: "", log: [], countdown: null, macros: [], learned: [], ...ui },
    subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
    handleTyped: async (text) => void calls.push(["typed", text]),
    confirm: async () => void calls.push(["confirm"]),
    cancelPending: async () => void calls.push(["cancel"]),
    push(patch) {
      ctl.ui = { ...ctl.ui, ...patch };
      listeners.forEach((l) => l(ctl.ui));
    },
  };
  return { ctl, calls };
}

async function page(opts = {}) {
  const { VoicePage } = await load("src/pages/VoicePage.tsx");
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { ctl, calls } = fakeController(opts.ui);
  const s = await render(h(SettingsProvider, null, h(VoicePage, { controller: ctl })), {
    settings_get_all: opts.settings ?? SETTINGS,
    settings_set: null,
    running_services: opts.services ?? SERVICES,
    voice_learned_get: LEARNED,
    voice_learned_set_on: 1,
    voice_scan_pending_get: null,
    ...opts.answers,
  });
  return { ...s, ctl, calls };
}

/** Types into an input the way a person does (React reads the input event). */
async function type(el, text) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
const key = async (k, el = window) => {
  await React.act(async () => void el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true })));
  await settle();
};
/** A button inside the open sheet (the home column behind it has buttons with the same words). */
const inSheet = (s, label) => {
  const list = [...s.host.querySelectorAll("[role=dialog] button")];
  const b = list.find((x) => x.textContent.replace(/\s+/g, " ").trim() === label) ?? list.find((x) => x.textContent.includes(label));
  assert.ok(b, `no "${label}" in the sheet`);
  return b;
};
const tile = (s, title) => [...s.host.querySelectorAll(".vp-tiles button")].find((b) => b.querySelector("strong")?.textContent === title);

test("home: title, counts, the listening line and twelve tiles with their counts", async () => {
  const s = await page();
  const t = s.text();
  assert.match(t, /Voice/);
  assert.match(t, /commands · 1 made by you · 2 made by Omnex/);
  assert.match(t, /Listening for “Hey Omnex”/);
  const tiles = [...s.host.querySelectorAll(".vp-tiles button strong")].map((x) => x.textContent);
  assert.deepEqual(tiles, ["Commands", "Create", "Listening", "Mic & switches", "Voices", "Models", "Memory", "Activity", "Analytics", "Health", "Test my voice", "Settings"]);
  assert.match(tile(s, "Commands").textContent, /\d+ commands/);
  assert.match(tile(s, "Settings").textContent, /\d+ ask first/);
  await s.unmount();
});

test("the command box runs what you type through the voice controller (Run and Enter)", async () => {
  const s = await page();
  const box = s.host.querySelector('input[aria-label="Say or type a command"]');
  assert.ok(box);
  await type(box, "open notes");
  await s.click("Run");
  assert.deepEqual(s.calls, [["typed", "open notes"]]);
  await type(box, "close notepad");
  await React.act(async () => void box.closest("form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })));
  assert.deepEqual(s.calls.at(-1), ["typed", "close notepad"]);
  await s.unmount();
});

test("the command box goes through the real controller: “open notes” opens Notes", async () => {
  const { VoicePage } = await load("src/pages/VoicePage.tsx");
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const seen = [];
  const on = (e) => seen.push(e.detail);
  window.addEventListener("omnex:navigate", on);
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  voiceController().host = { page: "voicecontrol", settings: {}, setSetting: async () => {} };
  const s = await render(h(SettingsProvider, null, h(VoicePage)), { settings_get_all: SETTINGS, settings_set: null, running_services: SERVICES, voice_learned_get: LEARNED, voice_scan_pending_get: null });
  await type(s.host.querySelector('input[aria-label="Say or type a command"]'), "open notes");
  await s.click("Run");
  await settle(50);
  window.removeEventListener("omnex:navigate", on);
  assert.ok(seen.includes("notes"), `navigated to ${JSON.stringify(seen)}`);
  await s.unmount();
});

test("a tile slides its sheet up; Back closes it, and so does Esc", async () => {
  const s = await page();
  await s.click(tile(s, "Commands"));
  const dlg = s.host.querySelector("[role=dialog]");
  assert.ok(dlg, "the sheet is open");
  assert.equal(dlg.querySelector("h2").textContent, "Commands");
  assert.ok(s.host.querySelector(".ins-scroll").getAttribute("aria-hidden") === "true", "the home column is hidden behind it");
  await s.click(inSheet(s, "← Back"));
  assert.equal(s.host.querySelector("[role=dialog]"), null);
  await s.click(tile(s, "Activity"));
  assert.equal(s.host.querySelector("[role=dialog] h2").textContent, "Activity");
  // A dialog over the sheet (like the Update voice commands review) takes Esc first.
  const over = document.createElement("div");
  over.className = "modal-backdrop";
  over.setAttribute("aria-modal", "true");
  document.body.appendChild(over);
  await key("Escape");
  assert.ok(s.host.querySelector("[role=dialog]"), "the sheet stays while a dialog is over it");
  over.remove();
  await key("Escape");
  assert.equal(s.host.querySelector("[role=dialog]"), null);
  await s.unmount();
});

test("service chips show what running_services found, and “can't tell” when the check fails", async () => {
  const s = await page();
  const chips = () => [...s.host.querySelectorAll(".vp-chip")].map((c) => `${c.dataset.state}:${c.textContent.replace(/\s+/g, " ").trim()}`);
  assert.deepEqual(chips(), ["up:Speech 127.0.0.1:8081", "down:Orpheus voice :8095", "up:Home AI :1234"]);
  await s.unmount();
  const bad = await page({ answers: { running_services: () => { throw "no"; } } });
  assert.deepEqual([...bad.host.querySelectorAll(".vp-chip")].map((c) => c.dataset.state), ["unknown", "unknown", "unknown"]);
  await bad.unmount();
});

test("the last command shows heard, understood and done, and Again runs it again", async () => {
  const s = await page({ ui: { heard: "close notepad", reply: "Close all 3 Notepad windows?", times: "heard 180 ms · understood 40 ms (built-in) · done 310 ms" } });
  const t = s.text();
  assert.match(t, /“close notepad”/);
  assert.match(t, /Heard 180 ms/);
  assert.match(t, /Understood 40 ms/);
  assert.match(t, /Done 310 ms/);
  await s.click("Again");
  assert.deepEqual(s.calls, [["typed", "close notepad"]]);
  await s.unmount();
});

test("waiting for your OK: a question from the controller is answered with OK or No", async () => {
  const s = await page({ ui: { phase: "confirm", heard: "close notepad", plan: ["Close 3 Notepad windows"] } });
  assert.match(s.text(), /Waiting for your OK/);
  assert.match(s.text(), /Close 3 Notepad windows/);
  await s.click("OK");
  assert.deepEqual(s.calls, [["confirm"]]);
  s.ctl.push({ phase: "confirm", plan: ["Shut down the computer"] });
  await settle();
  await s.click("No");
  assert.deepEqual(s.calls.at(-1), ["cancel"]);
  s.ctl.push({ phase: "asleep", plan: [] });
  await settle();
  assert.doesNotMatch(s.text(), /Shut down the computer/);
  await s.unmount();
});

test("commands sheet: kind chips count, search filters, Test shows what would happen without running it", async () => {
  const s = await page();
  await s.click(tile(s, "Commands"));
  assert.match(inSheet(s, "Made by me").textContent, /1/);
  assert.match(inSheet(s, "Made by Omnex").textContent, /2/);
  await s.click(inSheet(s, "Made by me"));
  const rows = () => [...s.host.querySelectorAll(".vp-row-say")].map((r) => r.textContent);
  assert.deepEqual(rows(), ["work mode"]);
  await s.click(inSheet(s, "All"));
  await type(s.host.querySelector('input[aria-label="Search commands"]'), "roveplay");
  // Voice control 3 added the built-in "remember my game project is roveplay".
  assert.deepEqual(rows(), ["open roveplay", "remember my game project is roveplay"]);
  await type(s.host.querySelector('input[aria-label="Search commands"]'), "");
  await s.click(inSheet(s, "Made by Omnex"));
  await s.click([...s.host.querySelectorAll("[role=dialog] tr")].find((r) => r.textContent.includes("open downloads")).querySelector("button.btn"));
  assert.match(s.text(), /Would run: .*nothing was run/);
  assert.equal(s.calls.length, 0, "Test never runs the command");
  await s.unmount();
});

test("commands sheet: switching off a command Omnex made saves it off", async () => {
  let table = JSON.parse(LEARNED);
  const setOn = ({ phrases, on }) => {
    table = { ...table, commands: table.commands.map((c) => (phrases.includes(c.phrase) ? { ...c, on } : c)) };
    return phrases.length;
  };
  const s = await page({ answers: { voice_learned_get: () => JSON.stringify(table), voice_learned_set_on: setOn } });
  await s.click(tile(s, "Commands"));
  await s.click(inSheet(s, "Made by Omnex"));
  const sw = s.host.querySelector('input[type=checkbox][aria-label="On: open downloads"]');
  assert.ok(sw && sw.checked);
  await React.act(async () => sw.click());
  await settle();
  assert.deepEqual(s.sent("voice_learned_set_on").map((c) => c.args), [{ phrases: ["open downloads"], on: false }]);
  assert.equal(s.host.querySelector('input[type=checkbox][aria-label="On: open downloads"]').checked, false);
  await s.unmount();
});

test("waiting for your OK: a command the scan found is saved on with OK and leaves the review", async () => {
  const s = await page({ answers: { voice_scan_pending_get: PENDING, voice_learned_save: 3, voice_scan_discard: null } });
  assert.match(s.text(), /open blender/);
  assert.match(s.text(), /Found by Update voice commands/);
  assert.match(s.text(), /1 waiting/);
  await s.click("OK");
  await settle(20);
  const saved = JSON.parse(s.sent("voice_learned_save")[0].args.store);
  assert.deepEqual(saved.commands.map((c) => [c.phrase, c.on]), [["open roveplay", true], ["open downloads", true], ["open blender", true]]);
  assert.deepEqual(s.sent("voice_scan_discard").map((c) => c.args), [{ job: false }], "the last suggestion closes the kept review, not the AI job");
  await s.unmount();
});

test("commands sheet: a suggestion answered No is kept off so it isn't suggested again", async () => {
  const s = await page({ answers: { voice_scan_pending_get: PENDING, voice_learned_save: 3, voice_scan_discard: null } });
  await s.click(tile(s, "Commands"));
  await s.click(inSheet(s, "Suggested"));
  assert.deepEqual([...s.host.querySelectorAll(".vp-row-say")].map((r) => r.textContent), ["open blender"]);
  await s.click(s.host.querySelector('[role=dialog] button[aria-label="No: open blender"]'));
  await settle(20);
  const saved = JSON.parse(s.sent("voice_learned_save")[0].args.store);
  assert.deepEqual(saved.commands.find((c) => c.phrase === "open blender").on, false);
  await s.unmount();
});

const MINE = JSON.stringify({
  v: 1, scannedAt: 1, targets: {},
  commands: [
    { phrase: "game time", kind: "group", steps: [{ action: "open_app", args: { name: "Godot" } }, { action: "open_app", args: { name: "Discord" } }], targets: [], source: "mine", on: true, origin: "mine", uses: 18, lastUsed: Date.now() },
    { phrase: "start voice lab", kind: "app", steps: [{ action: "open_app", args: { name: "Voice lab" } }], targets: [], source: "auto", on: false, origin: "auto", status: "suggested", note: "You do it often" },
  ],
});

test("New command (Commands sheet) opens the custom-command editor in Create", async () => {
  const s = await page({ answers: { voice_learned_get: MINE } });
  await s.click(tile(s, "Commands"));
  await s.click(inSheet(s, "＋ New command"));
  await settle(300); // the editor's own file loads the first time
  assert.equal(s.host.querySelector("[role=dialog] h2").textContent, "Create");
  assert.ok(s.host.querySelector('[role=group][aria-label="Your voice command"]'), "the editor is open");
  assert.equal(s.host.querySelector('input[aria-label="What you\'ll say"]').value, "");
  await s.unmount();
});

test("a command you made shows its use count, and Edit opens it in the editor", async () => {
  const s = await page({ answers: { voice_learned_get: MINE } });
  await s.click(tile(s, "Commands"));
  await s.click(inSheet(s, "Made by me"));
  const row = [...s.host.querySelectorAll("[role=dialog] tbody tr")].find((r) => r.textContent.includes("game time") && r.textContent.includes("Routines"));
  assert.match(row.textContent, /18×/);
  await s.click(row.querySelector(".vp-row-btn"));
  await s.click(inSheet(s, "✎ Edit"));
  assert.equal(s.host.querySelector("[role=dialog] h2").textContent, "Create");
  assert.equal(s.host.querySelector('input[aria-label="What you\'ll say"]').value, "game time");
  await s.unmount();
});

test("waiting for your OK: a command Omnex made by itself turns on with OK", async () => {
  let table = JSON.parse(MINE);
  const s = await page({ answers: { voice_learned_get: () => JSON.stringify(table), voice_learned_save: ({ store }) => ((table = JSON.parse(store)), table.commands.length) } });
  assert.match(s.text(), /start voice lab/);
  assert.match(s.text(), /You do it often/);
  await s.click("OK");
  await settle(20);
  const c = table.commands.find((x) => x.phrase === "start voice lab");
  assert.equal(c.on, true);
  assert.equal(c.status, undefined, "no longer waiting");
  assert.doesNotMatch(s.text(), /You do it often/);
  await s.unmount();
});

test("Settings links to the Voice page", async () => {
  const { VoiceMovedCard } = await load("src/components/voicepage/VoiceMovedCard.tsx");
  const went = [];
  const s = await render(h(VoiceMovedCard, { onNavigate: (p) => went.push(p) }), {});
  assert.match(s.text(), /Voice settings moved to the Voice page/);
  await s.click("Open the Voice page");
  assert.deepEqual(went, ["voicecontrol"]);
  await s.unmount();
});

test("Memory: the smartness trend, Train yourself and Retrain brain, and learned meanings with their source (Delete works)", async () => {
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  const { addCorrection, recordOutcome, emptyBrain } = await load("src/lib/voice/v3/learning.ts");
  const ctl = voiceController();
  let b = addCorrection(emptyBrain(), "open no bad", "open notepad", "fix");
  for (let i = 0; i < 4; i++) b = recordOutcome(b, i < 3 ? "ok" : "notFound", null);
  b = { ...b, teach: { ...b.teach, runs: [{ at: 1, before: 70, after: 92, learned: 23, tuned: [], rolledBack: [] }] } };
  ctl.store.brain = b;
  ctl.store.loaded = true;
  const s = await page({ answers: { voice3_store: "" } });
  await s.click(tile(s, "Memory"));
  await settle(30);
  const t = s.text();
  assert.match(t, /Getting smarter/);
  assert.match(t, /75%/, "this week's first-try share");
  assert.match(t, /Last practice: 92% right \(was 70%\) · 23 new wordings/);
  inSheet(s, "Quick practice");
  inSheet(s, "Full practice");
  inSheet(s, "Retrain brain");
  assert.match(t, /“open no bad” → “open notepad” · your correction/);
  const del = [...s.host.querySelectorAll(".vp-meanings button")].find((x) => x.textContent === "Delete");
  await s.click(del);
  await settle(20);
  assert.equal(ctl.store.brain.corrections.length, 0);
  await s.unmount();
});

test("practice controls: tick the new wordings to keep; the schedule is saved", async () => {
  const { setTraining, askReview } = await load("src/lib/voice/v3/trainControl.ts");
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  voiceController().store.loaded = true;
  const s = await page({ answers: { voice3_store: "" } });
  setTraining(true, "Testing myself…");
  const play = [{ action: "media", args: { op: "play" } }];
  const wait = askReview([{ phrase: "resume the tunes", steps: play, source: "quiz" }, { phrase: "open the fridge", steps: play, source: "quiz" }]);
  await s.click(tile(s, "Memory"));
  await settle(30);
  assert.match(s.text(), /Review before keeping:/);
  const boxes = [...s.host.querySelectorAll(".vp-review input[type=checkbox]")];
  assert.equal(boxes.length, 2);
  await s.click(boxes[1]);
  await s.click(inSheet(s, "Keep 1 ticked"));
  assert.deepEqual((await wait).map((e) => e.phrase), ["resume the tunes"]);
  setTraining(false);
  await settle(10);
  let reloads = 0;
  window.addEventListener("omnex:voice-prefs-changed", () => reloads++);
  await s.click(s.host.querySelector('input[aria-label="Schedule a practice"]'));
  await settle(10);
  assert.ok(reloads > 0, "review 2: voice control reloads its settings, so the schedule starts now");
  const saved = s.sent("settings_set").map((c) => c.args).find((a) => a.key === "device.voice.practiceSchedule");
  assert.deepEqual(JSON.parse(saved.value), { on: true, at: "03:00", kind: "quick" });
  await s.unmount();
});

test("review fix: Memory → Edit opens the box, and Save turns it into your correction", async () => {
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  const { addCorrection, emptyBrain } = await load("src/lib/voice/v3/learning.ts");
  const ctl = voiceController();
  ctl.store.brain = addCorrection(emptyBrain(), "open no bad", "open notepad", "fix");
  ctl.store.loaded = true;
  const s = await page({ answers: { voice3_store: "" } });
  await s.click(tile(s, "Memory"));
  await settle(30);
  const edit = [...s.host.querySelectorAll(".vp-meanings button")].find((x) => x.textContent === "Edit");
  await s.click(edit);
  await settle(10);
  const box = s.host.querySelector('input[aria-label="What it means"]');
  assert.ok(box, "the edit box opens");
  await type(box, "open notes");
  await s.click([...s.host.querySelectorAll(".vp-meanings button")].find((x) => x.textContent === "Save"));
  await settle(30);
  assert.equal(ctl.store.brain.corrections.at(-1)?.meant, "open notes");
  await s.unmount();
});
