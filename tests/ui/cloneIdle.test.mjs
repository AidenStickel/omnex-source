// Justin's voice on demand (owner, 2026-12-29: "offload justin"): the settings, the status line and the set lines
// made ahead. The idle timer, cache keys and eviction are Rust (src-tauri/src/clone_voice/plan.rs tests); these pin
// the page's side, which mirrors them. Run: node --test tests/ui/cloneIdle.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { FAST_WAIT_S, IDLE_DEFAULT, idleInput, NOT_READY_CHOICES, parseIdleMins, parseNotReady, statusText } from "../../src/lib/voice/v3/cloneIdle.ts";
import { setLines } from "../../src/lib/voice/v3/cloneLines.ts";

test("idle minutes: 5 by default, 0 means never, whole minutes up to 240", () => {
  assert.equal(IDLE_DEFAULT, 5);
  assert.equal(parseIdleMins(undefined), 5);
  assert.equal(parseIdleMins("0"), 0);
  assert.equal(parseIdleMins(" 12 "), 12);
  for (const bad of ["", "-1", "2.5", "abc", "241"]) assert.equal(parseIdleMins(bad), 5, bad);
  assert.equal(idleInput("7"), 7);
  assert.equal(idleInput("999"), 240, "clamped");
  assert.equal(idleInput("-3"), 0);
  assert.equal(idleInput("2.6"), 3);
  assert.equal(idleInput(""), 5);
  assert.equal(idleInput("x"), 5);
});

test("if Justin isn't ready: wait a few seconds then the fast voice, unless set to wait", () => {
  assert.equal(parseNotReady(undefined), "fast");
  assert.equal(parseNotReady("wait"), "wait");
  assert.equal(parseNotReady("junk"), "fast");
  assert.equal(FAST_WAIT_S, 6);
  assert.deepEqual(NOT_READY_CHOICES.map((c) => c.id), ["fast", "wait"]);
  assert.match(NOT_READY_CHOICES[0].label, /6 s.*fast voice/);
});

test("the status line says loaded or unloaded and how many lines are cached", () => {
  const base = { loaded: true, loading: false, ours: true, lines: 42, bytes: 3 * 1048576, idleMins: 5, notReady: "fast", idleSecs: 10, queued: 0, unloads: 0, line: "" };
  assert.equal(statusText(null), "Justin's voice: checking…");
  assert.equal(statusText(base), "Justin's voice: loaded, 42 lines cached · 3.0 MB · unloads after 5 min idle");
  assert.equal(statusText({ ...base, loaded: false, lines: 1, bytes: 0 }), "Justin's voice: unloaded, 1 line cached");
  assert.match(statusText({ ...base, loading: true, loaded: false }), /^Justin's voice: loading/);
  assert.match(statusText({ ...base, ours: false }), /started outside Omnex, so it stays loaded/);
  assert.match(statusText({ ...base, queued: 9 }), /9 waiting to be made/);
  assert.doesNotMatch(statusText({ ...base, idleMins: 0 }), /unloads after/);
});

test("set lines: welcome home, greetings, timers and the instant replies, in the pieces the speaker sends", () => {
  const lines = setLines({ address: "sir", warm: ["Done.", "One moment, sir."] });
  for (const want of ["Welcome home, sir.", "Good morning, sir.", "Good evening, sir.", "5 minutes timer is done.", "1 hour timer is done.", "Done.", "One moment, sir.", "All systems nominal, sir.", "Consider it done, sir."]) {
    assert.ok(lines.includes(want), want);
  }
  // "Good afternoon, sir. Welcome back." goes as its first sentence first (checked pieces) and whole (stream pieces).
  assert.ok(lines.includes("Good afternoon, sir.") && lines.includes("Welcome back."));
  assert.equal(new Set(lines).size, lines.length, "no repeats");
  assert.ok(lines.every((l) => l.length > 0 && l.length <= 200));
  const named = setLines({ address: "name", name: "Sam" });
  assert.ok(named.includes("Welcome home, Sam.") && !named.some((l) => l.includes("sir")));
  assert.ok(setLines({ address: "none" }).includes("Welcome home."));
});
