// Camera voice commands (zero tokens): "what is this?", "read this", "show me how this works", "tell me more",
// photos, scans, codes, recording, calls; and show-and-ask's prompts and "Want details?". Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { cameraVoice, installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { objectName, promptFor, withDetailsOffer } from "../../src/lib/camera/askText.ts";
import { gestureMeaning, hello } from "../../src/lib/camera/meaning.ts";

installCameraVoice();

const op = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "camera" ? [st.args.op, st.args.arg ?? ""] : null;
};

test("show-and-ask phrasings, with or without the companion's name", () => {
  const cases = {
    "what is this": ["ask", "what"],
    "what's this": ["ask", "what"],
    "crt bot what is this": ["ask", "what"],
    "hey crt bot, what is that thing?": ["ask", "what"],
    "what am I holding": ["ask", "what"],
    "read this": ["ask", "read"],
    "read this label for me": ["ask", "read"],
    "what does this say": ["ask", "read"],
    "show me how this works": ["lesson", ""],
    "how does this work": ["lesson", ""],
    "tell me more": ["details", ""],
    "more details": ["details", ""],
    "take a photo": ["photo", ""],
    "take a selfie": ["photo", ""],
    "scan this page": ["scan", ""],
    "read this qr code": ["code", ""],
    "start recording": ["record", "start"],
    "stop recording": ["record", "stop"],
    "call crt bot": ["call", ""],
    "video call": ["call", ""],
    "turn off the camera": ["power", "off"],
    "turn the webcam on": ["power", "on"],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
});

test("“read this” only takes over while show-and-ask is on; screenshots stay screenshots", () => {
  cameraVoice.showAsk = false;
  assert.equal(op("read this"), null);
  cameraVoice.showAsk = true;
  assert.equal(op("take a screenshot"), null);
});

test("show-and-ask prompts, the details offer and object names", () => {
  assert.match(promptFor("what", "short"), /one or two short sentences/);
  assert.match(promptFor("what", "full"), /Explain it fully/);
  assert.match(promptFor("read", "short"), /exactly as written/);
  assert.match(promptFor("custom", "short", "Is this ripe?"), /^Is this ripe\?/);
  assert.equal(withDetailsOffer("A stapler.", "what", "short"), "A stapler. Want details?");
  assert.equal(withDetailsOffer("A stapler.", "what", "full"), "A stapler.");
  assert.equal(withDetailsOffer("HELLO", "read", "short"), "HELLO");
  assert.equal(objectName("It's a red stapler."), "red stapler");
  assert.equal(objectName("This is an Arduino Uno, a small board"), "Arduino Uno");
});

test("gestures mean yes/no while it asks, like/dislike otherwise; palm stops talk or media; swipes move the tour", () => {
  const base = { phase: "wake", speaking: false, tour: false, details: false };
  assert.equal(gestureMeaning("thumbsUp", { ...base, phase: "confirm" }), "yes");
  assert.equal(gestureMeaning("thumbsDown", { ...base, phase: "ask" }), "no");
  assert.equal(gestureMeaning("thumbsUp", base), "like");
  assert.equal(gestureMeaning("thumbsUp", { ...base, details: true }), "details");
  assert.equal(gestureMeaning("thumbsDown", base), "dislike");
  assert.equal(gestureMeaning("stop", { ...base, speaking: true }), "stopTalking");
  assert.equal(gestureMeaning("stop", base), "pauseMedia");
  assert.equal(gestureMeaning("swipeRight", { ...base, tour: true }), "tourNext");
  assert.equal(gestureMeaning("pointLeft", { ...base, tour: true }), "tourBack");
  assert.equal(gestureMeaning("swipeRight", base), "nextSong");
  assert.equal(gestureMeaning("swipeLeft", base), "previousSong");
  assert.equal(gestureMeaning("wave", base), "wake");
  const a = hello(() => 0);
  const b = hello(() => 0);
  assert.notEqual(a, b, "a different hello each time");
});

test("Part 3: camera games by voice; rock paper scissors falls back to the spoken game when camera games are off", () => {
  const cases = {
    "lets play rock paper scissors": ["game", "rps"],
    "play rock paper scissors with the camera": ["game", "rps"],
    "lets play simon says": ["game", "simon"],
    "staring contest": ["game", "stare"],
    "lets have a staring contest": ["game", "stare"],
    "camera peekaboo": ["game", "peek"],
    "play hide and seek with the camera": ["game", "peek"],
    "copy me": ["game", "copy"],
    "mirror dance": ["game", "copy"],
    "guess my face": ["game", "charades"],
    "lets play charades": ["game", "charades"],
    "test my reaction speed": ["game", "reaction"],
    "finger math": ["game", "math"],
    "lets draw in the air": ["game", "draw"],
    "stop the game": ["game", "stop"],
    "save the drawing": ["game", "save"],
    "what did i draw": ["game", "guess"],
    "show my game scores": ["game", "scores"],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
  cameraVoice.games = false;
  assert.equal(op("lets play rock paper scissors"), null, "the companion's spoken game answers instead");
  assert.equal(op("hide and seek"), null, "plain hide and seek stays the companion's cursor game");
  cameraVoice.games = true;
});
