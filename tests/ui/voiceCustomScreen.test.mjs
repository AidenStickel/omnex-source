// Making your own voice command on the real screens: the home AI turns plain words into steps from the voice
// action list, the step builder edits them, Test is a dry run, Save keeps it (clashes refused), Run runs it;
// the list shows groups, uses, Omnex's suggestions waiting for an OK, and the "by itself" settings.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
after(() => { window.confirm = () => true; });

const empty = { v: 1, commands: [], targets: {}, scannedAt: 0 };
const settings = { "device.voice.localModel": "lmstudio::qwen3.5-4b" };

async function setValue(s, selector, text, kind = "input") {
  const el = s.host.querySelector(selector);
  assert.ok(el, selector);
  const proto = kind === "textarea" ? window.HTMLTextAreaElement.prototype : kind === "select" ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
    el.dispatchEvent(new window.Event(kind === "select" ? "change" : "input", { bubbles: true }));
  });
  await s.settle();
}

function answers(store, extra = {}) {
  let db = structuredClone(store);
  return {
    voice_learned_get: () => JSON.stringify(db),
    settings_get_all: settings,
    settings_set: null,
    voice_scan_default_roots: [],
    voice_targets_check: [],
    voice_hotkey_check: null,
    voice_understand: JSON.stringify({ actions: [{ action: "open_app", args: { name: "steam" } }, { action: "volume", args: { op: "set", level: "30" } }] }),
    voice_learned_save: ({ store: st }) => {
      db = JSON.parse(st);
      return db.commands.length;
    },
    voice_learned_set_on: ({ phrases }) => phrases.length,
    voice_learned_remove: ({ phrases }) => phrases.length,
    ...extra,
  };
}

test("plain words become checked steps; Test is a dry run; Save keeps it; Run runs it", async () => {
  const { LearnedCommandsSettings } = await load("src/components/voice/LearnedCommandsSettings.tsx");
  const s = await render(h(LearnedCommandsSettings), answers(empty));
  await s.click("New command");
  await s.settle(50);
  await setValue(s, 'input[aria-label="What you\'ll say"]', "game time");
  await setValue(s, 'textarea[aria-label="What it should do"]', "open steam and set the volume to 30", "textarea");
  await s.click("Make the steps");
  await settleUntil(() => !!s.host.querySelector('[aria-label="Step 2"]'));
  const ask = s.sent("voice_understand")[0].args;
  assert.equal(ask.engine, "local", "the home AI");
  assert.match(ask.system, /at most 20/);
  assert.match(ask.text, /game time/);
  assert.ok(s.host.querySelector('[aria-label="Step 2"]'), "two steps in the builder");
  await s.click("Add a step");
  assert.ok(s.host.querySelector('[aria-label="Step 3"]'));
  await s.click(s.host.querySelector('[aria-label="Remove step 3"]'));
  await s.click("Test");
  await settleUntil(() => /Looks good\./.test(s.text()));
  assert.match(s.text(), /1\. Open the app “steam”/);
  assert.match(s.text(), /Looks good\./);
  await s.click("Save");
  await settleUntil(() => s.sent("voice_learned_save").length > 0 && /Made by me/.test(s.text()));
  const saved = JSON.parse(s.sent("voice_learned_save")[0].args.store).commands;
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0].phrase, saved[0].origin, saved[0].on, saved[0].steps.length], ["game time", "mine", true, 2]);
  assert.match(s.text(), /Made by me/);
  const ran = [];
  window.addEventListener("omnex:voice-run", (e) => ran.push(e.detail.text));
  await s.click("Run it now");
  assert.deepEqual(ran, ["game time"]);
  await s.unmount();
});

test("a phrase that is already a built-in is refused", async () => {
  const { LearnedCommandsSettings } = await load("src/components/voice/LearnedCommandsSettings.tsx");
  const s = await render(h(LearnedCommandsSettings), answers(empty));
  await s.click("New command");
  await s.settle(50);
  await setValue(s, 'input[aria-label="What you\'ll say"]', "open settings");
  await s.click("Add a step");
  await setValue(s, 'input[aria-label="name"]', "steam");
  await s.click("Save");
  await s.settle(20);
  assert.match(s.text(), /built-in/);
  assert.equal(s.sent("voice_learned_save").length, 0);
  await s.unmount();
});

