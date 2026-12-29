// Camera games' rules: rock paper scissors (judging, the three brains, refereeing), Simon says, the other games'
// rules, and the local scoreboard (streaks, trophies, the daily challenge, "he remembers"). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { counter, judge, matchOver, pickMove, predict, referee } from "../../src/lib/camera/games/rps.ts";
import { checkRound, decidedEarly, nextRound } from "../../src/lib/camera/games/simon.ts";
import { award, checkDaily, dailyFor, EMPTY, parseScores, record, remember } from "../../src/lib/camera/games/scores.ts";
import { guessFrom, guessMatches, mathQuestion, Peekaboo, reactionResult, seekScore, stareResult } from "../../src/lib/camera/games/mini.ts";

const seq = (...v) => {
  let i = 0;
  return () => v[i++ % v.length];
};

test("rps: judging and refereeing two players", () => {
  assert.equal(judge("rock", "scissors"), "win");
  assert.equal(judge("rock", "paper"), "lose");
  assert.equal(judge("paper", "paper"), "tie");
  assert.equal(counter("rock"), "paper");
  assert.equal(referee("scissors", "paper"), 1);
  assert.equal(referee("scissors", "rock"), 2);
  assert.equal(referee("rock", "rock"), 0);
  assert.equal(matchOver(3, 1), "me");
  assert.equal(matchOver(2, 2), null);
});

test("rps brains: fair is random, smart learns your pattern, cheeky peeks and says so", () => {
  assert.equal(pickMove("fair", [], seq(0.1)).move, "rock");
  assert.equal(pickMove("fair", [], seq(0.9), "rock").peeked, false, "fair never peeks");
  const habit = ["rock", "paper", "rock", "paper", "rock"];
  assert.equal(predict(habit), "paper", "after rock you throw paper");
  assert.equal(pickMove("smart", habit, seq(0.0, 0.1)).move, "scissors");
  assert.equal(predict(["rock"]), null);
  const peek = pickMove("cheeky", [], seq(0.5, 0.1), "paper");
  assert.deepEqual(peek, { move: "scissors", peeked: true });
  assert.equal(pickMove("cheeky", [], seq(0.5, 0.9), "paper").peeked, false);
});

test("simon: Simon says counts, traps are passed by doing nothing, it gets harder", () => {
  const r = nextRound("normal", 0, seq(0.0), true);
  assert.equal(r.simon, true, "the first round is always a real order");
  assert.ok(r.text.startsWith("Simon says"));
  assert.equal(checkRound(r, [r.acts[0].id]), "pass");
  assert.equal(checkRound(r, []), "fail");
  assert.equal(decidedEarly(r, [r.acts[0].id]), true);
  const trap = { simon: false, acts: [{ id: "head:nod", say: "nod" }], ms: 3000, text: "Nod!" };
  assert.equal(checkRound(trap, []), "pass");
  assert.equal(checkRound(trap, ["head:nod"]), "fail");
  assert.equal(decidedEarly(trap, ["head:nod"]), true);
  const hard = nextRound("hard", 9, seq(0.1, 0.5, 0.9, 0.3, 0.99), true);
  assert.equal(hard.acts.length, 3, "hard grows to three steps");
  assert.ok(nextRound("easy", 9, seq(0.5), true).acts.length === 1);
  assert.ok(nextRound("hard", 0, seq(0.5), true).ms < nextRound("easy", 0, seq(0.5), true).ms);
  assert.ok(!nextRound("normal", 1, seq(0.95, 0.5), false).acts.some((a) => a.id.startsWith("pose:")), "no body moves without the pose model");
});

