// Companion behaviour brain: priorities (voice > events > context > idle life), moods, utility choice with
// cooldowns and no repeats, likes/dislikes bounded, gesture cues stripped and acted out, visibility rules.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { Brain, cueAction, likeWeight, pick, scoreCandidates, MIN_HOLD_MS } from "../../src/lib/companion/brain.ts";
import { splitCues, takeCues, onCues } from "../../src/lib/voice/v3/cues.ts";
import { visibleNow, replyMood, tellState } from "../../src/companion/decide.ts";

const groups = { events: true, context: true, time: true, play: true };
const sig = (o = {}) => ({ now: 1_000_000, hour: 14, voice: "idle", idleSecs: 10, typing: false, fullscreen: false, media: "none", app: "other", quietHours: false, roam: "wander", sleepAfter: 10, ...o });
const rngSeq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test("voice beats everything: listening, thinking, talking", () => {
  const b = new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.1 });
  for (const v of ["listening", "thinking", "talking"]) assert.equal(b.tick(sig({ voice: v, typing: true, app: "video" }), 0.25).base, v);
  b.moods.boredom = 1;
  const d = b.tick(sig({ voice: "talking", now: 2_000_000 }), 0.25);
  assert.equal(d.play, null, "never plays around while answering");
});

test("sleep: quiet hours, idle past the setting, or no energy", () => {
  const b = new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.5 });
  assert.equal(b.tick(sig({ quietHours: true }), 0.25).base, "sleeping");
  assert.equal(b.tick(sig({ idleSecs: 11 * 60 }), 0.25).base, "sleeping");
  assert.notEqual(b.tick(sig({ idleSecs: 11 * 60, sleepAfter: 0, now: 1_010_000 }), 0.25).base, "sleeping", "never = never");
});

test("context: typing and coding → watches quietly; video → watches with no sounds; music → bobs", () => {
  const mk = () => new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.99 });
  assert.equal(mk().tick(sig({ typing: true }), 0.25).base, "watch");
  const v = mk().tick(sig({ app: "video" }), 0.25);
  assert.equal(v.base, "watch");
  assert.equal(v.quiet, true);
  assert.equal(mk().tick(sig({ media: "playing" }), 0.25).beat > 0, true);
  const off = new Brain({ liveliness: 0.5, reactions: true, groups: { ...groups, context: false }, rng: () => 0.99 });
  assert.equal(off.tick(sig({ typing: true }), 0.25).base, "idle", "context reactions off");
});

test("a base is held at least the minimum time", () => {
  const b = new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.99 });
  b.tick(sig({ typing: true }), 0.25);
  assert.equal(b.tick(sig({ typing: false, now: 1_000_000 + MIN_HOLD_MS - 100 }), 0.25).base, "watch");
  assert.equal(b.tick(sig({ typing: false, now: 1_000_000 + MIN_HOLD_MS + 100 }), 0.25).base, "idle");
});

test("boredom grows when nothing happens and brings surprise idles; never the same move twice in a row", () => {
  const b = new Brain({ liveliness: 1, reactions: true, groups, rng: rngSeq([0.01, 0.2, 0.6, 0.9]) });
  b.moods.boredom = 0;
  for (let k = 0; k < 200; k++) b.drift(sig(), 1, false);
  assert.ok(b.moods.boredom > 0.7);
  const picks = [];
  for (let k = 0; k < 40; k++) {
    const d = b.tick(sig({ now: 1_000_000 + k * 20000, roam: "stay" }), 0.25);
    if (d.play) picks.push(d.play);
  }
  assert.ok(picks.some((p) => p.startsWith("rare")), `surprise idles: ${picks}`);
  for (let k = 1; k < picks.length; k++) assert.notEqual(picks[k], picks[k - 1]);
});

test("cooldowns keep a move from coming back too soon", () => {
  const cands = scoreCandidates(sig(), { energy: 0.8, boredom: 1, happiness: 0.6 }, { liveliness: 0.5, reactions: true, groups }, {}, { rare1: 2_000_000 }, null);
  assert.ok(!cands.some((c) => c.state === "rare1"));
  assert.equal(pick([{ state: "a", score: 1 }, { state: "b", score: 3 }], () => 0.9).state, "b");
});

test("events: downloads cheer, failures worry, petting likes the last move; reactions off → none", () => {
  const b = new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.5 });
  const h = b.moods.happiness;
  assert.equal(b.event("downloadDone", 0), "happy");
  assert.ok(b.moods.happiness > h);
  assert.equal(b.event("downloadFailed", 0), "worried");
  b.noteShown("rare2", 1000);
  assert.equal(b.event("pet", 2000), "pet");
  assert.equal(b.likes.rare2.l, 1);
  const quiet = new Brain({ liveliness: 0.5, reactions: false, groups, rng: () => 0.5 });
  assert.equal(quiet.event("downloadDone", 0), null);
});

test("dislikes: 'stop that', hiding it soon after, poke spam; weights stay bounded", () => {
  const b = new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.5 });
  b.noteShown("rare1", 0);
  assert.equal(b.event("stopThat", 100), "sorry");
  b.event("hidden", 5000);
  b.pokeSpam(6000);
  assert.equal(b.likes.rare1.d, 3);
  for (let k = 0; k < 100; k++) b.like("rare1", -1);
  assert.ok(likeWeight(b.likes, "rare1") >= 0.5, "nothing disappears entirely");
  for (let k = 0; k < 100; k++) b.like("happy", 1);
  assert.ok(likeWeight(b.likes, "happy") <= 1.6);
});

test("the 'show why' line names the moods and the reason", () => {
  const b = new Brain({ liveliness: 0.5, reactions: true, groups, rng: () => 0.5 });
  b.tick(sig({ typing: true }), 0.25);
  assert.match(b.line(), /energy .* bored .* happy .*typing → watches/);
});

test("gesture cues are taken out of the text and kept with their place", () => {
  const r = splitCues("Sure! [wave] Hello there. [point] Look at this button.");
  assert.equal(r.clean, "Sure! Hello there. Look at this button.");
  assert.deepEqual(r.cues.map((c) => c.cue), ["wave", "point"]);
  assert.ok(r.cues[1].at > r.cues[0].at);
  assert.equal(splitCues("No cues [here].").clean, "No cues [here].", "unknown brackets stay");
  const got = [];
  const off = onCues((c) => got.push(c));
  assert.equal(takeCues("Done [happy]"), "Done");
  assert.equal(takeCues("Done [happy]"), "Done");
  off();
  assert.equal(got.length, 1, "the same reply is announced once");
  assert.equal(cueAction("point").gesture, "point");
  assert.equal(cueAction("sorry").mood, "sorry");
});

test("visibility: hide in full screen by default, only while voice on, only after the wake word, always", () => {
  const base = { fullscreen: false, voiceOn: true, active: false, manualHidden: false };
  assert.equal(visibleNow("hideGames", base), true);
  assert.equal(visibleNow("hideGames", { ...base, fullscreen: true }), false);
  assert.equal(visibleNow("voiceOn", { ...base, voiceOn: false }), false);
  assert.equal(visibleNow("afterWake", base), false);
  assert.equal(visibleNow("afterWake", { ...base, active: true }), true);
  assert.equal(visibleNow("always", { ...base, fullscreen: true }), true);
  assert.equal(visibleNow("always", { ...base, manualHidden: true }), false, "'go away' hides it");
  assert.equal(replyMood("Sorry, I couldn't do that."), "sorry");
  assert.equal(replyMood("Done!"), "happy");
  assert.equal(tellState("dance", "crt"), "rare2");
});
