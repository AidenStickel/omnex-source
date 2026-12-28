// Argus Mind quick facts ("who is …", "define …") follow the knowledge setting: offline by default (end-goal answer 6).
import test from "node:test";
import assert from "node:assert/strict";
import { factSource } from "../../src/lib/argus/mind/factSource.ts";

test("quick facts stay offline by default; web only when set or asked for in the sentence", () => {
  assert.deepEqual(factSource(undefined, "ada lovelace"), { web: false, topic: "ada lovelace" });
  assert.deepEqual(factSource("offline", "photosynthesis?"), { web: false, topic: "photosynthesis" });
  assert.equal(factSource("web", "ada lovelace").web, true);
  const asked = factSource("offline", "ada lovelace, look it up online");
  assert.equal(asked.web, true);
  assert.equal(asked.topic, "ada lovelace");
});
