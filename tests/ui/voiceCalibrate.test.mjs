// Voice & command calibration (src/lib/voice/calib): the steps per length, the mic boost pick, the wake
// threshold chosen from samples (keep-only-if-better), learned wake sound-alikes, the hearing words and
// pronunciation merges from read sentences, phrase learning for commands in your own words, the 1-minute
// scorecard, and the spoken "calibrate my voice" / "it's Sam" commands. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { planFor } from "../../src/lib/calibrate/progress.ts";
import { VOICE_SECTIONS, voiceSteps } from "../../src/lib/voice/calib/voiceSteps.ts";
import {
  alignWords, chooseSensitivity, learnCommands, learnWakeAlikes, mergePromptWords, mergePronunciations, micAdvice, nameMisses, pronunciationsFrom, testRunFrom, wakeHits,
} from "../../src/lib/voice/calib/voiceApply.ts";
import { setLearnedAlikes, strictWake } from "../../src/lib/voice/v3/wake.ts";
import { emptyBrain, phrasingFor, correctionFor } from "../../src/lib/voice/v3/learning.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";
import { expected } from "../../src/lib/voice/v3/voiceTest.ts";
import { calibrateStep, setProfileNames } from "../../src/lib/voice/v3/calibrateActions.ts";
import { addProfile, parseProfiles } from "../../src/lib/calibrate/profiles.ts";

const ctx = { wakePhrase: "Hey Omnex", companionNames: ["CRT Bot", "Pip"], names: ["RovePlay", "Godot", "Spotify", "Obsidian", "Blender", "Krita"] };

test("seven sections; steps per length; companion names get wake steps; names get reading steps", () => {
  assert.deepEqual(VOICE_SECTIONS.map((s) => s.id), ["mic", "wake", "speech", "commands", "companion", "reply", "test"]);
  const steps = voiceSteps(ctx);
  const tool = { id: "voice", title: "", sections: VOICE_SECTIONS, steps };
  assert.equal(new Set(steps.map((s) => s.id)).size, steps.length, "ids are unique");
  const quick = planFor(tool, "quick");
  const normal = planFor(tool, "normal");
  const thorough = planFor(tool, "thorough");
  assert.ok(quick.length < normal.length && normal.length < thorough.length);
  assert.ok(quick.length >= 20 && quick.length <= 34, `quick has ${quick.length} steps (about 5 minutes)`);
  for (const s of VOICE_SECTIONS) assert.ok(quick.some((id) => id.startsWith(`${s.id}.`)), `quick covers ${s.id}`);
  assert.ok(steps.some((s) => s.kind === "wake" && s.data.phrase === "Hey CRT Bot"));
  assert.ok(steps.some((s) => s.kind === "wake" && s.data.phrase === "Hey Pip"));
  assert.ok(steps.some((s) => s.kind === "wake" && s.data.wanted === false), "some wake steps must not wake it");
  assert.ok(steps.some((s) => s.kind === "read" && s.data.words.includes("RovePlay")));
  assert.ok(steps.every((s) => s.title && s.section), "every step has an instruction");
  for (const s of steps.filter((x) => x.kind === "command" && x.section === "commands")) assert.ok(expected(s.data.goal).length, `"${s.data.goal}" is a real command`);
});

test("mic: the room and your voice pick the boost", () => {
  const quiet = [0.004, 0.005, 0.006, 0.005];
  assert.equal(micAdvice(quiet, [0.02, 0.03, 0.025, 0.03], 1).gain, 3, "quiet voice: boost up");
  assert.equal(micAdvice(quiet, [0.2, 0.25, 0.3], 2).gain, 2, "fine: unchanged");
  assert.equal(micAdvice(quiet, [0.8, 0.9, 0.85], 2).gain, 1, "too loud: boost down");
  const a = micAdvice(quiet, [0.2, 0.25, 0.3], 1);
  assert.equal(Math.round(a.ratio), 60);
  assert.equal(micAdvice([], [], 1.5).gain, 1.5, "nothing measured: unchanged");
});

