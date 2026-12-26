// Companion games Part 5 by voice (zero tokens): the game phrases, voice-only play, topics, and word-for-word answers
// while a word game runs (but "stop the game" and new games still work). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { cameraVoice, installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { topicOf } from "../../src/lib/voice/gameCommands.ts";
import { gameVoice } from "../../src/lib/camera/gameFlags.ts";

installCameraVoice();

const op = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "camera" ? `${st.args.op}:${st.args.arg ?? ""}` : null;
};

test("every Part 5 game starts by voice", () => {
  const cases = {
    "let's play trivia": "game:trivia",
    "quiz me": "game:trivia",
    "quiz me on history": "game:trivia:history",
    "can we do a quiz about animals": "game:trivia:nature",
    "guess the song": "game:song",
    "name that tune": "game:song",
    "let's play hangman": "game:hangman",
    "play word chain": "game:chain",
    "tell me a riddle": "game:riddle",
    "let's play twenty questions": "game:twenty",
    "i'm thinking of something": "game:twenty:you",
    "let's play memory": "game:memory",
    "tic tac toe": "game:ttt",
    "let's play noughts and crosses": "game:ttt",
    "connect four": "game:c4",
    "let's do a math sprint": "game:sprint",
    "sliding puzzle": "game:slide",
    "let's have a dance battle": "game:dance",
    "freeze dance": "game:dance:freeze",
    "let's box": "game:box",
    "crt bot, let's play hangman": "game:hangman",
  };
  for (const [said, want] of Object.entries(cases)) assert.equal(op(said), want, said);
});

test("voice-only play: by voice, while I work", () => {
  assert.equal(op("let's play trivia by voice"), "game:trivia:voice");
  assert.equal(op("quiz me while i work"), "game:trivia:voice");
  assert.equal(op("quiz me on science while i work"), "game:trivia:science:voice");
  assert.equal(op("play hangman voice only"), "game:hangman:voice");
  assert.equal(op("riddles while i'm working"), "game:riddle:voice");
});

test("topics from plain words", () => {
  assert.equal(topicOf("capitals"), "geography");
  assert.equal(topicOf("my offline wikis"), "wiki");
  assert.equal(topicOf("my projects"), "projects");
  assert.equal(topicOf("old movies"), "culture");
  assert.equal(topicOf("whatever"), "");
});

test("non-camera games start by voice even with camera games off", () => {
  cameraVoice.games = false;
  try {
    assert.equal(op("let's play hangman"), "game:hangman");
    assert.equal(op("stop the game"), "game:stop");
  } finally {
    cameraVoice.games = true;
  }
});

test("while a word game runs, answers go to it word for word; stop and new games still work", () => {
  gameVoice.full = true;
  try {
    assert.equal(op("is it alive"), "game:say:is it alive");
    assert.equal(op("paris"), "game:say:paris");
    assert.equal(op("echo"), "game:say:echo");
    assert.equal(op("stop the game"), "game:stop");
    assert.equal(op("let's play tic tac toe"), "game:ttt");
  } finally {
    gameVoice.full = false;
  }
  assert.notEqual(op("is it alive"), "game:say:is it alive", "only while a word game runs");
});

test("the right-click Games ring opens the word games and the puzzles", async () => {
  const { GAMES_RING, PUZZLES_RING, WORDS_RING, radialPlan } = await import("../../src/lib/companion/interact.ts");
  assert.deepEqual(radialPlan("words"), { ring: "words" });
  assert.deepEqual(radialPlan("puzzles"), { ring: "puzzles" });
  assert.deepEqual(radialPlan("gback"), { ring: "games" });
  assert.deepEqual(radialPlan("cg:trivia"), { cmd: "camgame", text: "trivia" });
  assert.ok(GAMES_RING.some((x) => x.id === "words") && GAMES_RING.some((x) => x.id === "puzzles"));
  const ids = [...WORDS_RING, ...PUZZLES_RING].map((x) => x.id.replace("cg:", ""));
  for (const g of ["trivia", "song", "hangman", "chain", "riddle", "twenty", "memory", "ttt", "c4", "sprint", "slide", "dance", "box"]) assert.ok(ids.includes(g), g);
});
