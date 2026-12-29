// The Code page's progress card (owner, 2026-12-28: "a progress bar tracker for omnex code side"). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, progress, turnOf } from "../../src/lib/codeProgress.ts";

const T0 = 1_000_000;
const base = { live: "", thinking: 0, status: "running", home: true, model: "qwen4:35b-a3b", now: T0 + 65_000 };
const user = { t: "user", at: T0, text: "Build a calculator" };

test("clock reads m:ss and h:mm:ss", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(65_000), "1:05");
  assert.equal(clock(3_725_000), "1:02:05");
  assert.equal(clock(-5), "0:00");
});

test("only the current turn counts", () => {
  const ev = [{ t: "user", at: 1 }, { t: "tool", name: "Read" }, { t: "result", ms: 5 }, user, { t: "tool", name: "Write" }];
  assert.deepEqual(turnOf(ev).map((e) => e.name), ["Write"]);
});

test("before anything comes back, a home AI says it is reading the instructions, with the time running", () => {
  const p = progress({ ...base, events: [user] });
  assert.equal(p.phase, "reading");
  assert.match(p.detail, /qwen4:35b-a3b is reading/);
  assert.equal(p.elapsedMs, 65_000);
  assert.equal(p.pct, null, "no number yet, so the bar keeps moving");
  const late = progress({ ...base, events: [user], now: T0 + 25 * 60_000 });
  assert.match(late.detail, /Still going/);
  assert.equal(progress({ ...base, home: false, events: [user] }).phase, "starting");
});

test("thinking, writing, a tool at work and waiting for you each say so", () => {
  assert.equal(progress({ ...base, events: [user], thinking: 500 }).phase, "thinking");
  assert.match(progress({ ...base, events: [user], thinking: 500 }).detail, /About 100 words of thinking/);
  const w = progress({ ...base, events: [user], live: "Here is the plan for the app" });
  assert.equal(w.phase, "writing");
  assert.equal(w.words, 7);
  const tool = progress({ ...base, events: [user, { t: "tool", id: "a", name: "Write", summary: "Write: index.html" }] });
  assert.equal(tool.phase, "tool");
  assert.equal(tool.title, "Working: Write: index.html");
  assert.deepEqual(tool.steps, [{ label: "Write: index.html", state: "run" }]);
  const ask = progress({ ...base, events: [user, { t: "ask", summary: "Write: index.html" }] });
  assert.equal(ask.phase, "waiting");
  assert.match(ask.detail, /Allow or deny: Write: index.html/);
});

test("steps get a check when their result comes back, a cross when it failed; the to-do list gives a percentage", () => {
  const ev = [user, { t: "tool", id: "a", name: "Write", summary: "Write: index.html" }, { t: "toolResult", id: "a", ok: true }, { t: "tool", id: "b", name: "Bash", summary: "Bash: npm test" }, { t: "toolResult", id: "b", ok: false }];
  const p = progress({ ...base, events: ev });
  assert.equal(p.phase, "between");
  assert.deepEqual(p.steps.map((s) => s.state), ["done", "fail"]);
  const todos = [user, { t: "tool", name: "TodoWrite", todos: [{ content: "Write index.html", status: "completed" }, { content: "Add keyboard support", status: "in_progress", activeForm: "Adding keyboard support" }, { content: "Write README", status: "pending" }, { content: "Test it", status: "pending" }] }];
  const q = progress({ ...base, events: todos });
  assert.equal(q.pct, 25);
  assert.deepEqual(q.steps.map((s) => s.state), ["done", "run", "todo", "todo"]);
  assert.equal(q.steps[1].label, "Adding keyboard support");
});

test("a finished turn shows Done with the time, steps and files changed", () => {
  const ev = [user, { t: "tool", id: "a", name: "Write", summary: "Write: index.html" }, { t: "toolResult", id: "a", ok: true }, { t: "result", ok: true, ms: 754_000, at: T0 + 754_000 }];
  const d = progress({ ...base, status: "idle", events: ev, filesChanged: 2, adds: 130, dels: 0 });
  assert.equal(d.phase, "done");
  assert.equal(d.title, "Done in 12:34");
  assert.equal(d.detail, "1 step · 2 files changed (+130 −0)");
  assert.equal(d.pct, 100);
  const f = progress({ ...base, status: "failed", events: [user, { t: "result", ok: false, ms: 3000 }] });
  assert.equal(f.phase, "failed");
  assert.equal(f.title, "Stopped after 0:03");
});