const w = (text, wanted = true, phrase = "Hey Omnex") => ({ text, alt: null, phrase, wanted });

test("wake: the threshold that catches the owner's tries without waking on other talk", () => {
  const samples = [w("Hey Omnex"), w("Hey Omnex."), w("Hey, omnix"), w("Hey Omnec"), w("hey on mix"), w("Hey, how are you?", false), w("Okay, next one.", false)];
  const at4 = wakeHits(samples, 4);
  assert.equal(at4.falses, 0);
  const r = chooseSensitivity(samples, 4);
  assert.ok(r.after >= r.before, "never worse than before");
  assert.equal(wakeHits(samples, r.value).falses, 0, "no false wakes at the pick");
  assert.equal(r.kept, r.value !== 4);
  const few = chooseSensitivity([w("Hey Omnex"), w("nothing")], 4);
  assert.equal(few.value, 4, "too few tries: unchanged");
  assert.equal(few.kept, false);
});

test("wake: a pick that would wake on ordinary talk is refused", () => {
  const samples = [w("Hey Omnex"), w("Hey Omnex"), w("Hey Omnex"), w("hey omni"), w("hey on necks"), w("Hey on next door", false), w("hey omni bus", false)];
  const r = chooseSensitivity(samples, 4);
  assert.equal(wakeHits(samples, r.value).falses <= wakeHits(samples, 4).falses, true);
});

test("wake: a misheard form heard twice becomes a sound-alike that wakes it", () => {
  const samples = [w("Hey on necks"), w("hey on necks."), w("Hey Omnex"), w("Hello there", false), w("hey hello", true)];
  const alikes = learnWakeAlikes(samples, "Hey Omnex", []);
  assert.deepEqual(alikes, ["hey on necks"]);
  assert.deepEqual(learnWakeAlikes(samples, "Hey Omnex", ["hey on necks"]), ["hey on necks"], "no duplicates");
  assert.equal(strictWake("Hey on necks, open notes", "Hey Omnex", 4).matched, false);
  setLearnedAlikes({ "hey omnex": alikes });
  const m = strictWake("Hey on necks, open notes", "Hey Omnex", 4);
  assert.equal(m.matched, true);
  assert.equal(m.rest, "open notes");
  assert.equal(strictWake("so hey on necks", "Hey Omnex", 4).matched, false, "only at the start");
  setLearnedAlikes({});
});

test("reading: names heard wrong become hearing words; respellings become pronunciations", () => {
  assert.deepEqual(alignWords("open roveplay please", "open rove play please").map((o) => [o.said, o.heard]), [["open", "open"], ["roveplay", "rove"], [null, "play"], ["please", "please"]]);
  const misses = nameMisses("Open RovePlay and Godot please", "open rove play and go dot please", ["RovePlay", "Godot"]);
  assert.deepEqual(misses, [{ word: "RovePlay", heardAs: "rove play" }, { word: "Godot", heardAs: "go dot" }]);
  assert.deepEqual(nameMisses("Open Spotify", "open spotify", ["Spotify"]), [], "heard right");
  assert.deepEqual(nameMisses("Open Krita", "open the window", ["Krita"]), [{ word: "Krita", heardAs: "the window" }]);
  assert.deepEqual(pronunciationsFrom(misses.concat([{ word: "Krita", heardAs: "the window" }])), { RovePlay: "rove play", Godot: "go dot" }, "only close respellings");
  assert.deepEqual(mergePromptWords(["Godot", "Blender"], ["godot", "RovePlay"]), ["RovePlay", "Godot", "Blender"], "new first, no duplicates");
  assert.equal(mergePromptWords([], Array.from({ length: 80 }, (_, i) => `Word${i}`)).length, 60, "capped");
  const merged = mergePronunciations({ Godot: "GO-doh" }, { godot: "go dot", RovePlay: "rove play" });
  assert.deepEqual(merged.words, { Godot: "GO-doh", RovePlay: "rove play" }, "the owner's own entries win");
  assert.deepEqual(merged.added, ["RovePlay"]);
});

