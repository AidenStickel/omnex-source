// Everyday wordings turned into the built-in phrase they mean (Argus Brain 2, step 1.4), and the conversations that
// must stay conversations. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { looksAgain, pickPlainer, plainer, unwrap } from "../../src/lib/voice/intent/plainer.ts";
import { normalize } from "../../src/lib/voice/text.ts";

const env = await loadEnv();
const picked = (t) => pickPlainer(t, env.decide(t), env.decide, ["Gaming", "Movie night"])?.phrase ?? null;

test("politeness and fillers come off", () => {
  assert.equal(unwrap("um could you just mute the sound for me please"), "mute the sound");
  assert.equal(unwrap("would you mind closing steam"), "close steam");
  assert.equal(unwrap("i want you to pause the music"), "pause the music");
});

test("roundabout wordings reach the command they mean", () => {
  for (const [t, want] of [["the room is a bit too bright", "dim the lights"], ["it's way too dark to see", "lights on"], ["start a 25 minute countdown", "set a timer for 25 minute"], ["am i gonna need a coat tomorrow", null], ["will i need a coat tomorrow", "whats the weather tomorrow"],
    ["get firefox going", "open firefox"], ["set a reminder at 4 pm to call the garage", "remind me at 4 pm to call the garage"], ["make a reminder to water the plants in 20 minutes", "remind me in 20 minutes to water the plants"], ["set an alarm for 7 am", "remind me at 7 am to alarm"], ["wake me up at 6 30", "remind me at 6 30 to wake up"], ["ready for movie night", "engage movie night protocol"], ["ready for a nap", null], ["open up my pictures", "open my pictures"], ["when does my alarm go off", "how much time is left"], ["not this song again", "next song"]])
    assert.equal(picked(t), want, t);
});

test("conversation stays conversation", () => {
  for (const t of ["is it cold in antarctica", "how hot is lava", "i was hiding from my brother", "she wants to play a game with her friends", "the camera was invented in 1816", "my day was fine", "do you think movies are too dark these days", "how do i take a better photo", "what is a timer circuit", "i want to be a better friend",
    "why does it rain so much in seattle", "tell me about the gaming industry", "do i need a visa for japan", "i want to open up about my day", "what does a webcam cost"])
    assert.equal(picked(t), null, t);
});

test("a second look only when nothing ran or a catch-all took the words", () => {
  assert.equal(looksAgain({ kind: "none", suggestions: [] }), true);
  assert.equal(looksAgain({ kind: "run", steps: [{ action: "open_app", args: {} }], via: "built-in", text: "" }), true);
  assert.equal(looksAgain({ kind: "run", steps: [{ action: "open_app", args: {} }], via: "your correction", text: "" }), false);
  assert.equal(looksAgain({ kind: "run", steps: [{ action: "media", args: {} }], via: "built-in", text: "" }), false);
  assert.equal(looksAgain({ kind: "correction", meant: "x" }), false);
});

test("every built-in example still runs exactly as before, and nothing risky comes out of a rewrite", () => {
  const phrases = [...env.C.ACTIONS.flatMap((a) => a.examples), ...env.K.CATALOG.map((c) => c.example)];
  const changed = phrases.filter((p) => env.decide(p).kind === "run" && picked(p));
  assert.deepEqual(changed, []);
  for (const p of phrases) for (const q of plainer(p)) assert.ok(normalize(p).includes(q) || !/\b(delete|shut down computer|restart|send|buy|erase)\b/.test(q), `${p} → ${q}`);
});

test("small talk never turns things on, plays, opens or calibrates (review, 2026-12-28)", () => {
  for (const t of ["i cant stand people who swipe", "my credit card wont swipe", "dont forget to swipe", "my swipes wont pay the bills", "i cant get this stain out by swiping", "i want to hear a joke", "i want to hear about your day", "listen to me", "hear me", "hearing things", "listening to my mom", "i want to listen to my mom", "put on some clothes",
    "turn on my cam and turn off the lights", "skip that", "not this one", "hold that", "freeze it", "go back to sleep", "go back to what you were saying", "get my hopes up", "get dinner started", "get it started", "get this party started", "give me the green light", "get me the green light", "how about green lights"])
    assert.equal(picked(t), null, t);
  assert.equal(picked("i want to listen to some daft punk"), "play daft punk");
  assert.equal(picked("im in the mood for some jazz"), "play jazz");
});

test("a guess only opens a program that is on this PC", () => {
  const apps = ["Google Chrome", "Discord"];
  const go = (t) => pickPlainer(t, env.decide(t), env.decide, [], apps)?.phrase ?? null;
  assert.equal(go("get chrome going"), "open chrome");
  assert.equal(go("get the crowd going"), null);
  assert.equal(go("take me back to discord"), "switch to discord");
  assert.equal(go("take me back to paris"), null);
});
