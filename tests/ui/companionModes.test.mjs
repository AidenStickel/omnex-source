// Companion modes (Part 1b): what each mode changes on top of the saved settings, and what it says.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMode, modeLine, modeStatus } from "../../src/lib/companion/modes.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";

const S = { ...COMPANION_DEFAULTS, on: true };

test("each mode changes only what it needs; no mode changes nothing", () => {
  assert.deepEqual(applyMode(S, ""), S);
  const f = applyMode(S, "focus");
  assert.equal(f.soundsOn, false);
  assert.equal(f.roam, "stay");
  assert.equal(f.reactions, false);
  const g = applyMode(S, "game");
  assert.equal(g.soundsOn, false);
  const p = applyMode({ ...S, roam: "stay" }, "party");
  assert.equal(p.liveliness, 1);
  assert.equal(p.roam, "wander");
  const n = applyMode(S, "night");
  assert.equal(n.sleepAfter, 2);
  assert.ok(n.volume < S.volume);
  assert.equal(applyMode({ ...S, sleepAfter: 0 }, "night").sleepAfter, 2);
  assert.equal(S.soundsOn, true, "the saved settings stay as they are");
});

test("the mode is a setting the page reads", () => {
  assert.equal(decodeCompanion({ "companion.mode": "party" }).mode, "party");
  assert.equal(decodeCompanion({ "companion.mode": "rave" }).mode, "");
  assert.equal(applyMode(decodeCompanion({ "companion.mode": "focus" })).roam, "stay");
  assert.equal(modeStatus("night"), "Night mode is on");
  assert.equal(modeStatus(""), "No mode on");
});

test("start, already on, and end lines say how to get out", () => {
  assert.match(modeLine("focus", "").long, /stop focus mode/);
  assert.equal(modeLine("party", "").short, "Party time!");
  assert.match(modeLine("party", "party").short, /Already/);
  assert.equal(modeLine("", "night").short, "Back to normal!");
  assert.match(modeLine("", "").long, /No mode/);
});