const decideWith = (brain, text) => {
  const d = resolve(text, { brain, memory: {}, macros: [], learned: emptyStore() });
  return d.kind === "run" ? d.steps : null;
};

test("commands in your own words: learned at once, mishearings become corrections, accuracy before → after", () => {
  const items = [
    { goal: "open settings", heard: "open settings", learn: true },
    { goal: "take a screenshot", heard: "grab my screen", learn: true },
    { goal: "what time is it", heard: "watt time is it", learn: true },
    { goal: "show desktop", heard: "get me to the desktop now", learn: false },
  ];
  const r = learnCommands(emptyBrain(), items, { targetOf: expected, decideWith, now: 5 });
  assert.equal(r.before, 25);
  assert.equal(r.after, 75, "the one marked don't-learn stays a miss");
  assert.deepEqual(phrasingFor(r.brain, "grab my screen"), expected("take a screenshot"), "ready now, no second use needed");
  assert.equal(correctionFor(r.brain, "watt time is it"), "what time is it");
  assert.deepEqual(r.learned, ["“grab my screen” → take a screenshot", "“watt time is it” → what time is it"]);
});

test("commands: never learns over a past command that meant something else, or a goal it can't check", () => {
  const items = [{ goal: "take a screenshot", heard: "do the thing", learn: true }, { goal: "come here", heard: "come over", learn: true }];
  const r = learnCommands(emptyBrain(), items, { targetOf: expected, decideWith, now: 5, testSet: [{ said: "do the thing", meant: "Mute" }] });
  assert.deepEqual(r.learned, []);
  assert.equal(phrasingFor(r.brain, "do the thing"), null);
  assert.equal(r.skipped, 2);
});

test("the 1-minute scorecard: right answers and speed, compared with the last test", () => {
  const samples = [
    { said: "open settings", heard: "open settings", ms: 300 },
    { said: "volume up", heard: "volume up", ms: 500 },
    { said: "mute", heard: "mute it", ms: 400 },
    { said: "take a screenshot", heard: "take a scream shot", ms: 700 },
  ];
  const r = testRunFrom(samples, (t) => {
    const d = resolve(t, { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() });
    return d;
  }, 9);
  assert.equal(r.run.total, 4);
  assert.equal(r.run.right >= 2, true);
  assert.equal(r.run.medianMs, 500);
  assert.equal(r.percent, Math.round((r.run.right / 4) * 100));
});

test("spoken: “calibrate my voice” opens the voice tool; “it's Sam” switches only to a known profile", () => {
  assert.deepEqual(calibrateStep("calibrate my voice"), { action: "calibrate", args: { tool: "voice" } });
  assert.deepEqual(calibrateStep("calibrate my voice and commands"), { action: "calibrate", args: { tool: "voice" } });
  assert.deepEqual(calibrateStep("calibrate my camera"), { action: "calibrate", args: { tool: "camera" } });
  // Guide writer, 2026-12-26: "teach a new gesture" matched nothing.
  assert.deepEqual(calibrateStep("teach a new gesture"), { action: "calibrate", args: { tool: "gesture" } });
  assert.deepEqual(calibrateStep("teach you a new gesture"), { action: "calibrate", args: { tool: "gesture" } });
  assert.deepEqual(calibrateStep("new gesture"), { action: "calibrate", args: { tool: "gesture" } });
  assert.equal(calibrateStep("it's sam"), null, "nobody called Sam yet");
  setProfileNames(addProfile(parseProfiles(""), "Sam", 1).list);
  assert.deepEqual(calibrateStep("it's sam"), { action: "profile_switch", args: { id: "sam", name: "Sam", create: "0" } });
  assert.deepEqual(calibrateStep("new profile for Alex"), { action: "profile_switch", args: { id: "alex", name: "Alex", create: "1" } });
  assert.deepEqual(expected("calibrate my voice"), [{ action: "calibrate", args: { tool: "voice" } }], "the command list knows it");
  setProfileNames(parseProfiles(""));
});