test("the list: groups, uses, a Test per command, and Omnex's risky suggestions need an OK", async () => {
  const { LearnedCommandsSettings } = await load("src/components/voice/LearnedCommandsSettings.tsx");
  const store = {
    ...empty,
    commands: [
      { phrase: "music time", kind: "group", steps: [{ action: "open_app", args: { name: "spotify" } }, { action: "media", args: { op: "play" } }], targets: [], source: "auto", on: true, origin: "auto", uses: 3, lastUsed: 1_766_000_000_000, note: "You said it 3 times." },
      { phrase: "tidy my desk", kind: "group", steps: [{ action: "window", args: { op: "close", name: "notepad" } }], targets: [], source: "auto", on: false, origin: "auto", status: "suggested" },
      { phrase: "search youtube for {thing}", kind: "group", steps: [{ action: "web_search", args: { query: "{thing}", engine: "youtube" } }], targets: [], source: "mine", on: true, origin: "mine" },
    ],
  };
  const asked = [];
  window.confirm = async (m) => {
    asked.push(m);
    return true;
  };
  const s = await render(h(LearnedCommandsSettings), answers(store));
  assert.match(s.text(), /3 commands · 2 on · no limit/);
  assert.match(s.text(), /used 3×/);
  const groups = [...s.host.querySelectorAll('select[aria-label="Group"] option')].map((o) => o.textContent);
  assert.ok(groups.includes("Made by Omnex (2)") && groups.includes("Made by me (1)") && groups.includes("Suggested by Omnex (1)"), groups.join(" | "));
  await setValue(s, 'select[aria-label="Group"]', "Suggested", "select");
  assert.match(s.text(), /1 shown/);
  await s.click(s.host.querySelector('input[aria-label="Use “tidy my desk”"]'));
  await s.settle(20);
  assert.equal(asked.length, 1, "a risky suggestion asks first");
  const saved = JSON.parse(s.sent("voice_learned_save")[0].args.store).commands.find((c) => c.phrase === "tidy my desk");
  assert.equal(saved.on, true);
  assert.equal(saved.status, undefined, "no longer waiting");
  await setValue(s, 'select[aria-label="Group"]', "All", "select");
  await s.click("Test");
  await s.settle(20);
  assert.match(s.text(), /Test: “music time”.*1\. Open the app “spotify”.*Everything it opens is on this computer/);
  await s.unmount();
});

test("'by itself' settings: how often, which AI, from what", async () => {
  const { AutoCommandsSettings } = await load("src/components/voice/AutoCommandsSettings.tsx");
  const s = await render(h(AutoCommandsSettings), { settings_get_all: {}, settings_set: null });
  await setValue(s, 'select[aria-label="How often"]', "daily", "select");
  await setValue(s, 'select[aria-label="Which AI"]', "cloud", "select");
  const last = JSON.parse(s.sent("settings_set").at(-1).args.value);
  assert.deepEqual([last.when, last.brain, last.time], ["daily", "cloud", "09:00"]);
  assert.match(s.text(), /uses my plan/);
  await s.unmount();
});

