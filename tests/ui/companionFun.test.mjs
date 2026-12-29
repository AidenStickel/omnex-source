// Companion fun (Part 1b): the offline jokes and facts, "how are you feeling?" from the real moods, and the mini
// games' rules (rock-paper-scissors, guess the number, catch). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { BALL_GRAVITY, FACTS, JOKES, ballStep, feelingLine, guessStep, pickFresh, rpsRound, throwBall, whyText } from "../../src/lib/companion/fun.ts";

const seq = (...v) => {
  let i = 0;
  return () => v[i++ % v.length];
};

test("50+ clean jokes and facts, no repeats, works offline", () => {
  assert.ok(JOKES.length + FACTS.length >= 50);
  assert.equal(new Set(JOKES).size, JOKES.length);
  assert.equal(new Set(FACTS).size, FACTS.length);
  for (const t of [...JOKES, ...FACTS]) assert.ok(t.length > 10 && t.length < 200 && !/\b(damn|hell|sex|kill)\b/i.test(t), t);
});

test("pickFresh goes through the whole list before repeating", () => {
  const seen = new Set();
  const got = new Set();
  for (let i = 0; i < JOKES.length; i++) got.add(pickFresh(JOKES, seen, Math.random));
  assert.equal(got.size, JOKES.length);
  pickFresh(JOKES, seen, Math.random);
  assert.equal(seen.size, 1, "starts over when everything was heard");
});

test("how it feels comes from its moods and why", () => {
  assert.match(feelingLine({ energy: 0.1, boredom: 0.2, happiness: 0.6 }, "").say, /tired/);
  assert.match(feelingLine({ energy: 0.7, boredom: 0.8, happiness: 0.5 }, "idle").say, /bored.*nothing much.*game/);
  assert.equal(feelingLine({ energy: 0.8, boredom: 0.1, happiness: 0.9 }, "music → bobbing").say, "Great! Lots of energy, the music is fun.");
  assert.equal(feelingLine({ energy: 0.8, boredom: 0.1, happiness: 0.9 }, "").mood, "excited");
  assert.match(feelingLine({ energy: 0.7, boredom: 0.1, happiness: 0.3 }, "\"stop that\" → sorry").say, /down, you told me to stop/);
  assert.match(feelingLine({ energy: 0.7, boredom: 0.1, happiness: 0.6 }, "", true).say, /napping/);
  assert.equal(whyText("petted → hearts"), ", you just petted me");
});

test("rock-paper-scissors: win, lose and tie", () => {
  assert.equal(rpsRound("rock", seq(0.7)).result, "win"); // scissors
  assert.equal(rpsRound("rock", seq(0.4)).result, "lose"); // paper
  const t = rpsRound("paper", seq(0.4));
  assert.equal(t.result, "tie");
  assert.match(t.say, /^Paper too!/);
  assert.match(rpsRound("scissors", seq(0.1)).say, /^Rock\. I win!/);
});

test("guess the number: higher, lower, got it with the tries", () => {
  assert.deepEqual(guessStep(40, 20, 0), { done: false, say: "Higher!", tries: 1 });
  assert.deepEqual(guessStep(40, 60, 1), { done: false, say: "Lower!", tries: 2 });
  assert.deepEqual(guessStep(40, 40, 2), { done: true, say: "40! You got it in 3 tries!", tries: 3 });
  assert.equal(guessStep(40, 400, 2).tries, 2, "out of range doesn't count");
  assert.match(guessStep(7, 7, 0).say, /1 try!/);
});

test("catch: the ball goes up, comes down, bounces off the sides and is missed at the floor", () => {
  let b = throwBall(300, 360, seq(0.5));
  assert.ok(b.vy < 0);
  let missed = false;
  let topY = b.y;
  for (let i = 0; i < 600 && !missed; i++) {
    const r = ballStep(b, 1 / 60, 300, 354);
    b = r.ball;
    topY = Math.min(topY, b.y);
    missed = r.missed;
  }
  assert.ok(missed);
  assert.ok(topY < 360 * 0.62 - 50, "it flew up first");
  const side = ballStep({ x: 2, y: 100, vx: -300, vy: 0 }, 1 / 60, 300, 354).ball;
  assert.ok(side.vx > 0 && side.x >= 8);
  assert.ok(BALL_GRAVITY > 0);
});
