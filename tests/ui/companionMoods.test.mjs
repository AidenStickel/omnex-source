// CRT Bot's mood system (spec "Emotions and more animations"): moods build and fade (default) or reactions only,
// tunable strength and fades, per-emotion switches, asked-for moods that hold, the triggers (how you treat him,
// what's happening, your face, commands) and the voice phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { MoodCore } from "../../src/lib/companion/mood.ts";
import { setTuneValues, tune } from "../../src/lib/companion/tune.ts";
import { EMOTIONS, EMO_GROUPS, emotionFrom, emotionWord } from "../../src/lib/companion/emotions.ts";
import { around, camMood, CAM_MOOD, EVENT_MOOD, tellMood } from "../../src/lib/companion/moodTriggers.ts";
import { EXPRS } from "../../src/lib/camera/face.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { TUNABLES } from "../../src/lib/companion/tune.ts";

installCompanion();
const MIN = 60000;

test("29 emotions in the owner's four groups", () => {
  assert.equal(EMOTIONS.length, 29);
  assert.deepEqual(EMO_GROUPS.negative, ["sad", "angry", "annoyed", "bored", "tired", "scared", "embarrassed", "jealous", "lonely"]);
  assert.deepEqual(EMO_GROUPS.positive, ["joyful", "proud", "excited", "loving", "relieved", "silly", "confident", "grateful"]);
  assert.deepEqual(EMO_GROUPS.thinking, ["curious", "confused", "focused", "suspicious", "determined", "nervous"]);
  assert.deepEqual(EMO_GROUPS.mixed, ["sarcastic", "smug", "shy", "nostalgic", "sleepygrumpy", "hyper"]);
});

test("Tune everything has a Moods group: the setting, strengths, fades, trigger weights and every emotion on or off", () => {
  const moods = TUNABLES.filter((d) => d.group === "Moods");
  const keys = new Set(moods.map((d) => d.key));
  for (const k of ["mood.mode", "mood.strength", "mood.fadeSecs", "mood.showAt", "mood.cmdSecs", "mood.w.pet", "mood.w.fail", "mood.w.cam", "mood.cam.style"]) assert.ok(keys.has(k), k);
  for (const e of EMOTIONS) assert.ok(keys.has(`mood.on.${e}`) && keys.has(`mood.say.${e}`), e);
  assert.equal(tune("mood.mode"), "fade", "moods build and fade by default");
});

test("a mood builds, shows once strong enough, then fades by half every fade time", () => {
  setTuneValues({});
  const m = new MoodCore();
  m.tick(0);
  assert.equal(m.feel("sad", 0.15, 0).took, false, "too weak to show");
  assert.equal(m.now().emo, null);
  assert.equal(m.feel("sad", 0.2, 1000).took, true, "now it shows: the moment for its reaction");
  assert.equal(m.now().emo, "sad");
  const k = m.now().k;
  m.tick(1000 + tune("mood.fadeSecs") * 1000 * tune("mood.fade.negative"));
  assert.ok(Math.abs(m.scores.sad - k / 2) < 0.02, `half after one fade time (${m.scores.sad} vs ${k / 2})`);
  assert.equal(m.now().emo, null, "below \"shows from\" it no longer shows");
  m.tick(1000 + 20 * MIN);
  assert.equal(m.now().emo, null, "faded away");
});

test("the strongest feeling wins; nice moments soften sad ones; strength scales everything", () => {
  setTuneValues({});
  const m = new MoodCore();
  m.feel("sad", 0.5, 0);
  assert.equal(m.now().emo, "sad");
  m.feel("joyful", 0.6, 0);
  assert.equal(m.now().emo, "joyful");
  assert.ok((m.scores.sad ?? 0) < 0.5, "joy took some of the sadness away");
  setTuneValues({ "mood.strength": 0 });
  const z = new MoodCore();
  z.feel("angry", 1, 0);
  assert.equal(z.now().emo, null, "strength 0: nothing moves him");
  setTuneValues({});
});

test("\"be sad\" holds at full strength for the asked-for time, then fades; snap out of it clears", () => {
  setTuneValues({});
  const m = new MoodCore();
  m.set("sad", 0);
  m.tick(tune("mood.cmdSecs") * 1000 - 10);
  assert.equal(m.now().k, 1);
  m.tick(tune("mood.cmdSecs") * 1000 + 5 * MIN);
  assert.ok(m.now().k < 1);
  m.clear();
  assert.equal(m.now().emo, null);
});

test("reactions only: the moments still come, the look never changes", () => {
  setTuneValues({ "mood.mode": "react" });
  const m = new MoodCore();
  assert.equal(m.feel("angry", 0.6, 0).took, true);
  assert.equal(m.now().emo, null);
  assert.equal(m.speed(), 1);
  setTuneValues({});
});

