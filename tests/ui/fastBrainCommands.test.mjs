// Fast Brain step 1: the voice phrases ("what's new" is the quick briefing; "what's new in Omnex" still opens the
// page) and the one-time wake phrase move from "Hey Pal" to "Hey Argus". Run: node --test tests/ui/fastBrainCommands.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { matchCatalog } from "../../src/lib/voice/catalog.ts";
import { normalize } from "../../src/lib/voice/text.ts";
import { FAST_BRAIN, installFastBrain } from "../../src/lib/voice/fastBrainCommands.ts";
import { wakeMigration } from "../../src/lib/voice/v3/wakeMove.ts";

installFastBrain();

test("“what's new” and friends are the briefing, ahead of the What's New page", () => {
  for (const t of ["what's new", "What's new?", "whats up", "anything new", "what did I miss", "catch me up", "hey argus what's new"]) {
    const st = matchCommand(t);
    assert.deepEqual(st && { action: st.action, op: st.args.op }, { action: "argus_fast", op: "whatsnew" }, t);
  }
  assert.deepEqual(matchCommand("what's new in Omnex"), { action: "open_page", args: { page: "whatsnew" } });
});

test("every Fast Brain example matches its own entry", async () => {
  const { talkLive } = await import("../../src/lib/argus/talk/talkCommands.ts");
  talkLive.argus = true; // the panel phrases count only while Argus is the companion
  for (const e of FAST_BRAIN) {
    const n = normalize(e.example);
    assert.ok(matchCatalog(n, e.example), e.example);
  }
  talkLive.argus = false;
});

test("the wake phrase moves from “Hey Pal” to “Hey Argus” once", () => {
  assert.deepEqual(wakeMigration({ "device.voice.wakePhrase": "Hey Pal" }), { "device.voice.wakePhrase": "Hey Argus", "device.voice.wakeMigrated": "1" });
  assert.deepEqual(wakeMigration({ "device.voice.wakePhrase": "hey pal." }), { "device.voice.wakePhrase": "Hey Argus", "device.voice.wakeMigrated": "1" });
  assert.deepEqual(wakeMigration({ "device.voice.wakePhrase": "Hey Jarvis" }), { "device.voice.wakeMigrated": "1" }, "a phrase the owner picked stays");
  assert.equal(wakeMigration({ "device.voice.wakePhrase": "Hey Pal", "device.voice.wakeMigrated": "1" }), null, "never twice");
});

test("show / hide a panel by voice, only while Argus is the companion", async () => {
  const { talkLive } = await import("../../src/lib/argus/talk/talkCommands.ts");
  talkLive.argus = true;
  const op = (t) => matchCommand(t)?.args;
  assert.deepEqual(op("show PC details"), { op: "panel", arg: "show|pc" });
  assert.deepEqual(op("show my reminders"), { op: "panel", arg: "show|reminders" });
  assert.deepEqual(op("show messages"), { op: "panel", arg: "show|messages" });
  assert.deepEqual(op("hide messages"), { op: "panel", arg: "hide|messages" });
  assert.deepEqual(op("close the camera view panel"), { op: "panel", arg: "hide|camera" });
  assert.deepEqual(op("speed check"), { op: "speed", arg: "" });
  talkLive.argus = false;
  assert.notEqual(matchCommand("show messages")?.args?.op, "panel", "older meanings when Argus isn't out");
});
