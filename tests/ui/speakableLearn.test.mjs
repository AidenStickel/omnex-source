// Argus voice 2.4: "say it like this" is remembered. The phrases, what is refused, which word "you say it wrong"
// means, and saving into the pronunciation list. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { guessWord, installPronounceCommands, pronounceStep, refusal, runPronounce } from "../../src/lib/voice/pronounceCommands.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { knownWords } from "../../src/lib/voice/pronunciations.ts";
import { lastRead, speakableText } from "../../src/lib/voice/speakable.ts";

const args = (t) => pronounceStep(t)?.args;

test("the phrases", () => {
  assert.deepEqual(args("Pronounce Nguyen like win."), { op: "learn", word: "Nguyen", say: "win" });
  assert.deepEqual(args("Argus, say Omnex as Omm necks"), { op: "learn", word: "Omnex", say: "Omm necks" });
  assert.deepEqual(args("Nguyen is pronounced win"), { op: "learn", word: "Nguyen", say: "win" });
  assert.deepEqual(args("You're saying Nguyen wrong, it's win."), { op: "learn", word: "Nguyen", say: "win" });
  assert.deepEqual(args("You say it wrong, it's win"), { op: "fix", say: "win" });
  assert.deepEqual(args("No, you said that wrong. Say it like win."), { op: "fix", say: "win" });
  assert.deepEqual(args("it's pronounced win"), { op: "fix", say: "win" });
  assert.deepEqual(args("forget how to say Nguyen"), { op: "forget", word: "Nguyen" });
  assert.deepEqual(args("How do you pronounce Nguyen?"), { op: "how", word: "Nguyen" });
  assert.deepEqual(args("how do you say Omnex"), { op: "how", word: "Omnex" });
});

test("other sentences are not caught", () => {
  for (const t of ["how do you say hello in French", "how do you say sorry to a friend", "say it like a pirate", "say it like you mean it", "say that again", "say it calmer", "say hello", "stop", "what is pronounced differently", "you're wrong", "open settings"])
    assert.equal(pronounceStep(t), null, t);
});

test("risky or empty input is refused politely", () => {
  assert.match(refusal("", "win"), /which word/);
  assert.match(refusal("Nguyen", ""), /how to say/);
  for (const [w, s] of [["yes", "no"], ["delete", "save"], ["Nguyen", "no"], ["the", "thee"], ["x", "ex"], ["Nguyen", "<sigh>"], ["Nguyen", "win 2"], ["a/b", "ab"], ["Nguyen", "w".repeat(200)]])
    assert.match(refusal(w, s), /rather not/, `${w} -> ${s}`);
  assert.equal(refusal("Nguyen", "win"), null);
});

test("'you say it wrong' finds the word in the last reply", () => {
  assert.equal(guessWord("The message is from Nguyen.", "win").word, "Nguyen");
  assert.equal(guessWord("Siobhan wrote to Omnex.", "shivawn").word, null);
  assert.deepEqual(guessWord("Siobhan wrote to Omnex.", "shivawn").choices, ["Siobhan", "Omnex"]);
  assert.equal(guessWord("Kokoro and Whisper are ready.", "kokorro").word, "Kokoro");
});

const list = (start = {}) => {
  const io = { words: { ...start }, saves: 0 };
  io.get = async () => ({ words: { ...io.words } });
  io.save = async (w) => ((io.words = w), io.saves++, { words: w });
  return io;
};

test("learn, replace, hear, forget", async () => {
  const io = list({ omnex: "Omm-necks" });
  assert.match(await runPronounce({ op: "learn", word: "Omnex", say: "om nex" }, io), /I'll say Omnex like “om nex”/);
  assert.deepEqual(io.words, { Omnex: "om nex" });
  assert.deepEqual(knownWords(), io.words);
  assert.match(await runPronounce({ op: "how", word: "omnex" }, io), /I say Omnex like “om nex”/);
  assert.match(await runPronounce({ op: "how", word: "Nguyen" }, io), /like this: Nguyen/);
  assert.match(await runPronounce({ op: "forget", word: "omnex" }, io), /Forgotten/);
  assert.deepEqual(io.words, {});
  assert.match(await runPronounce({ op: "forget", word: "omnex" }, io), /no special way/);
  assert.equal(io.saves, 2);
});

test("a fix uses the reply just read; an old or unclear one asks", async () => {
  const io = list();
  speakableText("A note from Nguyen is waiting.", 600);
  assert.match(await runPronounce({ op: "fix", say: "win" }, io), /I'll say Nguyen/);
  assert.match(await runPronounce({ op: "fix", say: "win" }, io, lastRead, lastRead.at + 10 * 60_000), /Which word/);
  assert.equal(io.saves, 1);
  assert.match(await runPronounce({ op: "learn", word: "yes", say: "no" }, io), /rather not/);
  assert.equal(io.saves, 1);
  assert.match(await runPronounce({ op: "learn", word: "Nguyen", say: "win" }, { get: async () => Promise.reject(new Error("x")) }), /couldn't reach/);
});

test("installed, the phrases beat the older rules", () => {
  installPronounceCommands();
  installPronounceCommands();
  assert.equal(matchCommand("pronounce Nguyen like win")?.action, "pronounce");
  assert.equal(matchCommand("forget how to say Nguyen")?.action, "pronounce");
});
