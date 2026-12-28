// A MediaPipe graph that hits an internal error stays broken, so the camera loop rebuilds the models (2026-12-27:
// hands stopped showing after "ROI width and height must be > 0").
import { test } from "node:test";
import assert from "node:assert/strict";
import { brokenGraph } from "../../src/lib/camera/graphErr.ts";

test("broken MediaPipe graph errors are recognized; ordinary errors are not", () => {
  assert.equal(brokenGraph('Encountered multiple errors: INTERNAL: Graph has errors: Calculator::Process() failed: RET_CHECK failure roi->width > 0'), true);
  assert.equal(brokenGraph("INTERNAL: CalculatorGraph::Run() failed: WaitUntilIdle failed"), true);
  assert.equal(brokenGraph("Could not start video source"), false);
  assert.equal(brokenGraph("NotAllowedError: Permission denied"), false);
});
