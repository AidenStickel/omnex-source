// N184 Plan in the cloud, build at home: the card's labels.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { money, savingsLine, stepTag, runLabel, isActive } from "../../src/lib/planbuild.ts";

const savings = (o) => ({ spentUsd: 0, allPlannerUsd: 0, savedUsd: 0, cloudTokens: 0, allPlannerCloudTokens: 0, cloudCalls: 0, homeCalls: 0, steps: 0, builtByBuilder: 0, builtByPlanner: 0, ...o });

test("the savings line shows dollars, steps built at home and cloud plan use", () => {
  const line = savingsLine(savings({ spentUsd: 0.05, savedUsd: 0.15, cloudTokens: 3000, allPlannerCloudTokens: 12000, cloudCalls: 2, homeCalls: 6, steps: 5, builtByBuilder: 4, builtByPlanner: 1 }));
  assert.equal(line, "Saved $0.15 (spent $0.05) · 4 of 5 steps built at home · cloud plan use 25% of an all-cloud run");
});

test("a home-only run says nothing went to the cloud; an unknown price shows what was spent", () => {
  assert.equal(savingsLine(savings({ steps: 2, builtByBuilder: 2, homeCalls: 3 })), "Saved $0 (spent $0) · 2 of 2 steps built at home · nothing sent to the cloud");
  assert.ok(savingsLine(savings({ savedUsd: null, spentUsd: 0.004, cloudCalls: 1 })).startsWith("Spent <$0.01"));
  assert.equal(money(1.234), "$1.23");
});

test("step tags say who built it and never call a failed step done", () => {
  const s = (state, doneBy = "", attempts = []) => ({ n: 1, step: { files: [], newFiles: [], change: "", checkText: "" }, state, doneBy, attempts });
  assert.deepEqual(stepTag(s("done", "builder")), { label: "✓ Home", tone: "ok" });
  assert.deepEqual(stepTag(s("done", "planner")), { label: "✓ Planner", tone: "ok" });
  assert.equal(stepTag(s("failed")).tone, "bad");
  assert.equal(stepTag(s("building", "", [{ pass: false }, { pass: false }])).label, "Trying again (2 failed)");
  assert.equal(stepTag(s("waiting")).label, "Waiting");
});

test("run labels are short and plain", () => {
  assert.equal(runLabel("done"), "Done ✓");
  assert.equal(runLabel("refused"), "Not started");
  assert.ok(isActive({ state: "building" }));
  assert.ok(!isActive({ state: "failed" }));
});
