// Fast Brain step 1, Task 7: "stop listening" mutes only when said to Argus. Run: node --test tests/ui/stopGuard.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load } from "../screens/harness.mjs";

after(close);
const { stopCheck } = await load("src/lib/voice/v3/stopGuard.ts");
const sleep = [{ action: "voice_sleep", args: {} }];

test("said to Argus it mutes; said into the room he asks first", () => {
  assert.equal(stopCheck(sleep, "stop listening", true), "run");
  assert.equal(stopCheck(sleep, "Stop listening.", false), "ask");
  assert.equal(stopCheck(sleep, "go to sleep", false), "run", "only the mute words ask (sleep keeps the wake phrase)");
  assert.equal(stopCheck([{ action: "open_app", args: { name: "x" } }], "stop listening", false), "run");
});
