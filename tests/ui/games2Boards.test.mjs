// Companion games Part 5, brain and puzzle: tic-tac-toe (minimax; never loses on hard), Connect 4 (win detection and
// a heuristic search with depth by difficulty), the memory sequence, the math sprint, the sliding puzzle (solvable
// shuffles), adaptive difficulty and the local leaderboards (personal bests, weekly records). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { c4Drop, c4Move, c4Winner, C4_COLS, C4_ROWS, tttMove, tttWinner, tttLine } from "../../src/lib/camera/games/boards.ts";
import { MemorySeq, isSolvable, mathSprintQ, slideMove, slideShuffle, slideSolved, slideDir, sprintPoints } from "../../src/lib/camera/games/puzzles.ts";
import { adaptStep, depthFor, inGame, mistakeFor, strengthValue } from "../../src/lib/camera/games/adaptive.ts";
import { addEntry, board, weekBest, weekOf } from "../../src/lib/camera/games/leaders.ts";
import { EMPTY, GAMES, dailyFor, parseScores, record } from "../../src/lib/camera/games/scores.ts";

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test("tic-tac-toe: wins, draws and the winning line", () => {
  assert.equal(tttWinner(["X", "X", "X", "", "O", "O", "", "", ""]), "X");
  assert.deepEqual(tttLine(["X", "X", "X", "", "O", "O", "", "", ""]), [0, 1, 2]);
  assert.equal(tttWinner(["O", "", "", "O", "", "", "O", "", ""]), "O");
  assert.equal(tttWinner(["X", "O", "X", "X", "O", "O", "O", "X", "X"]), "draw");
  assert.equal(tttWinner(["X", "", "", "", "", "", "", "", ""]), null);
});

test("tic-tac-toe: hard takes a win, blocks, and never loses to any line of play", () => {
  assert.equal(tttMove(["O", "O", "", "X", "X", "", "", "", ""], "O", 1, Math.random), 2, "takes the win");
  assert.equal(tttMove(["X", "X", "", "", "O", "", "", "", ""], "O", 1, Math.random), 2, "blocks");
  // Every possible human game against hard, with him second and first.
  let games = 0;
  const explore = (b, turn, botMark) => {
    const w = tttWinner(b);
    if (w) {
      games++;
      assert.notEqual(w, botMark === "O" ? "X" : "O", `he lost: ${b.join(",")}`);
      return;
    }
    if (turn === botMark) {
      const m = tttMove(b, botMark, 1, Math.random);
      assert.equal(b[m], "", "a legal move");
      const n = [...b];
      n[m] = botMark;
      explore(n, botMark === "X" ? "O" : "X", botMark);
    } else
      for (let i = 0; i < 9; i++)
        if (!b[i]) {
          const n = [...b];
          n[i] = turn;
          explore(n, turn === "X" ? "O" : "X", botMark);
        }
  };
  explore(Array(9).fill(""), "X", "O");
  explore(Array(9).fill(""), "X", "X");
  assert.ok(games > 100, `${games} games`);
});

test("tic-tac-toe: easy makes mistakes, so you can beat it", () => {
  const rnd = seeded(7);
  let blunders = 0;
  for (let i = 0; i < 40; i++) if (tttMove(["X", "X", "", "", "O", "", "", "", ""], "O", 0, rnd) !== 2) blunders++;
  assert.ok(blunders > 5, `easy blundered ${blunders} times out of 40`);
});

test("Connect 4: dropping, every kind of four, a full board", () => {
  const b = Array(C4_COLS * C4_ROWS).fill("");
  assert.equal(c4Drop(b, 3, "R"), C4_ROWS - 1, "lands on the bottom row");
  assert.equal(c4Drop(b, 3, "Y"), C4_ROWS - 2);
  assert.equal(c4Winner(b), null);
  const h = Array(42).fill("");
  for (const c of [0, 1, 2, 3]) c4Drop(h, c, "R");
  assert.equal(c4Winner(h).who, "R", "across");
  const v = Array(42).fill("");
  for (let i = 0; i < 4; i++) c4Drop(v, 6, "Y");
  assert.equal(c4Winner(v).who, "Y", "up");
  assert.equal(c4Winner(v).cells.length, 4);
  const d = Array(42).fill("");
  for (const [c, under] of [[0, 0], [1, 1], [2, 2], [3, 3]]) {
    for (let i = 0; i < under; i++) c4Drop(d, c, "Y");
    c4Drop(d, c, "R");
  }
  assert.equal(c4Winner(d).who, "R", "diagonal up");
  const e = Array(42).fill("");
  for (const [c, under] of [[3, 0], [2, 1], [1, 2], [0, 3]]) {
    for (let i = 0; i < under; i++) c4Drop(e, c, "Y");
    c4Drop(e, c, "R");
  }
  assert.equal(c4Winner(e).who, "R", "diagonal down");
  const full = Array(42).fill("");
  const cols = [0, 1, 2, 3, 4, 5, 6];
  const pattern = ["R", "R", "Y", "Y", "R", "R"];
  for (const c of cols) for (let r = 0; r < 6; r++) c4Drop(full, c, (c % 2 === 0) === (c % 4 < 2) ? pattern[r] : pattern[(r + 2) % 6]);
  const w = c4Winner(full);
  assert.ok(w === null || w.who === "draw" || w.who === "R" || w.who === "Y");
  assert.equal(c4Drop(full, 0, "R"), -1, "a full column refuses");
});

