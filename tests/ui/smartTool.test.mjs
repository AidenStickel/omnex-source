// Text tools in a chat still on Smart pick (nothing sent yet) used to call the "smart" provider and fail. The key is
// now resolved to a real local model first (src/lib/smartTool.ts), and a saved Mock AI key opens as Smart pick.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { toolModel } from "../../src/lib/smartTool.ts";
import { isRemovedKey, liveKey, SMART_PICK } from "../../src/lib/smartPickKey.ts";

test("Smart pick resolves to the local model before a text tool runs", async () => {
  const seen = [];
  const resolve = async (key, text) => (seen.push([key, text]), { providerId: "ollama", model: "qwen3:4b" });
  assert.deepEqual(await toolModel("smart", "local", "Translate this", resolve), { providerId: "ollama", model: "qwen3:4b" });
  assert.deepEqual(seen, [[SMART_PICK, "Translate this"]]);
});

test("a chosen model passes through untouched", async () => {
  const resolve = async () => assert.fail("no lookup for a real model");
  assert.deepEqual(await toolModel("lmstudio", "qwen/qwen3-4b", "hi", resolve), { providerId: "lmstudio", model: "qwen/qwen3-4b" });
  assert.deepEqual(await toolModel("ollama", "hf.co/x::y", "hi", resolve), { providerId: "ollama", model: "hf.co/x::y" });
});

test("a saved Mock AI key is treated as Smart pick", async () => {
  const resolve = async () => ({ providerId: "ollama", model: "qwen4:35b-a3b" });
  assert.deepEqual(await toolModel("mock", "mock-claude-style", "rewrite", resolve), { providerId: "ollama", model: "qwen4:35b-a3b" });
});

test("with no local model the key goes as is (the app side uses the Mind quick model)", async () => {
  assert.deepEqual(await toolModel("smart", "local", "hi", async () => null), { providerId: "smart", model: "local" });
  assert.deepEqual(await toolModel("smart", "local", "hi", async () => { throw new Error("offline"); }), { providerId: "smart", model: "local" });
});

test("liveKey: missing, malformed and Mock AI keys open as Smart pick", () => {
  for (const k of [null, undefined, "", "mock::mock-claude-style", "mock::mock-slow", "nonsense"]) assert.equal(liveKey(k), SMART_PICK, String(k));
  assert.equal(liveKey("ollama::qwen3:4b"), "ollama::qwen3:4b");
  assert.equal(liveKey(SMART_PICK), SMART_PICK);
  assert.ok(isRemovedKey("mock::x"));
  assert.ok(!isRemovedKey("ollama::mock-model"));
});
