// Voice extras in the voice panel (drawn in a fake page): live view, Repeat last, Teach this, Mute replies,
// a tip; and the Quiet hours card on the Voice page's Settings sheet. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const UI = { phase: "wake", micOn: true, status: "", heard: "", partial: "", plan: [], reply: "", error: "", notes: [], level: 0.4, help: false, panel: true, wakePaused: false, suggestions: [], times: "", log: [], countdown: null, macros: [], learned: [], ask: null };

test("panel extras: the step and sureness of the last command, Repeat, Teach this and Mute", async () => {
  const { logOk } = await load("src/lib/voice/v3/turnLog.ts");
  const { emptyBrain } = await load("src/lib/voice/v3/learning.ts");
  const quiet = await load("src/lib/voice/v3/quiet.ts");
  quiet.unmute();
  logOk(emptyBrain(), "could you please pause the music now", [{ action: "media", args: { op: "pause" } }], { heardMs: 100, understoodMs: 2, doneMs: 30, totalMs: 132, via: "synonym" });
  const { default: PanelExtras } = await load("src/components/voice/PanelExtras.tsx");
  const calls = [];
  const ctl = { handleTyped: async (t) => void calls.push(["typed", t]), fixRun: (id, t) => void calls.push(["fix", id, t]) };
  const s = await render(h(PanelExtras, { ctl, ui: { ...UI, heard: "could you please pause the music now" }, warnings: ["The meaning model is off, so understanding is limited."] }), {});
  await settle(20);
  const t = s.text();
  assert.match(t, /Answered by: Synonym/);
  assert.match(t, /Sure: 100%/);
  assert.match(t, /The meaning model is off/);
  assert.match(t, /You could also say “pause the music”/);
  await s.click(s.button("↻ Repeat last"));
  assert.deepEqual(calls[0], ["typed", "could you please pause the music now"]);
  await s.click(s.button("Teach this"));
  const box = s.host.querySelector('input[aria-label="What the last command should have done"]');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "open spotify");
  await React.act(async () => void box.dispatchEvent(new window.Event("input", { bubbles: true })));
  await s.click(s.button("Teach"));
  assert.equal(calls[1][0], "fix");
  assert.equal(calls[1][2], "open spotify");
  await s.click(s.button("🔇 Mute replies 1 h"));
  assert.ok(quiet.mutedUntil() > Date.now() + 3_500_000);
  assert.ok(s.button("🔈 Unmute replies"));
  quiet.unmute();
  await s.unmount();
});

test("Settings: quiet hours are saved", async () => {
  const { QuietHours } = await load("src/components/voicepage/extras/QuietHours.tsx");
  const s = await render(h(QuietHours), { settings_get_all: {}, settings_set: null });
  await settle(10);
  await s.click(s.host.querySelector('input[aria-label="Quiet hours on"]'));
  await settle(10);
  const saved = s.sent("settings_set").map((c) => c.args).find((a) => a.key === "device.voice.quietHours");
  assert.deepEqual(JSON.parse(saved.value), { on: true, from: "22:00", to: "07:00" });
  await s.unmount();
});
