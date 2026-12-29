// Camera Part 2 reactions: settings and defaults, how often he reacts, speaking, long moods, the mood log, face
// shortcuts, thumbs targets, sign and move commands, and the cloud double-check rules. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePlus, DEFAULT_PLUS, gameRate, mapOf } from "../../src/lib/camera/plus.ts";
import { Cooldown, dayOf, faceShortcut, lineMode, logMood, LongMoodTracker, longMoodPlan, pickLine, REACTIONS, thumbTarget } from "../../src/lib/camera/reactPlan.ts";
import { moveCommand } from "../../src/lib/camera/moveCmds.ts";
import { checkQuestion, CloudGate, doubleCheckOk, lookRoute, yesNo } from "../../src/lib/camera/cloudGate.ts";
import { decodeCamera, WHEN_CHOICES, WHERE_FEATURES } from "../../src/lib/camera/settings.ts";

test("defaults: the owner's answers and my calls", () => {
  const p = decodePlus({});
  assert.deepEqual(p, DEFAULT_PLUS);
  assert.equal(p.speak, "sometimes");
  assert.equal(p.often, "smart");
  assert.ok(p.faceSens < 0.4, "careful by default");
  assert.equal(p.longMood, "checkin");
  assert.equal(p.moodLog, false, "the mood log is off by default");
  assert.equal(p.thumbs, "context");
  assert.equal(p.faceShortcuts, "few");
  assert.equal(p.signCmds, "few");
  assert.equal(p.posture || p.stretch || p.awayBack || p.danceAlong, false, "pose uses are off until turned on");
  assert.equal(p.poseRun, "needed");
  assert.equal(p.gameSpeed, "full");
  assert.equal(p.rpsBrain, "fair");
  assert.equal(p.simon, "normal");
  assert.equal(p.gameView, "card");
  assert.equal(p.gameTalk, "hype");
  assert.equal(gameRate(p), 15);
  const bad = decodePlus({ "camera.speak": "loud", "camera.faceSens": "7", "camera.faceMap": "[1]", "camera.players": "2" });
  assert.equal(bad.speak, "sometimes");
  assert.equal(bad.faceSens, 1);
  assert.equal(bad.faceMap, "{}");
  assert.equal(bad.players, 2);
  assert.deepEqual(mapOf('{"smile":"open music","x":3}'), { smile: "open music" });
});

test("gap 4 and gap 1: every feature's choices; expressions migrate from the old switch", () => {
  assert.deepEqual(WHEN_CHOICES.showAsk, ["off", "use", "always"]);
  assert.deepEqual(WHEN_CHOICES.expressions, ["off", "use", "always"]);
  assert.deepEqual(WHEN_CHOICES.scan, ["off", "use"]);
  assert.deepEqual(WHEN_CHOICES.calls, ["off", "use"]);
  assert.equal(WHERE_FEATURES.length, 7, "the six features plus expressions");
  const s = decodeCamera({});
  assert.equal(s.when.expressions, "off", "reading expressions is off by default");
  assert.equal(s.when.games, "use");
  assert.equal(decodeCamera({ "camera.expressions": "1" }).when.expressions, "use");
  assert.equal(decodeCamera({ "camera.expressions": "1", "camera.when.presence": "always" }).when.expressions, "always");
  assert.equal(decodeCamera({ "camera.when.scan": "always" }).when.scan, "use", "scan never watches in the background");
  assert.equal(decodeCamera({ "camera.where.games": "cloud" }).where.games, "local", "games always run on this PC");
});

test("every expression has a reaction with a new animation and a fallback", () => {
  const want = { smile: "smileback", laugh: "laughback", surprise: "gasp", sad: "comfort", angry: "calmdown", yawn: "yawnback", lookAway: "peekaround", wink: "winkback", kiss: "kissback", tongue: "tongueback", nod: "nodyes", shake: "shakeno", browRaise: "browraise" };
  for (const [e, anim] of Object.entries(want)) {
    assert.equal(REACTIONS[e].anim, anim, e);
    assert.ok(REACTIONS[e].fallback && REACTIONS[e].lines.length >= 2, e);
  }
  assert.equal(REACTIONS.smile.kind, "mirror");
  assert.equal(REACTIONS.sad.kind, "friend");
});

test("how often: smart cooldown grows on repeats, every time, rarely", () => {
  const c = new Cooldown("smart");
  assert.equal(c.ok("smile", 0), true);
  assert.equal(c.ok("smile", 10000), false, "the same face waits 20 s");
  assert.equal(c.ok("wink", 3000), false, "any two reactions are 6 s apart");
  assert.equal(c.ok("wink", 7000), true);
  assert.equal(c.ok("smile", 21000), true);
  assert.equal(c.ok("smile", 45000), false, "a quick repeat doubles the wait to 40 s");
  assert.equal(c.ok("smile", 62000), true);
  const e = new Cooldown("every");
  assert.equal(e.ok("smile", 0) && e.ok("smile", 1600), true);
  const r = new Cooldown("rarely");
  assert.equal(r.ok("smile", 0), true);
  assert.equal(r.ok("laugh", 30000), false);
});

test("speaking: sometimes, always a line, bubble only, never", () => {
  assert.equal(lineMode("always", 0.9, 0), "voice");
  assert.equal(lineMode("bubble", 0.1, 99999), "bubble");
  assert.equal(lineMode("never", 0.1, 99999), "none");
  assert.equal(lineMode("sometimes", 0.1, 99999), "voice");
  assert.equal(lineMode("sometimes", 0.1, 5000), "none", "never twice within 30 s");
  assert.equal(lineMode("sometimes", 0.9, 99999), "none");
  assert.notEqual(pickLine(["a", "b"], "a", 0), "a");
});