test("Connect 4: he takes a win, blocks yours, and hard beats easy", () => {
  const b = Array(42).fill("");
  for (const c of [0, 1, 2]) c4Drop(b, c, "Y");
  assert.equal(c4Move(b, "Y", 3, 0, Math.random), 3, "takes the win");
  const k = Array(42).fill("");
  for (const c of [0, 1, 2]) c4Drop(k, c, "R");
  c4Drop(k, 6, "Y");
  assert.equal(c4Move(k, "Y", 3, 0, Math.random), 3, "blocks your three");
  let hardWins = 0;
  for (let g = 0; g < 6; g++) {
    const rnd = seeded(g + 11);
    const board = Array(42).fill("");
    let turn = g % 2 ? "R" : "Y";
    for (let i = 0; i < 42; i++) {
      const col = turn === "Y" ? c4Move(board, "Y", 5, 0, rnd) : c4Move(board, "R", 1, 0.5, rnd);
      c4Drop(board, col, turn);
      const w = c4Winner(board);
      if (w) {
        if (w.who === "Y") hardWins++;
        break;
      }
      turn = turn === "Y" ? "R" : "Y";
    }
  }
  assert.ok(hardWins >= 5, `hard won ${hardWins} of 6`);
});

test("memory sequence: it grows by one, a mistake ends it, and it speeds up", () => {
  const m = new MemorySeq(4, seeded(3));
  m.grow();
  assert.equal(m.seq.length, 1);
  assert.equal(m.input(m.seq[0]), "round");
  m.grow();
  assert.equal(m.seq.length, 2);
  assert.equal(m.input(m.seq[0]), "ok");
  assert.equal(m.input((m.seq[1] + 1) % 4), "fail");
  assert.ok(m.showMs(10, 700, 250, 40) < m.showMs(1, 700, 250, 40));
  assert.equal(m.showMs(100, 700, 250, 40), 250, "never faster than the floor");
});

test("math sprint: harder levels, fingers keep answers at 10 or less, points for speed", () => {
  const rnd = seeded(9);
  for (let i = 0; i < 50; i++) {
    const q = mathSprintQ(1, rnd, true);
    assert.ok(q.answer >= 0 && q.answer <= 10, `${q.text} = ${q.answer}`);
    assert.equal(Function(`return ${q.text.replace("×", "*").replace("÷", "/").replace("−", "-")}`)(), q.answer);
  }
  for (let i = 0; i < 50; i++) {
    const q = mathSprintQ(3, rnd, false);
    assert.ok(Number.isInteger(q.answer), q.text);
    assert.equal(Function(`return ${q.text.replace("×", "*").replace("÷", "/").replace("−", "-")}`)(), q.answer);
  }
  assert.ok([...Array(40)].some(() => /[×÷]/.test(mathSprintQ(3, rnd, false).text)), "hard has times and divide");
  assert.ok(sprintPoints(1000, 3) > sprintPoints(5000, 3));
  assert.ok(sprintPoints(1000, 3) > sprintPoints(1000, 1));
});

test("sliding puzzle: shuffles are always solvable, moves slide into the gap, solved is detected", () => {
  for (let s = 1; s < 30; s++) {
    const t = slideShuffle(3, seeded(s), 60);
    assert.equal(t.length, 9);
    assert.ok(isSolvable(t, 3), `shuffle ${s}`);
    assert.ok(!slideSolved(t), "never handed out solved");
  }
  for (let s = 1; s < 10; s++) assert.ok(isSolvable(slideShuffle(4, seeded(s), 120), 4), `4x4 ${s}`);
  assert.equal(isSolvable([1, 2, 3, 4, 5, 6, 8, 7, 0], 3), false, "a swapped pair can't be solved");
  const done = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  assert.ok(slideSolved(done));
  assert.deepEqual(slideMove(done, 3, 7), [1, 2, 3, 4, 5, 6, 7, 0, 8], "the tile next to the gap moves");
  assert.equal(slideMove(done, 3, 0), null, "a tile away from the gap doesn't");
  assert.deepEqual(slideDir(done, 3, "right"), [1, 2, 3, 4, 5, 6, 7, 0, 8], "“right” moves the tile left of the gap right");
  assert.deepEqual(slideDir(done, 3, "down"), [1, 2, 3, 4, 5, 0, 7, 8, 6]);
  assert.equal(slideDir(done, 3, "left"), null);
});

