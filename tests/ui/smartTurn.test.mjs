// Smart end of turn (Live conversation, step 1.3) and sorting missed wakes (1.1). The pause set replays sentences with
// pauses in the middle: which ones would be cut off, and how long finished ones wait. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { hanging, turnPause } from "../../src/lib/voice/v3/turn.ts";
import { DEFAULT_PAUSE_MS } from "../../src/lib/voice/v3/ladderPrefs.ts";
import { noteWakeTry, setExtraWakes, wakeTry } from "../../src/lib/voice/v3/wake.ts";

const env = await loadEnv();
const runs = (t) => { const d = env.decide(t); return d.kind === "run" ? d.steps.map((s) => s.action) : []; };
const P = DEFAULT_PAUSE_MS;
// [words so far | the rest]: a slow talker stops for 1.2 s at the bar.
const SLOW = ["set a timer for|ten minutes", "open spotify and|play some jazz", "remind me to|call the bank", "what's the weather in|chicago", "turn off the|lights", "move this window to|the left", "open notepad and|discord", "um|what time is it", "search the web for|used bikes", "tell me about the|roman empire", "i want to|hear some music", "volume to|forty", "what's fifteen percent of|eighty", "how many cups are in a|gallon", "close chrome and|steam", "add milk to my|list", "is it going to rain or|snow", "play something by|queen", "take a note that|the car needs oil", "switch to the|next song", "create a folder called|taxes", "find the file called|budget", "remember my game is|roveplay", "open the chat about|dinner"];
const DONE = ["open notepad", "volume up", "next song", "mute", "take a screenshot", "what time is it", "lights off", "minimize chrome", "pause the music", "show desktop"];

test("the pause set: slow talkers are not cut off, finished commands stay quick", () => {
  const cut = SLOW.filter((s) => { const t = s.split("|")[0]; return turnPause(t, runs(t), P) < 1200; });
  const before = SLOW.filter((s) => (runs(s.split("|")[0]).length ? 250 : P) < 1200);
  assert.deepEqual(cut, []);
  assert.equal(before.length, SLOW.length, "the fixed pause cut every one of them");
  for (const t of DONE) assert.equal(turnPause(t, runs(t), P), 250, t);
});

test("commands that end in the owner's words keep the normal pause; the wait has a limit", () => {
  assert.equal(turnPause("remind me to call mom", ["reminder"], P), P);
  assert.equal(turnPause("play jazz", ["play_media"], P), P);
  assert.ok(turnPause("set a timer for", [], 1500) <= 1800);
  assert.equal(turnPause("why is the sky blue", [], P), P);
  assert.ok(hanging("open spotify and") && !hanging("open spotify"));
});

test("only speech that sounds like calling it counts as a missed wake", () => {
  setExtraWakes(["Hey Argus"]);
  assert.equal(wakeTry("", "Hey Pal"), "unheard");
  assert.equal(wakeTry("Hey Paul.", "Hey Pal"), "wording");
  assert.equal(wakeTry("Eddie, Argus open Spotify", "Hey Pal"), "wording");
  assert.equal(wakeTry("they said", "Hey Pal"), "talk");
  assert.equal(wakeTry("so I told her we could go on Sunday", "Hey Pal"), "talk");
  assert.equal(noteWakeTry("we should get going soon", "Hey Pal", 5), 0);
  assert.equal(noteWakeTry("hey pow", "Hey Pal", 5), 5);
  setExtraWakes([]);
});
