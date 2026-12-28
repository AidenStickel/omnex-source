// Changing your mind mid-sentence (Live conversation, step 2.4). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { followOn, selfCorrect } from "../../src/lib/convo/correct.ts";

const env = await loadEnv();
const fix = (t) => selfCorrect(t, env.decide);

test("the new words replace the same kind of thing", () => {
  for (const [t, want] of [
    ["set a timer for five, no, ten minutes", "set a timer for 10 minutes"],
    ["set a timer for 20 minutes, actually 25", "set a timer for 25 minutes"],
    ["set a timer for 5 minutes no wait 1 hour", "set a timer for 1 hour"],
    ["open chrome, no, firefox", "open firefox"],
    ["open chrome no sorry close spotify", "close spotify"],
    ["set the lights to red, I mean blue", "set the lights to blue"],
    ["set volume to 40 make that 60", "set volume to 60"],
    ["remind me to call mom in 10 minutes, no, in 20 minutes", "remind me to call mom in 20 minutes"],
    ["what's the weather in boston, sorry, denver", "whats the weather in denver"],
    ["set a timer for 5 no 6 no 7 minutes", "set a timer for 7 minutes"],
  ]) assert.equal(fix(t), want, t);
});

test("sentences that only contain those words stay as they are", () => {
  for (const t of ["there is no way that works", "take a note that i said no actually yes", "i actually like jazz", "no", "no thanks", "wait", "sorry about that", "say no to drugs", "tell sam i mean business", "i have no idea what time it is", "actually open notepad", "search the web for why there is no snow", "play no surprises"])
    assert.equal(fix(t), null, t);
});

test("“what about …” asks the last thing again with the new words", async () => {
  const { exactAnswer } = await import("../../src/lib/convo/exact.ts");
  const exact = (t) => exactAnswer(t, { now: new Date(2026, 11, 28, 14, 5) }) !== null;
  const go = (last, t) => followOn(t, last, env.decide, exact);
  for (const [last, t, want] of [
    ["what's the weather in boston", "what about denver", "whats the weather in denver"],
    ["what's the weather", "and tomorrow", "whats the weather tomorrow"],
    ["what time is it in tokyo", "how about london", "what time is it in london"],
    ["what's 20 percent of 50", "what about 80", "whats 20 percent of 80"],
    ["set the lights to red", "what about blue", "set the lights to blue"],
    ["how many days until halloween", "and christmas", "how many days until christmas"],
    ["open notepad", "and spotify", "open spotify"],
  ]) assert.equal(go(last, t), want, `${last} / ${t}`);
  for (const [last, t] of [["close chrome", "what about spotify"], ["take a note buy milk", "and eggs"], ["restart the computer", "and tomorrow"], ["what's the weather in boston", "what about the lakers game last night then"], ["tell me a joke", "what about cats"], ["", "what about denver"], ["open notepad", "why"]]) assert.equal(go(last, t), null, `${last} / ${t}`);
});
