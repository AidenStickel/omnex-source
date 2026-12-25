// Voice extras, goal 13: the autopilot switch drawn in a fake page (Memory sheet). Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

test("the autopilot is off until turned on; turning it on starts its clocks; the size limit is saved", async () => {
  const { default: AutopilotCard } = await load("src/components/voicepage/extras/AutopilotCard.tsx");
  const s = await render(h(AutopilotCard), { settings_get_all: {}, settings_set: null });
  await settle(10);
  const box = s.host.querySelector('input[aria-label="Self-improve autopilot"]');
  assert.equal(box.checked, false, "off by default");
  assert.match(s.text(), /up to/);
  await s.click(box);
  await settle(10);
  const sets = s.sent("settings_set").map((c) => c.args);
  assert.equal(sets.find((a) => a.key === "device.voice.autopilot").value, "1");
  const st = JSON.parse(sets.find((a) => a.key === "device.voice.autopilotState").value);
  assert.ok(st.weekly > 0 && st.monthly > 0);
  const gb = s.host.querySelector('input[aria-label="Largest download in GB"]');
  assert.equal(gb.value, "10");
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(gb, "4");
  await React.act(async () => void gb.dispatchEvent(new window.Event("input", { bubbles: true })));
  await settle(5);
  assert.equal(s.sent("settings_set").map((c) => c.args).find((a) => a.key === "device.voice.autopilotMaxGb").value, "4");
  await s.unmount();
});
