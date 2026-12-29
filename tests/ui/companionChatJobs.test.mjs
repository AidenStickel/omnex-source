// Companion Part 1d: long jobs run in the background with a small job list; you keep chatting and it tells you when
// each one finishes (once per job, and when it first needs you).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { finishLine, jobRow, JobList, jobs, setJobAlert, took } from "../../src/lib/companion/chat/jobs.ts";

function clock(start = 0) {
  let t = start;
  return { now: () => t, add: (ms) => (t += ms) };
}

test("add, update and finish: the alert fires once per job", () => {
  const c = clock(1_000_000);
  const told = [];
  const list = new JobList((j) => told.push(`${j.title}:${j.status}`), c.now);
  let changes = 0;
  const un = list.subscribe(() => changes++);
  const a = list.add({ title: "Fix the build", kind: "code", ref: "s1" });
  const b = list.add({ title: "Open Chrome", kind: "agent" });
  assert.equal(list.running().length, 2);
  assert.equal(list.jobs[0].id, b, "newest first");
  c.add(30_000);
  list.update(a, { line: "Running the tests…" });
  assert.equal(told.length, 0);
  list.update(a, { status: "needs", line: "Allow editing?" });
  assert.deepEqual(told, ["Fix the build:needs"]);
  list.update(a, { status: "needs" });
  assert.equal(told.length, 1, "needs you is said once");
  list.update(a, { status: "running" });
  c.add(60_000);
  list.finish(a, "done", "Fixed 2 files.");
  list.finish(a, "done");
  assert.deepEqual(told, ["Fix the build:needs", "Fix the build:done"]);
  const j = list.jobs.find((x) => x.id === a);
  assert.equal(j.endedAt - j.startedAt, 90_000);
  list.finish(b, "failed", "Chrome isn't installed.");
  assert.equal(told.length, 3);
  assert.equal(list.running().length, 0);
  list.clearDone();
  assert.equal(list.jobs.length, 0);
  un();
  const before = changes;
  list.add({ title: "x", kind: "ai" });
  assert.equal(changes, before, "unsubscribed");
});

test("job rows and what the companion says", () => {
  const j = { id: "1", title: "Fix the build", kind: "code", status: "running", startedAt: 0, endedAt: null, line: "", ref: null };
  assert.equal(jobRow(j, 180_000), "Fix the build · Code · 3 min · running");
  assert.equal(jobRow({ ...j, status: "needs" }, 45_000), "Fix the build · Code · 45 s · needs you");
  assert.equal(finishLine({ ...j, status: "done", line: "Fixed 2 files." }), "Done: Fix the build. Fixed 2 files.");
  assert.equal(finishLine({ ...j, status: "failed", line: "" }), "That didn't work: Fix the build.");
  assert.equal(finishLine({ ...j, status: "needs" }), "Fix the build needs you.");
  assert.equal(took(3_900_000), "1 h 5 min");
  assert.equal(took(59_000), "59 s");
});

test("the window's one list uses the alert run.ts sets", () => {
  const seen = [];
  setJobAlert((j) => seen.push(j.status));
  const id = jobs.add({ title: "Compare with Claude", kind: "compare" });
  jobs.finish(id, "done");
  assert.deepEqual(seen, ["done"]);
  jobs.clearDone();
});
