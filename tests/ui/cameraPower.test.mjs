// "Turn on the camera" turns tracking on; "wake up, daddy's home" stays one command (2026-12-27).
import test from "node:test";
import assert from "node:assert/strict";
import { cameraOnWrites, TRACK_ON } from "../../src/lib/camera/powerPlan.ts";
import { splitParts } from "../../src/lib/voice/smart.ts";

test("turning the camera on makes movement, gestures and expressions watch whenever Omnex runs", () => {
  assert.deepEqual([...TRACK_ON], ["presence", "gestures", "expressions"]);
  assert.deepEqual(cameraOnWrites({ when: { presence: "off", gestures: "always", expressions: "use" } }), [["camera.when.presence", "always"], ["camera.when.expressions", "always"]]);
  assert.deepEqual(cameraOnWrites({ when: { presence: "always", gestures: "always", expressions: "always" } }), []);
});

test("several commands still split; a sentence that is one fixed command does not", async () => {
  const { installCompanion } = await import("../../src/lib/voice/companionCommands.ts");
  installCompanion({});
  const { talkLive } = await import("../../src/lib/argus/talk/talkCommands.ts");
  talkLive.argus = true;
  assert.deepEqual(splitParts("wake up, daddy's home"), ["wake up, daddy's home"]);
  assert.ok(splitParts("open notepad, open paint").length === 2, "free-text commands still split");
  talkLive.argus = false;
});
