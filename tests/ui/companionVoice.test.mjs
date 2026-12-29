// Companion voice commands: "Bot, come here", corners, "sit on this window", follow/stay/wander, hide/show,
// nap/wake, bigger/smaller, switch character, dance/wave/spin — matched by the built-in phrasings (zero tokens),
// and each command's spoken reply and setting change (so the Companion page stays in step).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";

// The companion's phrases load right after start-up in the app (VoiceControl.tsx); here, at once.
installCompanion();
import { COMPANION_DEFAULTS } from "../../src/lib/companion/settings.ts";
import { planVoiceOp, whoFrom, SIZE_STEPS, heardOp } from "../../src/lib/companion/voicePlan.ts";

const op = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "companion" ? [st.args.op, st.args.arg ?? ""] : null;
};

test("phrasings, with or without the character's name", () => {
  const cases = {
    "come here": ["come", ""], "bot come here": ["come", ""], "companion come over here": ["come", ""],
    "go to the top left corner": ["corner", "top left"], "bot go to the bottom right corner": ["corner", "bottom right"],
    "sit on this window": ["perch", ""], "crt perch on the window": ["perch", ""],
    "follow me": ["follow", ""], "stay there": ["stay", ""], "robot stay put": ["stay", ""], "wander around": ["wander", ""],
    "go away": ["hide", ""], "come back": ["show", ""], "show yourself": ["show", ""],
    "take a nap": ["sleep", ""], "wake up": ["wake", ""], "get bigger": ["bigger", ""], "make yourself smaller": ["smaller", ""],
    "switch the companion to axolotl": ["switch", "axolotl"], "turn into a cat": ["switch", "a cat"],
    "do a dance": ["dance", ""], "crt bot wave at me": ["wave", ""], "do a spin": ["spin", ""], "cut it out": ["stop", ""],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
});

test("existing commands keep their meaning", () => {
  assert.equal(op("go to sleep"), null, "still stops listening (the companion naps too, see heardOp)");
  assert.equal(op("switch to claude"), null);
  assert.equal(heardOp("Go to sleep."), "sleep");
  assert.equal(heardOp("stop that"), "stop");
});

const S = { ...COMPANION_DEFAULTS, on: true };

test("modes change the setting and say a short line", () => {
  assert.deepEqual(planVoiceOp("follow", "", S).set, { roam: "follow" });
  assert.deepEqual(planVoiceOp("stay", "", S).set, { roam: "stay" });
  assert.deepEqual(planVoiceOp("wander", "", S).set, { roam: "wander" });
  assert.deepEqual(planVoiceOp("perch", "", S).set, { roam: "edges" });
  assert.equal(planVoiceOp("come", "", S).say, "On my way!");
  assert.deepEqual(planVoiceOp("corner", "top left", S).tell, { op: "corner", arg: "tl" });
  assert.deepEqual(planVoiceOp("corner", "", S).tell, { op: "corner", arg: "br" });
});

test("bigger / smaller step through the size slider and stop at the ends", () => {
  assert.equal(planVoiceOp("bigger", "", S).set.size, 128);
  assert.equal(planVoiceOp("smaller", "", S).set.size, 72);
  assert.deepEqual(planVoiceOp("bigger", "", { ...S, size: 256 }).set, {});
  assert.deepEqual(planVoiceOp("smaller", "", { ...S, size: 48 }).set, {});
  assert.equal(planVoiceOp("bigger", "", { ...S, size: 100 }).set.size, 128, "in-between sizes go to the next step");
  assert.ok(SIZE_STEPS.includes(96));
});

test("switching character, showing and hiding", () => {
  assert.equal(whoFrom("the crt bot"), "crt");
  assert.equal(whoFrom("holo"), null, "old names are nobody (Argus is \"argus\" or \"the hologram\")");
  const sw = planVoiceOp("switch", "axolotl", S);
  assert.deepEqual(sw.set, {}, "nothing to switch to");
  assert.match(sw.say, /CRT Bot or Argus/);
  assert.deepEqual(sw.tell, { op: "wave" });
  assert.match(planVoiceOp("switch", "crt bot", S).say, /already CRT Bot/);
  assert.deepEqual(planVoiceOp("switch", "nobody", S).set, {});
  const show = planVoiceOp("show", "", { ...S, on: false });
  assert.equal(show.open, true);
  assert.deepEqual(show.set, { on: true });
  assert.equal(planVoiceOp("hide", "", S).open, false);
});

test("always listen: undoes a pause that wasn't the owner's own Mic off, only while the setting is on", async () => {
  const { shouldResume } = await import("../../src/lib/companion/listen.ts");
  assert.equal(shouldResume({ wakePaused: true }, false, true), true, "a mic error or 'I'm leaving' pause is undone");
  assert.equal(shouldResume({ wakePaused: true }, true, true), false, "Mic off / stop listening is respected");
  assert.equal(shouldResume({ wakePaused: true }, false, false), false, "setting off");
  assert.equal(shouldResume({ wakePaused: false }, false, true), false, "already listening");
});
