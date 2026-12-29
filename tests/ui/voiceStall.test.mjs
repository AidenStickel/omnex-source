// Fast Brain step 1, Task 2: a stalled microphone is reopened; the fast brain is warmed again when Ollama lost it.
// Run: node --test tests/ui/voiceStall.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { needsWarm, STALL_MS, stallWatch } from "../../src/lib/voice/v3/stallWatch.ts";

test("mic open, waiting for the wake phrase, no frames for 6 s: reopen it", () => {
  assert.equal(stallWatch({ now: 10_000 + STALL_MS, lastFrameAt: 10_000, micOpen: true, phase: "wake" }), "restart-mic");
  assert.equal(stallWatch({ now: 10_000 + STALL_MS, lastFrameAt: 10_000, micOpen: true, phase: "command" }), "restart-mic");
});

test("frames flowing, mic closed, busy or before the first frame: leave it", () => {
  assert.equal(stallWatch({ now: 10_500, lastFrameAt: 10_000, micOpen: true, phase: "wake" }), "ok");
  assert.equal(stallWatch({ now: 99_000, lastFrameAt: 10_000, micOpen: false, phase: "wake" }), "ok");
  assert.equal(stallWatch({ now: 99_000, lastFrameAt: 10_000, micOpen: true, phase: "speaking" }), "ok");
  assert.equal(stallWatch({ now: 99_000, lastFrameAt: 0, micOpen: true, phase: "wake" }), "ok");
});

test("the fast brain is warmed again only when Ollama answers and doesn't have it loaded", () => {
  assert.equal(needsWarm("qwen3:4b", ["qwen4:35b-a3b"]), true);
  assert.equal(needsWarm("qwen3:4b", ["qwen3:4b"]), false);
  assert.equal(needsWarm("qwen3:4b", ["qwen3:4b:latest"]), false);
  assert.equal(needsWarm("qwen3:4b", []), true, "restarted: nothing loaded");
  assert.equal(needsWarm("qwen3:4b", null), false, "Ollama is down: wait");
  assert.equal(needsWarm("", ["x"]), false);
});