test("shortcuts are registered, a pressed shortcut, Test's Run and Omnex starting run commands; what was said is kept", async () => {
  const { startTriggers, historyWatcher } = await load("src/lib/voice/triggers.ts");
  const { emit } = await import("@tauri-apps/api/event");
  const store = {
    ...empty,
    commands: [
      { phrase: "game time", kind: "group", steps: [{ action: "open_app", args: { name: "steam" } }], targets: [], source: "mine", on: true, origin: "mine", hotkey: "ctrl+alt+g", event: "omnex_start" },
      { phrase: "search youtube for {thing}", kind: "group", steps: [{ action: "web_search", args: { query: "{thing}" } }], targets: [], source: "mine", on: true, origin: "mine", hotkey: "ctrl+alt+y" },
      { phrase: "off one", kind: "group", steps: [{ action: "media", args: { op: "play" } }], targets: [], source: "mine", on: false, origin: "mine", hotkey: "ctrl+alt+o" },
    ],
  };
  const s = await render(h("div"), { ...answers(store), voice_hotkeys_apply: [], voice_history_add: null, voice_learned_used: true });
  const ran = [];
  const t = startTriggers({ run: (x) => ran.push(x), news: () => {} });
  await s.settle(30);
  assert.deepEqual(s.sent("voice_hotkeys_apply")[0].args.list, [["ctrl+alt+g", "game time"]], "only switched-on commands without blanks");
  assert.deepEqual(ran, ["game time"], "the Omnex-start event");
  await React.act(async () => emit("omnex://voice-command-hotkey", "game time"));
  window.dispatchEvent(new CustomEvent("omnex:voice-run", { detail: { text: "search youtube for cats" } }));
  await s.settle(10);
  assert.deepEqual(ran, ["game time", "game time", "search youtube for cats"]);
  t.watch({ heard: "open my roveplay logs", plan: [], suggestions: ["open roveplay"], reply: "I didn't understand that." });
  t.watch({ heard: "open my roveplay logs", plan: [], suggestions: ["open roveplay"], reply: "I didn't understand that." });
  t.watch({ heard: "open chrome", plan: [], suggestions: [], reply: "" });
  t.watch({ heard: "open chrome", plan: ["Open the app “chrome”"], suggestions: [], reply: "" });
  await s.settle(10);
  assert.deepEqual(s.sent("voice_history_add").map((c) => [c.args.heard, c.args.ok]), [["open my roveplay logs", false], ["open chrome", true]], "one record per request");
  t.stop();
  assert.equal(typeof historyWatcher, "function");
  await s.unmount();
});

test("Omnex makes commands by itself: new apps on at once, routines named by the home AI, failed requests built, never in Game mode", async () => {
  const { runAuto } = await load("src/components/voice/autoRunner.ts");
  const now = Date.now();
  const steam = { id: "app:steam", kind: "app", name: "Steam", path: "/sm/Steam.lnk", exe: null, shortcut: true, label: "Steam", tags: [] };
  const report = { targets: [steam], candidates: [{ phrase: "open steam", kind: "app", steps: [{ action: "open_app", args: { name: "Steam" } }], targets: [steam.id], source: "plain" }], ai: "", note: null, roots: [], tookMs: 1, job: null };
  const history = [0, 1, 2].flatMap((i) => [
    { at: now - (100 - i) * 60_000, heard: "open chrome and open godot", ok: true, plan: [] },
    { at: now - (50 - i) * 60_000, heard: "open my roveplay logs", ok: false, plan: [] },
  ]);
  const understand = ({ system }) => (/name voice commands/.test(system) ? "work setup" : JSON.stringify({ actions: [{ action: "open_folder", args: { place: "roveplay logs" } }] }));
  const base = { ...answers(empty), voice_commands_scan: report, voice_history_recent: history, voice_chat_prompts: [], voice_understand: understand, notification_add: null };
  let s = await render(h("div"), { ...base, gpu_mode_get: { mode: "game" } });
  assert.equal((await runAuto("idle")).skipped, "Game mode is on.");
  assert.equal(s.sent("voice_commands_scan").length, 0);
  await s.unmount();

  s = await render(h("div"), { ...base, gpu_mode_get: { mode: "code" } });
  const r = await runAuto("idle");
  await s.settle(10);
  assert.equal(s.sent("voice_commands_scan")[0].args.useAi, false, "the background scan uses no AI and leaves a running review alone");
  const saved = JSON.parse(s.sent("voice_learned_save").at(-1).args.store).commands;
  const by = (p) => saved.find((c) => c.phrase === p);
  assert.equal(by("open steam")?.on, true, "a new app's command is on at once");
  assert.deepEqual([by("work setup")?.origin, by("work setup")?.on, by("work setup")?.steps.length], ["auto", true, 2], "a routine named by the home AI");
  assert.deepEqual(by("open my roveplay logs")?.steps, [{ action: "open_folder", args: { place: "roveplay logs" } }], "a failed request built from voice actions");
  assert.equal(r.made.length, 2);
  const note = s.sent("notification_add")[0].args;
  assert.equal(note.kind, "info");
  assert.match(note.body, /I made 2 new commands/);
  assert.ok(s.sent("settings_set").some((c) => c.args.key === "device.voice.autoNews" && /say “/.test(c.args.value)), "said the next time voice is used");
  await s.unmount();
});