test("scores: wins, streaks, best scores, trophies; never synced (plain local data)", () => {
  let s = parseScores(null);
  assert.deepEqual(s, EMPTY);
  let r = record(s, { game: "rps", result: "win", me: 3, him: 1 }, "2026-12-25");
  assert.deepEqual(r.trophies, ["firstWin"]);
  s = r.s;
  s = record(s, { game: "rps", result: "win", me: 3, him: 2 }, "2026-12-25").s;
  r = record(s, { game: "rps", result: "win", me: 3, him: 0 }, "2026-12-26");
  assert.ok(r.trophies.includes("streak3"));
  assert.equal(r.s.games.rps.streak, 3);
  s = record(r.s, { game: "rps", result: "lose" }, "2026-12-26").s;
  assert.equal(s.games.rps.streak, 0);
  assert.equal(s.games.rps.bestStreak, 3);
  r = record(s, { game: "reaction", result: "done", score: 410, lowerBetter: true }, "2026-12-26");
  r = record(r.s, { game: "reaction", result: "done", score: 280, lowerBetter: true }, "2026-12-26");
  assert.equal(r.best, true);
  assert.equal(r.s.games.reaction.best, 280);
  assert.ok(r.trophies.includes("quick300"));
  assert.equal(award(r.s, "artist", "2026-12-26").earned, true);
  assert.deepEqual(parseScores("{broken"), EMPTY);
});

test("he remembers: last time's tally, and the daily challenge", () => {
  let s = record(EMPTY, { game: "rps", result: "win", me: 5, him: 3 }, "2026-12-25").s;
  assert.equal(remember(s, "rps", "2026-12-26", "2026-12-25"), "Rematch? You won 5 to 3 yesterday.");
  s = record(EMPTY, { game: "rps", result: "lose", me: 2, him: 4 }, "2026-12-20").s;
  assert.equal(remember(s, "rps", "2026-12-26", "2026-12-25"), "I won 4 to 2 last time. Ready for revenge?");
  assert.equal(remember(EMPTY, "rps", "2026-12-26", "2026-12-25"), "");
  const d = dailyFor("2026-12-26");
  assert.deepEqual(dailyFor("2026-12-26"), d, "the same all day");
  const good = d.lowerBetter ? d.target - 1 : d.target;
  const c = checkDaily(EMPTY, "2026-12-26", d.game, good);
  assert.equal(c.done, true);
  assert.equal(c.s.dailyDone, 1);
  assert.equal(checkDaily(c.s, "2026-12-26", d.game, good).done, false, "once a day");
});

test("staring, peekaboo, hide and seek, charades, reaction speed, finger math", () => {
  assert.deepEqual(stareResult({ youBlinkAt: 5000, botAt: 20000, awayAt: null }), { loser: "you", at: 5000 });
  assert.deepEqual(stareResult({ youBlinkAt: null, botAt: 20000, awayAt: null }), { loser: "him", at: 20000 });
  assert.equal(stareResult({ youBlinkAt: null, botAt: 20000, awayAt: 3000 }).loser, "you", "looking away loses");
  const p = new Peekaboo();
  assert.equal(p.update(true, false, 0), "hide");
  assert.equal(p.update(true, false, 300), null);
  assert.equal(p.update(false, true, 900), "peek");
  assert.equal(p.peeks, 1);
  assert.equal(seekScore(1000, 21000, 5000), 16);
  assert.equal(seekScore(null, 21000, 5000), 0);
  assert.equal(guessMatches("are you surprised?", "surprise"), true);
  assert.equal(guessMatches("happy", "sad"), false);
  assert.equal(guessFrom(["smile", "smile", null, "smile", "sad"]), "smile");
  assert.equal(guessFrom([null, "sad"]), null);
  assert.deepEqual(reactionResult(1000, 900), { falseStart: true, ms: 0 });
  assert.deepEqual(reactionResult(1000, 1320), { falseStart: false, ms: 320 });
  for (let i = 0; i < 20; i++) {
    const q = mathQuestion(i, Math.random);
    assert.ok(q.answer >= 1 && q.answer <= 10, q.text);
  }
  assert.equal(mathQuestion(0, seq(0.1, 0.3)).text.includes("plus"), true, "the first sums are additions");
});
