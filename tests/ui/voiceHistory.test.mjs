// Voice extras: the history browser's search and filters (words, date, worked or failed, ladder step).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterHistory, NO_HISTORY_FILTER } from "../../src/lib/voice/v3/history.ts";

const D = (d, h = 12) => new Date(2026, 11, d, h).getTime();
const E = [
  { id: 1, at: D(20), heard: "open notepad", ran: "Open the app notepad", via: "built-in" },
  { id: 2, at: D(22), heard: "tai pillow", ran: "", failed: "notFound" },
  { id: 3, at: D(24), heard: "resume the tunes", ran: "Play the music", via: "meaning match" },
  { id: 4, at: D(25), heard: "open no bad", ran: "Open the app notepad", via: "built-in", fixed: "open notes" },
];

test("newest first, every entry with no filter", () => {
  assert.deepEqual(filterHistory(E, NO_HISTORY_FILTER).map((e) => e.id), [4, 3, 2, 1]);
});

test("search words match what was heard, what ran or the fix", () => {
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, q: "notepad" }).map((e) => e.id), [4, 1]);
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, q: "notes" }).map((e) => e.id), [4]);
});

test("worked / failed: a fixed entry counts as failed", () => {
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, outcome: "worked" }).map((e) => e.id), [3, 1]);
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, outcome: "failed" }).map((e) => e.id), [4, 2]);
});

test("by date and by ladder step", () => {
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, day: "2026-12-24" }).map((e) => e.id), [3]);
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, step: "meaning" }).map((e) => e.id), [3]);
  assert.deepEqual(filterHistory(E, { ...NO_HISTORY_FILTER, step: "builtin" }).map((e) => e.id), [4, 1]);
});
