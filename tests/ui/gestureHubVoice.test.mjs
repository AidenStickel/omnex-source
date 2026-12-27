// Gestures hub by voice: the phrases reach the camera action with a parsed command, strictly (anything that doesn't
// name a gesture still goes to its old phrase). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { GESTURE_HUB_CATALOG, hubVoice } from "../../src/lib/voice/gestureCommands.ts";
import { actionOf, ctxOf, gestureIds, parseHub } from "../../src/lib/camera/hub/voiceParse.ts";

installCameraVoice();
const hub = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "camera" && st.args.op === "ghub" ? JSON.parse(st.args.arg) : null;
};

test("owner's examples by voice", () => {
  assert.deepEqual(hub("make thumbs up pause the music"), { op: "set", ids: ["thumbsUp"], a: "pauseMedia" });
  assert.deepEqual(hub("turn off swipe for windows"), { op: "drop", ids: ["swipeLeft", "swipeRight"], group: "pc" });
  assert.deepEqual(hub("switch gestures to gaming"), { op: "profile", name: "gaming" });
  assert.deepEqual(hub("Argus, make thumbs up pause the music"), { op: "set", ids: ["thumbsUp"], a: "pauseMedia" });
});

test("more phrasings: add, contexts, on/off, profiles, save, menu, practice, what", () => {
  const cases = {
    "also make thumbs up confirm": { op: "add", ids: ["thumbsUp"], a: "yes" },
    "make thumbs up also go to the next lesson step": { op: "add", ids: ["thumbsUp"], a: "lessonNext" },
    "add next song to the peace sign": { op: "add", ids: ["sign:peace"], a: "nextSong" },
    "make swipe right go to the next slide when presenting": { op: "set", ids: ["swipeRight"], a: "slideNext", when: "present" },
    "make the open palm pause the music while music is playing": { op: "set", ids: ["stop"], a: "pauseMedia", when: "music" },
    "set wave to mouse mode": { op: "set", ids: ["wave"], a: "mouseMode" },
    "change three fingers to volume up": { op: "set", ids: ["count:3"], a: "volumeUp" },
    "make the check press control s": { op: "set", ids: ["draw:check"], a: "key:ctrl+s" },
    "make wave say open music": { op: "set", ids: ["wave"], a: "say:open music" },
    "make nod do nothing": { op: "set", ids: ["expr:nod"], a: "none" },
    "make thumbs up do its default": { op: "set", ids: ["thumbsUp"], a: "" },
    "thumbs down should skip the song": { op: "set", ids: ["thumbsDown"], a: "nextSong" },
    "turn off the peace sign": { op: "off", ids: ["sign:peace"] },
    "disable clap": { op: "off", ids: ["pose:clap"] },
    "turn on wave": { op: "on", ids: ["wave"] },
    "turn thumbs up off": { op: "off", ids: ["thumbsUp"] },
    "turn off swipe during music": { op: "drop", ids: ["swipeLeft", "swipeRight"], when: "music" },
    "turn off thumbs up for next song": { op: "drop", ids: ["thumbsUp"], a: "nextSong" },
    "stop thumbs up from liking songs": { op: "drop", ids: ["thumbsUp"], a: "like" },
    "use the presenting gestures": { op: "profile", name: "presenting" },
    "gesture profile music": { op: "profile", name: "music" },
    "change my gestures to lessons": { op: "profile", name: "lessons" },
    "save my gestures as movie night": { op: "save", name: "movie night" },
    "open the gesture menu": { op: "menu" },
    "quick gestures": { op: "menu" },
    "show my gesture menu": { op: "menu" },
    "practice thumbs up": { op: "practice", ids: ["thumbsUp"] },
    "lets practice my gestures": { op: "practice", ids: [] },
    "what does wave do": { op: "what", ids: ["wave"] },
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(hub(said), want, said);
});

test("strict: other commands still reach their own phrases", () => {
  for (const said of ["turn off the camera", "make it shorter", "set a timer for 5 minutes", "mouse mode on", "what do my gestures do", "turn on guest mode", "change the volume to 50", "practice piano", "pause the music", "make a circle"]) {
    assert.equal(hub(said), null, said);
  }
  const m = matchCommand("turn off the camera");
  assert.deepEqual([m?.action, m?.args?.op], ["camera", "power"]);
  assert.equal((matchCommand("what do my gestures do")?.args ?? {}).op, "gestures");
});

test("taught gestures by name, and each entry's example matches it", () => {
  hubVoice.customs = [{ id: "spk", name: "Spock" }];
  assert.deepEqual(hub("make spock open music"), null, "open music isn't an action phrase");
  assert.deepEqual(hub("make spock say open music"), { op: "set", ids: ["sign:custom:spk"], a: "say:open music" });
  hubVoice.customs = [];
  for (const e of GESTURE_HUB_CATALOG) assert.ok(hub(e.example), e.example);
});

test("the parser's pieces", () => {
  assert.deepEqual(gestureIds("the thumbs up gesture"), ["thumbsUp"]);
  assert.deepEqual(gestureIds("points"), ["pointLeft", "pointRight"]);
  assert.equal(gestureIds("banana"), null);
  assert.equal(actionOf("pause the music"), "pauseMedia");
  assert.equal(actionOf("go to the next slide"), "slideNext");
  assert.equal(actionOf("press alt tab"), "key:alt+tab");
  assert.equal(actionOf("press win r"), null, "the Run box stays out");
  assert.equal(actionOf("fly"), null);
  assert.equal(ctxOf("music is playing"), "music");
  assert.equal(ctxOf("presenting"), "present");
  assert.equal(ctxOf("gaming"), "game");
  assert.equal(parseHub(""), null);
});
