// N185 Router that learns from results: the Settings labels.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelOf, resultLine, standing } from "../../src/lib/routeLearn.ts";

const stat = (o) => ({ key: "ollama::small", job: "code", passes: 0, total: 0, checks: 0, votes: 0, lower: 0, failing: false, ...o });

test("no data and little data say Learning", () => {
  assert.deepEqual(standing(stat({}), 0.8), { label: "Learning (0 of 20)", tone: "muted" });
  assert.equal(standing(stat({ passes: 5, total: 5, lower: 0.65 }), 0.8).label, "Learning (5 of 20)");
});

test("two failed checks move a job up, even with little data", () => {
  assert.equal(standing(stat({ total: 3, failing: true }), 0.8).tone, "bad");
  assert.ok(standing(stat({ total: 30, lower: 0.9, failing: true }), 0.8).label.startsWith("Failed last 2"));
});

test("trusted numbers are Proven only above the target", () => {
  assert.equal(standing(stat({ passes: 20, total: 20, lower: 0.88 }), 0.8).label, "Proven");
  assert.equal(standing(stat({ passes: 18, total: 20, lower: 0.74 }), 0.8).label, "Below 80%");
  assert.equal(standing(stat({ passes: 18, total: 20, lower: 0.74 }), 0.7).label, "Proven");
});

test("votes are shown as weaker evidence", () => {
  assert.equal(resultLine(stat({ passes: 19, total: 20, lower: 0.804 })), "19 of 20 passed · at least 80%");
  assert.equal(resultLine(stat({ passes: 1.25, total: 1.25, lower: 0.3, votes: 1, checks: 1 })), "1 of 1 passed · at least 30% · 1 vote (count ¼)");
  assert.equal(modelOf("lmstudio::qwen3.5-4b"), "qwen3.5-4b");
});
