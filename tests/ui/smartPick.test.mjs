// Smart pick (owner, 2026-12-28): the Home ask box and new chats send each message to the quick or the smart local
// model by a fixed rule (no AI call). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeOf, smartModel, smartRoute } from "../../src/lib/smartPick.ts";
import { chipLabel, isSmartPick, SMART_PICK } from "../../src/lib/smartPickKey.ts";

test("short, simple questions are quick", () => {
  for (const q of ["who wrote hamlet", "what time is it in Tokyo?", "hi", "capital of france", "let me know a good movie"]) assert.equal(smartRoute(q).route, "quick", q);
});

test("files, code, math, long text, several questions and reasoning words are hard", () => {
  assert.deepEqual(smartRoute("what is this", 1), { route: "hard", reason: "it has files" });
  assert.equal(smartRoute("why does `npm run build` fail").reason, "it has code");
  assert.equal(smartRoute("fix this: const x = 1;").reason, "it has code");
  assert.equal(smartRoute("what is 17 * 23").reason, "it has math");
  assert.equal(smartRoute("word ".repeat(31)).reason, "it is long");
  assert.equal(smartRoute("where is it? when does it open?").reason, "it asks several things");
  for (const q of ["Plan my week", "explain how vram works", "compare qwen and llama", "summarize this article"]) assert.equal(smartRoute(q).route, "hard", q);
});

test("the route's model when installed, then the other pick, then by size, else nothing", () => {
  const quick = "ollama::qwen3:4b", smart = "ollama::qwen4:35b-a3b";
  const both = ["ollama::qwen3:4b:latest", "ollama::qwen4:35b-a3b"];
  assert.equal(smartModel("quick", both, quick, smart), "ollama::qwen3:4b:latest", ":latest counts as the same model");
  assert.equal(smartModel("hard", both, quick, smart), "ollama::qwen4:35b-a3b");
  assert.equal(smartModel("hard", ["ollama::qwen3:4b"], quick, smart), "ollama::qwen3:4b", "the other pick when one is missing");
  const other = ["lmstudio::llama3.2:1b", "ollama::gemma3:12b", "ollama::mistral"];
  assert.equal(smartModel("quick", other, quick, smart), "lmstudio::llama3.2:1b", "smallest for quick");
  assert.equal(smartModel("hard", other, quick, smart), "ollama::gemma3:12b", "biggest for hard");
  assert.equal(smartModel("hard", ["ollama::mistral"], quick, smart), "ollama::mistral");
  assert.equal(smartModel("quick", [], quick, smart), null);
  assert.equal(sizeOf("ollama::qwen4:35b-a3b"), 35);
  assert.equal(sizeOf("ollama::mistral"), null);
});

test("the chip says Smart pick or the model's name", () => {
  assert.ok(isSmartPick(SMART_PICK));
  assert.equal(chipLabel(SMART_PICK), "Smart pick");
  assert.equal(chipLabel("ollama::qwen3:4b"), "qwen3:4b");
});