test("adaptive difficulty keeps games close", () => {
  assert.equal(strengthValue("easy", 0.9), 0.15);
  assert.equal(strengthValue("hard", 0.1), 1);
  assert.equal(strengthValue("adaptive", 0.42), 0.42);
  let r = 0.5;
  for (let i = 0; i < 5; i++) r = adaptStep(r, 1);
  assert.ok(r > 0.8, "you keep winning, he gets stronger");
  for (let i = 0; i < 10; i++) r = adaptStep(r, -1);
  assert.ok(r < 0.3, "you keep losing, he eases off");
  assert.ok(adaptStep(0.99, 1) <= 1 && adaptStep(0.01, -1) >= 0);
  assert.ok(inGame(0.8, 0, 3) < 0.8, "trailing by a lot: he softens inside a game");
  assert.ok(inGame(0.4, 3, 0) > 0.4, "leading by a lot: he sharpens");
  assert.equal(inGame(0.5, 1, 1), 0.5);
  assert.equal(depthFor("ttt", 1), 9);
  assert.ok(depthFor("ttt", 0) <= 2);
  assert.ok(depthFor("c4", 1) >= 5 && depthFor("c4", 0) <= 2);
  assert.equal(mistakeFor(1), 0);
  assert.ok(mistakeFor(0) > 0.3);
});

test("leaderboards: top ten per game, personal bests, weekly records, 2 players by name", () => {
  assert.equal(weekOf("2026-12-26"), "2026-W52");
  assert.equal(weekOf("2027-01-01"), "2026-W53");
  assert.equal(weekOf("2026-01-01"), "2026-W01");
  let s = structuredClone(EMPTY);
  let r = addEntry(s, "trivia", { score: 500, day: "2026-12-26", who: "You" });
  assert.equal(r.rank, 1);
  assert.equal(r.weekBest, true);
  s = r.s;
  r = addEntry(s, "trivia", { score: 300, day: "2026-12-26", who: "Player 2" });
  assert.equal(r.rank, 2);
  assert.equal(r.weekBest, false);
  s = r.s;
  for (let i = 0; i < 12; i++) s = addEntry(s, "trivia", { score: 100 + i, day: "2026-12-20", who: "You" }).s;
  assert.equal(board(s, "trivia").length, 10, "top ten only");
  assert.equal(board(s, "trivia")[0].score, 500);
  assert.equal(weekBest(s, "trivia", "2026-W52"), 500);
  assert.equal(weekBest(s, "trivia", "2026-W51"), 111);
  const t = addEntry(EMPTY, "slide", { score: 40, day: "2026-12-26", who: "You", lowerBetter: true });
  const t2 = addEntry(t.s, "slide", { score: 30, day: "2026-12-26", who: "You", lowerBetter: true });
  assert.equal(t2.rank, 1, "fewer moves is better");
  assert.equal(weekBest(t2.s, "slide", "2026-W52"), 30);
  const kept = parseScores(JSON.stringify(t2.s));
  assert.deepEqual(kept.boards, t2.s.boards, "stored and read back");
  assert.deepEqual(kept.weeks, t2.s.weeks);
});

test("the new games are on the list, in the daily challenge, and score like the old ones", () => {
  for (const id of ["trivia", "song", "hangman", "chain", "riddle", "twenty", "memory", "ttt", "c4", "sprint", "slide", "dance", "box"]) assert.ok(GAMES.some((g) => g.id === id), id);
  assert.ok(GAMES.filter((g) => !g.cam).length >= 7, "word and puzzle games need no camera");
  assert.ok(GAMES.find((g) => g.id === "dance").cam === "need");
  assert.ok(GAMES.find((g) => g.id === "ttt").cam === "opt");
  const days = new Set();
  for (let d = 1; d <= 28; d++) days.add(dailyFor(`2026-02-${String(d).padStart(2, "0")}`).game);
  assert.ok(days.size >= 8, "the daily challenge moves around the games");
  const r = record(EMPTY, { game: "trivia", result: "win", score: 900 }, "2026-12-26");
  assert.equal(r.s.games.trivia.won, 1);
});
