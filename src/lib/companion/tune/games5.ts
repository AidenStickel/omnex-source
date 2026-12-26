// Tune everything: what he says in Part 5's companion games. Lines may hold {placeholders} the game fills in.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Games");

export const DEFS = [
  t.lines("game.p5.right", "Part 5: right answer", "What he says when you get it right.", ["Yes!", "Correct!", "You got it!", "Nailed it!"]),
  t.lines("game.p5.wrong", "Part 5: wrong answer", "What he says when it's wrong. {answer} is the right answer.", ["Not quite. It's {answer}.", "Nope, it was {answer}."]),
  t.lines("game.p5.timeUp", "Part 5: time's up", "When time runs out. {answer} is the right answer.", ["Time's up! It was {answer}."]),
  t.lines("game.p5.streak", "Part 5: streak", "Every few right answers in a row. {n} is the streak.", ["{n} in a row!", "That's {n} straight!"]),
  t.lines("game.p5.youWin", "Part 5: you win", "When you beat him.", ["You win! Good game.", "You got me! Well played."]),
  t.lines("game.p5.iWin", "Part 5: he wins", "When he beats you.", ["I win! Rematch?", "Got you this time!"]),
  t.lines("game.p5.draw", "Part 5: a draw", "When nobody wins.", ["A draw! Nicely played.", "Even! Again?"]),
  t.lines("game.p5.thinking", "Part 5: his move", "Before his move in a board game.", ["Hmm…", "My move…", "Let me think…"]),
  t.lines("game.p5.weekBest", "Part 5: weekly record", "Added when you beat this week's record.", ["A record for this week!"]),
  t.lines("game.p5.rank", "Part 5: on the board", "Added when a score makes your top ten. {rank} is the place.", ["That's number {rank} on your board."]),
  t.lines("game.p5.p2turn", "Part 5: two players, whose turn", "{p} is the player.", ["Player {p}, your turn."]),
  t.lines("game.p5.voiceHello", "Part 5: voice-only start", "Said when a game starts voice-only. {game} is the game.", ["Let's play {game}, just by voice. Say “stop the game” any time."]),
];
