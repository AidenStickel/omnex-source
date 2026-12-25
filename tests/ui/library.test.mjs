// Your AI reads the library (N187): passage labels, archive age and the saved passages. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveAge, dateLabel, keepPassages, LIBRARY_KEEP, readerLine, sourceLine } from "../../src/lib/library.ts";

const p = (over = {}) => ({ file: "wikipedia_en_top_nopic_2026-10.zim", archive: "Wikipedia", date: "2026-10-01", path: "Eiffel_Tower", title: "Eiffel Tower", text: "The Eiffel Tower is in Paris.", ...over });
const now = new Date("2026-12-24T12:00:00Z");

test("each passage shows its article name and archive date", () => {
  assert.equal(dateLabel("2026-10-01"), "Oct 2026");
  assert.equal(dateLabel("2026-10"), "Oct 2026");
  assert.equal(dateLabel(""), "date unknown");
  assert.equal(dateLabel("someday"), "date unknown");
  assert.equal(sourceLine(p(), now), "Eiffel Tower · Wikipedia · Oct 2026");
});

test("an archive over a year old says so", () => {
  assert.equal(archiveAge("2026-10-01", now), "");
  assert.equal(archiveAge("2025-11-30", now), "over a year old");
  assert.equal(archiveAge("2023-01", now), "3 years old");
  assert.equal(archiveAge("", now), "");
  assert.equal(sourceLine(p({ date: "2024-06-01" }), now), "Eiffel Tower · Wikipedia · Jun 2024 (2 years old)");
});

test("passages are kept per answer, newest answers win when the list is full", () => {
  let store = {};
  for (let i = 0; i < LIBRARY_KEEP + 5; i++) store = keepPassages(store, `m${i}`, [p()]);
  assert.equal(Object.keys(store).length, LIBRARY_KEEP);
  assert.ok(!("m0" in store) && `m${LIBRARY_KEEP + 4}` in store);
  assert.deepEqual(keepPassages({}, "x", []), {}, "an answer without passages adds nothing");
});

test("the reader status line is plain", () => {
  assert.equal(readerLine({ installed: false, added: false, version: "3.5.2", uv: false }), "Needs uv, a free installer. Set up tells you how.");
  assert.equal(readerLine({ installed: false, added: false, version: "3.5.2", uv: true }), "Not set up yet.");
  assert.equal(readerLine({ installed: true, added: false, version: "3.5.2", uv: true }), "Installed (openzim-mcp 3.5.2). Press Set up to add it to Claude Code and Codex.");
  assert.equal(readerLine({ installed: true, added: true, version: "3.5.2", uv: true }), "Ready in Claude Code and Codex (openzim-mcp 3.5.2).");
});
