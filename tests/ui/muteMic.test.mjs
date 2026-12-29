// The mute button beside the companion (owner, 2026-12-28: "Add it"): muted means the microphone is closed, and only
// the owner's own unmute opens it: not "always listen", a follow-up, claps, a restart of voice control or Omnex.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");
const { VoiceController } = await load("src/lib/voice/controller.ts");
const { MUTE_KEY, saysMute } = await load("src/lib/voice/v3/mute.ts");
const { shouldResume } = await load("src/lib/companion/listen.ts");
const { payload } = await load("src/lib/companion/mainBridge.ts");
const { RADIAL, HOLO_RADIAL, radialPlan } = await load("src/lib/companion/interact.ts");
const { matchCommand } = await load("src/lib/voice/commands.ts");

function make() {
  const saved = {};
  let opened = 0;
  mockIPC(async (cmd, a) => {
    if (cmd === "settings_set") saved[a.key] = a.value;
    if (cmd === "voice3_app_names" || cmd === "voice3_windows") return [];
    return null;
  });
  const c = new VoiceController();
  c.prefs = { ...c.prefs, enabled: true, speaking: "off", followUp: true };
  c.engines = { ...c.engines, wake: true, hotkey: true, hearing: "local", speaking: "off" };
  c.limits = { ...c.limits, followUp: 300 };
  c.host = { page: "chat", settings: {}, setSetting: async () => {} };
  c.store.loaded = true;
  // The real openMic, with a fake microphone.
  c.newMic = () => ({ rate: 48000, frameMs: 20, open: async () => void opened++, close: () => {}, sound: () => {} });
  return { c, saved, opened: () => opened };
}

test("mute closes the mic, and follow-ups, wake listening and automatic starts can't open it", async () => {
  const { c, saved, opened } = make();
  await c.idle();
  assert.equal(c.ui.phase, "wake");
  assert.equal(c.ui.micOn, true);
  c.mute();
  await settle(5);
  assert.equal(c.ui.micOn, false);
  assert.equal(c.ui.phase, "asleep");
  assert.equal(saved[MUTE_KEY], "1");
  const n = opened();
  await c.idle(true); // after a typed command: normally a follow-up window
  await c.idle();
  await c.listen(); // a clap, a gesture, a game, a click on Argus
  c.resumeWake(); // "always listen", "welcome back", being shaken awake
  await settle(5);
  assert.equal(opened(), n, "never opened again");
  assert.equal(c.ui.micOn, false);
  assert.match(c.ui.reply, /muted/i, "says why it isn't listening");
  assert.equal(shouldResume(c.ui, c.pausedByUser, true), false);
});

test("one unmute brings the wake phrase back; the hotkey unmutes and listens", async () => {
  const { c, saved } = make();
  await c.idle();
  c.mute();
  c.unmute();
  await settle(5);
  assert.equal(c.ui.phase, "wake");
  assert.equal(c.ui.micOn, true);
  assert.equal(c.ui.muted, false);
  assert.equal(saved[MUTE_KEY], "0");
  c.mute();
  c.hotkey();
  await settle(5);
  assert.equal(c.ui.muted, false);
  assert.equal(c.ui.phase, "command");
  assert.equal(c.ui.micOn, true);
});

test("still muted after voice control or Omnex restarts", async () => {
  const { c } = make();
  await c.idle();
  c.mute();
  c.shutdown();
  await c.idle();
  assert.equal(c.ui.micOn, false);
  assert.equal(c.ui.phase, "asleep");
  const b = make();
  b.c.restoreMute({ [MUTE_KEY]: "1" });
  await b.c.idle();
  assert.equal(b.opened(), 0);
  b.c.unmute();
  await settle(5);
  assert.equal(b.c.ui.phase, "wake");
  b.c.restoreMute({ [MUTE_KEY]: "1" });
  assert.equal(b.c.ui.muted, false, "later settings loads don't bring an old mute back");
});

test("a mic that was still opening when mute was pressed is closed again", async () => {
  const { c } = make();
  let go;
  let closed = 0;
  c.newMic = () => ({ rate: 48000, frameMs: 20, open: () => new Promise((r) => (go = r)), close: () => void closed++ });
  const p = c.idle();
  await settle(5);
  c.mute();
  go();
  await p;
  await settle(5);
  assert.equal(c.ui.micOn, false);
  assert.ok(closed >= 1);
});

test("“stop listening” and “turn off my mic” really mute; “that's all” and “go to sleep” keep the wake phrase", () => {
  for (const t of ["stop listening", "Stop listening.", "mute yourself", "turn off my mic", "turn off the microphone", "mute my mic", "mute the microphone", "Argus, stop listening"]) assert.ok(saysMute(t), t);
  for (const t of ["that's all", "go to sleep", "goodbye", "mute", "mute the music", "stop"]) assert.ok(!saysMute(t), t);
  for (const t of ["turn off my mic", "mute my mic", "mute the microphone", "stop listening"]) assert.equal(matchCommand(t)?.action, "voice_sleep", t);
});

test("the companion is told, and both right-click menus have mute", async () => {
  const { c } = make();
  await c.idle();
  c.mute();
  assert.equal(payload(c.ui).muted, true);
  assert.equal(payload(c.ui).voiceOn, true, "voice control is on, only the mic is off");
  assert.ok(RADIAL.some((r) => r.id === "mute"));
  assert.ok(HOLO_RADIAL.some((r) => r.id === "mute"));
  assert.deepEqual(radialPlan("mute"), { cmd: "mute" });
  assert.deepEqual(radialPlan("unmute"), { cmd: "unmute" });
});

test("the button shows on or off, sends mute or unmute, and hides when voice control is off", async () => {
  const { MicButton } = await load("src/companion/MicButton.tsx");
  const sent = [];
  const go = async (v) => {
    const s = await render(React.createElement(MicButton, { voice: v, x: 100, y: 100, send: (op) => sent.push(op) }), {});
    return s.host.querySelector("button");
  };
  const on = await go({ muted: false, voiceOn: true });
  assert.equal(on.getAttribute("aria-pressed"), "false");
  assert.match(on.getAttribute("aria-label"), /mute/i);
  assert.ok(on.className.includes("cw-solid"), "takes clicks in the click-through window");
  on.click();
  const off = await go({ muted: true, voiceOn: true });
  assert.equal(off.getAttribute("aria-pressed"), "true");
  assert.match(off.textContent, /muted/i);
  off.click();
  assert.deepEqual(sent, ["mute", "unmute"]);
  assert.equal(await go({ muted: false, voiceOn: false }), null);
});

test("saying “stop listening” ends muted, so “always listen” leaves it alone; “that's all” does not mute", async () => {
  const { c } = make();
  await c.idle();
  await c.handleTyped("stop listening");
  await settle(60);
  assert.equal(c.ui.muted, true);
  assert.equal(c.ui.micOn, false);
  assert.equal(shouldResume(c.ui, c.pausedByUser, true), false);
  c.unmute();
  await settle(5);
  await c.handleTyped("that's all");
  await settle(60);
  assert.equal(c.ui.muted, false);
  assert.equal(shouldResume(c.ui, c.pausedByUser, true), true);
});