test("long moods: minutes of the same mood, then a check-in, a suggestion or a calmer companion", () => {
  const t = new LongMoodTracker();
  let got = null;
  for (let at = 0; at <= 150000; at += 30000) got = t.update("sad", at) ?? got;
  assert.equal(got, "sad");
  assert.equal(t.update("sad", 160000), null, "it waits after answering");
  const quick = new LongMoodTracker();
  for (let at = 0; at < 5000; at += 1000) assert.equal(quick.update("angry", at), null, "a moment isn't a mood");
  assert.equal(new LongMoodTracker().update("smile", 0), null);
  assert.ok(longMoodPlan("checkin", "tired").line.length > 10);
  assert.ok(longMoodPlan("suggest", "annoyed").line.includes("timer"));
  assert.deepEqual(longMoodPlan("adapt", "sad"), { line: "", calm: true });
  assert.equal(longMoodPlan("off", "sad"), null);
});

test("mood log: daily counts only, 90 days", () => {
  let log = {};
  log = logMood(log, "2026-12-26", "smile");
  log = logMood(log, "2026-12-26", "smile");
  log = logMood(log, "2026-12-26", "sad");
  assert.deepEqual(log, { "2026-12-26": { smile: 2, sad: 1 } });
  for (let i = 0; i < 100; i++) log = logMood(log, `2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, "smile");
  assert.equal(Object.keys(log).length, 90);
  assert.equal(dayOf(new Date(2026, 11, 5)), "2026-12-05");
});

test("face shortcuts: a few while a question waits, many + custom any time", () => {
  const few = { faceShortcuts: "few" };
  assert.equal(faceShortcut(few, {}, "nod", { asking: true, details: false }), "yes");
  assert.equal(faceShortcut(few, {}, "smile", { asking: true, details: false }), "yes");
  assert.equal(faceShortcut(few, {}, "shake", { asking: true, details: false }), "no");
  assert.equal(faceShortcut(few, {}, "sad", { asking: true, details: false }), "no");
  assert.equal(faceShortcut(few, {}, "browRaise", { asking: false, details: true }), "tell me more");
  assert.equal(faceShortcut(few, {}, "smile", { asking: false, details: false }), null, "a smile is just a smile when nothing asks");
  assert.equal(faceShortcut(few, { smile: "play music" }, "smile", { asking: false, details: false }), null, "custom needs 'many'");
  assert.equal(faceShortcut({ faceShortcuts: "many" }, { wink: "take a photo" }, "wink", { asking: false, details: false }), "take a photo");
  assert.equal(faceShortcut({ faceShortcuts: "off" }, {}, "nod", { asking: true, details: false }), null);
});

test("thumbs: a question first, then the setting's target", () => {
  const ctx = { asking: false, details: false, music: false, answerAgoMs: 1e9 };
  assert.equal(thumbTarget("context", { ...ctx, asking: true }), "question");
  assert.equal(thumbTarget("context", { ...ctx, music: true }), "song");
  assert.equal(thumbTarget("context", { ...ctx, answerAgoMs: 5000 }), "answer");
  assert.equal(thumbTarget("context", ctx), "move");
  assert.equal(thumbTarget("answer", ctx), "answer");
  assert.equal(thumbTarget("song", ctx), "song");
  assert.equal(thumbTarget("move", ctx), "move");
});

test("sign and move commands: a few built in, custom with 'many'", () => {
  assert.equal(moveCommand("few", {}, "count", { asking: true, count: 3 }), "3");
  assert.equal(moveCommand("few", {}, "count", { asking: false, count: 3 }), null);
  assert.equal(moveCommand("few", {}, "sign:ok", { asking: true }), "yes");
  // Owner, 2026-12-26: "disable screenshot system for camera" — the peace sign no longer takes screenshots by itself;
  // a custom shortcut ("many") still can if you map it.
  assert.equal(moveCommand("few", {}, "sign:peace", { asking: false }), null);
  assert.equal(moveCommand("many", { "sign:peace": "take a screenshot" }, "sign:peace", { asking: false }), "take a screenshot");
  assert.equal(moveCommand("few", {}, "draw:x", { asking: false }), "cancel");
  assert.equal(moveCommand("few", {}, "draw:circle", { asking: false }), "say that again");
  assert.equal(moveCommand("few", { "pose:clap": "next song" }, "pose:clap", { asking: false }), null);
  assert.equal(moveCommand("many", { "pose:clap": "next song" }, "pose:clap", { asking: false }), "next song");
  assert.equal(moveCommand("off", {}, "sign:peace", { asking: false }), null);
});

test("cloud: double-checks only with 'cloud allowed', at most every 30 s; picture questions follow the setting", () => {
  const g = new CloudGate();
  assert.equal(g.take(0), true);
  assert.equal(g.take(29000), false);
  assert.equal(g.take(30000), true);
  assert.equal(doubleCheckOk("cloud"), true);
  assert.equal(doubleCheckOk("ask"), false);
  assert.equal(doubleCheckOk("local"), false);
  assert.equal(lookRoute("local", true, true), "none");
  assert.equal(lookRoute("local", false, false), "local");
  assert.equal(lookRoute("ask", true, false), "cloud");
  assert.equal(lookRoute("ask", false, true), "none");
  assert.equal(lookRoute("cloud", false, true), "cloud");
  assert.equal(lookRoute("cloud", false, false), "local");
  assert.equal(yesNo("Yes, they are."), true);
  assert.equal(yesNo("no"), false);
  assert.equal(yesNo("Maybe"), null);
  assert.ok(checkQuestion("sign", "Thumbs up").includes("Thumbs up"));
});