test("an emotion switched off never builds by itself, but asking for it still works", () => {
  setTuneValues({ "mood.on.bored": false });
  const m = new MoodCore();
  assert.equal(m.feel("bored", 1, 0).took, false);
  assert.equal(m.now().emo, null);
  m.set("bored", 0);
  assert.equal(m.now().emo, "bored");
  setTuneValues({});
});

test("walk speed follows the mood (shuffling when sad, zooming when hyper), switchable", () => {
  setTuneValues({});
  const m = new MoodCore();
  m.set("sad", 0);
  assert.ok(m.speed() < 1);
  m.set("hyper", 0);
  assert.ok(m.speed() > 1);
  setTuneValues({ "mood.walkSpeed": false });
  assert.equal(m.speed(), 1);
  setTuneValues({});
});

test("triggers: how you treat him and what happens in Omnex", () => {
  assert.equal(EVENT_MOOD.pet[0], "loving");
  assert.equal(EVENT_MOOD.thrown[0], "scared");
  assert.equal(EVENT_MOOD.jobFailed[0], "annoyed");
  assert.equal(EVENT_MOOD.downloadDone[0], "joyful");
  assert.equal(EVENT_MOOD.limitReset[0], "relieved");
  assert.equal(tellMood("goodjob", "")[0], "proud");
  assert.equal(tellMood("bad", "")[0], "sad");
  assert.equal(tellMood("makeup", "treat")[0], "grateful");
  assert.equal(tellMood("anim", "windance|excited")[0], "proud");
  assert.equal(tellMood("anim", "soreloser|sorry")[0], "annoyed");
  assert.equal(tellMood("anim", "smileback|happy"), null, "expressions come through the camera trigger");
  for (const t of Object.values(EVENT_MOOD)) assert.ok(EMOTIONS.includes(t[0]) && TUNABLES.some((d) => d.key === t[1]), t.join());
});

test("your face on the camera: every expression maps (mirror or respond)", () => {
  for (const e of EXPRS) assert.ok(e in CAM_MOOD, e);
  assert.equal(camMood("sad", "mirror"), "sad");
  assert.equal(camMood("sad", "respond"), "loving");
  assert.equal(camMood("angry", "respond"), "nervous");
  assert.equal(camMood("talking", "respond"), null);
});

test("what's going on: late nights, nothing to do, being ignored, music, working", () => {
  const l = { lateHour: 23, grumpyHour: 4, boredMins: 4, lonelyMins: 20, workMins: 10 };
  const base = { hour: 14, idleSecs: 0, music: false, working: false, workMins: 0, sinceTouchMins: 0 };
  const emos = (a) => around({ ...base, ...a }, l).map((t) => t[0]);
  assert.deepEqual(emos({}), []);
  assert.deepEqual(emos({ hour: 23 }), ["tired"]);
  assert.deepEqual(emos({ hour: 1 }), ["sleepygrumpy"]);
  assert.deepEqual(emos({ idleSecs: 300 }), ["bored"]);
  assert.deepEqual(emos({ idleSecs: 1500 }), ["lonely"]);
  assert.deepEqual(emos({ sinceTouchMins: 30 }), ["lonely"]);
  assert.deepEqual(emos({ music: true }), ["joyful"]);
  assert.deepEqual(emos({ working: true, workMins: 15 }), ["focused"]);
});

test("feeling words: synonyms, and commands only take an exact feeling", () => {
  assert.equal(emotionFrom("really grumpy"), "sleepygrumpy");
  assert.equal(emotionFrom("mad"), "angry");
  assert.equal(emotionWord("in love"), "loving");
  assert.equal(emotionWord("something cool"), null);
});

const said = (t) => {
  const m = matchCommand(t);
  return m && m.action === "companion" ? m.args : m;
};

test("voice: be sad, act angry, show me bored, cheer up, snap out of it; other commands still win", () => {
  assert.deepEqual(said("be sad"), { op: "mood", arg: "sad" });
  assert.deepEqual(said("bot act angry"), { op: "mood", arg: "angry" });
  assert.deepEqual(said("show me bored"), { op: "mood", arg: "bored" });
  assert.deepEqual(said("look grumpy"), { op: "mood", arg: "sleepygrumpy" });
  assert.deepEqual(said("pretend to be scared"), { op: "mood", arg: "scared" });
  assert.deepEqual(said("make a silly face"), { op: "mood", arg: "silly" });
  assert.deepEqual(said("cheer up"), { op: "mood", arg: "joyful" });
  assert.deepEqual(said("snap out of it"), { op: "moodoff" });
  assert.deepEqual(said("how are you feeling"), { op: "feel" });
  assert.deepEqual(said("show me your menu"), { op: "radial" });
  assert.deepEqual(said("get bigger"), { op: "bigger" });
});
