// Argus JARVIS brain, Task 6: settings with the owner's defaults, and their rows on the Argus talk card.
// Run: node --test tests/ui/brainSettings.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";
import { BRAIN_DEFAULTS, BRAIN_KEYS, decodeBrain, encodeBrain, proactiveOf, talkProactivity } from "../../src/lib/argus/brain/settings.ts";

after(close);

test("defaults: brain on, shortcuts on, cloud ask each time, real-world up to checkout, steps on a panel, learn on", () => {
  const d = decodeBrain({});
  assert.deepEqual({ on: d.on, shortcuts: d.shortcuts, cloud: d.cloud, realWorld: d.realWorld, narrate: d.narrate, learn: d.learn }, { on: true, shortcuts: true, cloud: "ask", realWorld: "checkout", narrate: "panel", learn: true });
  assert.match(d.zim, /wikipedia_en_all_mini_2026-09\.zim$/);
  assert.deepEqual(d.folders, ["Documents", "N:\\CodingStuff"]);
  const s = decodeBrain({ [BRAIN_KEYS.on]: "0", [BRAIN_KEYS.cloud]: "loud", [BRAIN_KEYS.realWorld]: "all", [BRAIN_KEYS.folders]: "C:\\a; D:\\b ;", [BRAIN_KEYS.narrate]: "voice" });
  assert.equal(s.on, false);
  assert.equal(s.cloud, "ask", "a bad value falls back");
  assert.equal(s.realWorld, "all");
  assert.equal(s.narrate, "voice");
  assert.deepEqual(s.folders, ["C:\\a", "D:\\b"]);
  assert.equal(encodeBrain("on", false), "0");
  assert.equal(encodeBrain("folders", ["a", "b"]), "a;b");
  assert.equal(BRAIN_DEFAULTS.cloud, "ask");
});

test("proactive: off / important / often maps onto Argus Talk's setting, often by default", () => {
  assert.equal(proactiveOf(undefined), "often");
  assert.equal(proactiveOf("matters"), "important");
  assert.equal(proactiveOf("asked"), "off");
  assert.equal(talkProactivity("often"), "very");
});

test("the rows on the Argus talk card save each setting", async () => {
  const { BrainRows } = await load("src/components/argus/BrainRows.tsx");
  const s = await render(React.createElement(BrainRows), { settings_get_all: { "device.argus.brain.memory": JSON.stringify([{ id: 1, text: "The owner's dog is Rex", kind: "person", at: 1 }]) }, settings_set: null });
  await settleUntil(() => /1 kept/.test(s.text()));
  for (const t of ["Understand anything", "Instant shortcuts", "Cloud help", "Real-world tasks", "Show the steps", "Learn about me", "Offline Wikipedia", "My folders"]) assert.match(s.text(), new RegExp(t));
  assert.equal(s.host.querySelector('select[aria-label="Cloud help"]').value, "ask");
  assert.equal(s.host.querySelector('select[aria-label="Real-world tasks"]').value, "checkout");
  await s.click(s.host.querySelector('[aria-label="Instant shortcuts"]'));
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.argus.brain.shortcuts", value: "0" });
  await s.click([...s.host.querySelectorAll("button")].find((b) => b.textContent === "Forget all"));
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.argus.brain.memory", value: "[]" });
  await s.click(s.host.querySelector('[aria-label="Understand, then act"]'));
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.argus.brain.on", value: "0" });
  assert.ok(!/Cloud help/.test(s.text()), "the rest hides while it's off");
});
