// 5.12 (UI-01, UI-02, UI-08): Documents autosave. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { Autosaver } from "../../src/lib/docAutosave.ts";

const snap = (id, content, title = "T") => ({ id, title, format: "rich", content, projectId: "default" });

test("switching documents saves the old one with its own content", async () => {
  const saved = [];
  const a = new Autosaver(async (s) => void saved.push(s), 10_000);
  a.schedule(snap("A", "<p>A typed</p>"));
  // The page flushes before showing B, and the editor then holds B's HTML.
  await a.flush();
  a.schedule(snap("B", "<p>B</p>"));
  a.cancel();
  assert.deepEqual(saved.map((s) => [s.id, s.content]), [["A", "<p>A typed</p>"]]);
});

test("scheduling another document writes the first one at once", async () => {
  const saved = [];
  const a = new Autosaver(async (s) => void saved.push(s), 10_000);
  a.schedule(snap("A", "a"));
  a.schedule(snap("B", "b"));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(saved.map((s) => s.id), ["A"]);
  assert.equal(a.pending()?.id, "B");
  a.cancel();
});

test("the timer saves the latest snapshot, including the full title", async () => {
  const saved = [];
  const a = new Autosaver(async (s) => void saved.push(s), 5);
  a.schedule(snap("A", "x", "Pla"));
  a.schedule(snap("A", "x", "Plan"));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, "Plan");
});

test("cancel before delete drops the pending save", async () => {
  const saved = [];
  const a = new Autosaver(async (s) => void saved.push(s), 5);
  a.schedule(snap("A", "x"));
  a.cancel("B"); // another document: kept
  assert.ok(a.busy());
  a.cancel("A");
  assert.ok(!a.busy());
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(saved.length, 0);
});

test("busy() stays true while a save is being written", async () => {
  let release;
  const a = new Autosaver(() => new Promise((r) => (release = r)), 10_000);
  a.schedule(snap("A", "x"));
  const p = a.flush();
  assert.ok(a.busy());
  release();
  await p;
  assert.ok(!a.busy());
});
