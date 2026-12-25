// N183 Proof before done: no task shows Done without a green check or a clear "No check" label.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardLabel, boardState, proofLabel, taskProof } from "../../src/lib/proof.ts";

const idle = (proof) => ({ status: "idle", finished: null, proof });

test("a stopped session says Done only with a passing check or a clear No check", () => {
  assert.equal(boardLabel(idle({ state: "pass" })), "Done ✓");
  assert.equal(boardLabel(idle(null)), "Done · No check");
  assert.equal(boardLabel(idle({ state: "none" })), "Done · No check");
  assert.equal(boardLabel(idle({ state: "needsOk" })), "Done · Check needs your OK");
  for (const state of ["pass", "none", "needsOk", "", undefined]) {
    const label = boardLabel(idle(state === undefined ? undefined : { state }));
    assert.ok(label === "Done ✓" || label.includes("No check") || label.includes("needs your OK"), label);
  }
});

test("a running or failed check is never shown as Done", () => {
  for (const state of ["running", "fail", "timeout", "weakened"]) {
    const s = idle({ state });
    assert.ok(!boardLabel(s).startsWith("Done"), `${state}: ${boardLabel(s)}`);
    assert.notEqual(boardState(s), "done");
  }
  assert.equal(boardState(idle({ state: "running" })), "run");
  assert.equal(boardState(idle({ state: "weakened" })), "fail");
  assert.equal(boardLabel(idle({ state: "weakened" })), "Tests weakened");
  assert.equal(boardLabel(idle({ state: "timeout" })), "Check timed out");
});

test("other session states keep their labels", () => {
  assert.equal(boardLabel({ status: "waiting", waiting: "Wants permission" }), "Needs you");
  assert.equal(boardLabel({ status: "running" }), "Running");
  assert.equal(boardLabel({ status: "limited" }), "Out of usage");
  assert.equal(boardLabel({ status: "failed" }), "Failed");
  assert.equal(boardState({ status: "idle", finished: "merged", proof: { state: "fail" } }), "idle");
});

test("check labels are plain and short", () => {
  assert.deepEqual(proofLabel({ state: "pass" }), { label: "Check passed", tone: "ok" });
  assert.equal(proofLabel(null).label, "No check");
  assert.equal(proofLabel({ state: "fail" }).tone, "bad");
});

test("a completed Automation task shows a green check or No check", () => {
  assert.deepEqual(taskProof({ state: "completed", proof: "pass" }), { label: "✓ Checked", tone: "ok" });
  assert.deepEqual(taskProof({ state: "completed", proof: "none" }), { label: "No check", tone: "muted" });
  assert.deepEqual(taskProof({ state: "completed" }), { label: "No check", tone: "muted" });
  assert.equal(taskProof({ state: "running", proof: "" }), null);
});
