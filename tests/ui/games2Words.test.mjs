// Companion games Part 5, word and trivia (spec docs/superpowers/specs/2026-12-26-camera.md, "Part 5"): fuzzy answer
// checking, the built-in question bank and trivia picking, wiki and project questions, guess the song, hangman, word
// chain, riddles and 20 questions both ways. Everything works offline with no AI model. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { lev, matches, norm, numberIn, pickChoice } from "../../src/lib/camera/games/fuzzy.ts";
import { BANK, TOPICS, checkAnswer, choicesFor, levelFor, parseBank, pickQuestions, projectQuestions, scoreFor, wikiQuestion } from "../../src/lib/camera/games/trivia.ts";
import { RIDDLES } from "../../src/lib/camera/games/bank/riddles.ts";
import { WORDS } from "../../src/lib/camera/games/bank/words.ts";
import { SONGS } from "../../src/lib/camera/games/bank/songs.ts";
import { Hangman, letterFrom, RiddleRound, WordChain, pickWord } from "../../src/lib/camera/games/words.ts";
import { lyricQuestion, songMatches } from "../../src/lib/camera/games/song.ts";
import { THINGS, BotAsks, BotThinks, parseYesNo } from "../../src/lib/camera/games/twenty.ts";

const seq = (...v) => {
  let i = 0;
  return () => v[i++ % v.length];
};
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test("fuzzy: normalizing, numbers, typos, fillers and alternates", () => {
  assert.equal(norm("  The Café, & Bar! "), "the cafe and bar");
  assert.equal(numberIn("twenty one"), 21);
  assert.equal(numberIn("it's 42"), 42);
  assert.equal(numberIn("one hundred and five"), 105);
  assert.equal(numberIn("seven"), 7);
  assert.equal(numberIn("banana"), null);
  assert.equal(lev("kitten", "sitting"), 3);
  assert.ok(matches("Paris", "Paris"));
  assert.ok(matches("i think it's paris", "Paris"));
  assert.ok(matches("pariss", "Paris"), "one typo is fine");
  assert.ok(!matches("london", "Paris"));
  assert.ok(matches("the pacific", "Pacific Ocean/Pacific"));
  assert.ok(matches("da vinci", "Leonardo da Vinci/da Vinci"));
  assert.ok(matches("21", "twenty-one"));
  assert.ok(matches("twenty one", "21"));
  assert.ok(!matches("cat", "car"), "short words must be exact");
  assert.ok(!matches("", "Paris"));
  assert.ok(!matches("paris london rome madrid berlin vienna", "Paris"), "a list of guesses doesn't count");
});

test("fuzzy: picking a choice by letter, position, number or words", () => {
  const ch = ["Venus", "Mars", "Jupiter", "Saturn"];
  assert.equal(pickChoice("b", ch), 1);
  assert.equal(pickChoice("option c", ch), 2);
  assert.equal(pickChoice("the second one", ch), 1);
  assert.equal(pickChoice("number four", ch), 3);
  assert.equal(pickChoice("jupiter", ch), 2);
  assert.equal(pickChoice("is it mars", ch), 1);
  assert.equal(pickChoice("pluto", ch), -1);
});

test("the built-in bank: a few hundred questions over the topics, riddles, words and songs", () => {
  assert.ok(BANK.length >= 300, `only ${BANK.length} questions`);
  const topics = new Set(BANK.map((q) => q.topic));
  assert.ok(topics.size >= 6, `only ${topics.size} topics`);
  for (const t of TOPICS) if (t.id !== "all" && t.id !== "wiki" && t.id !== "projects") assert.ok(BANK.some((q) => q.topic === t.id), `no ${t.id} questions`);
  const texts = new Set();
  for (const q of BANK) {
    assert.ok(q.q.endsWith("?"), q.q);
    assert.equal(q.wrong.length, 3, q.q);
    assert.ok([1, 2, 3].includes(q.level), q.q);
    assert.ok(!q.wrong.some((w) => checkAnswer(q, w)), `a wrong answer counts as right: ${q.q}`);
    assert.ok(!texts.has(q.q), `duplicate: ${q.q}`);
    texts.add(q.q);
  }
  for (const lvl of [1, 2, 3]) assert.ok(BANK.filter((q) => q.level === lvl).length >= 50, `level ${lvl}`);
  assert.ok(RIDDLES.length >= 40, `only ${RIDDLES.length} riddles`);
  assert.ok(WORDS.length >= 200, `only ${WORDS.length} words`);
  assert.ok(WORDS.every((w) => /^[a-z]{3,}$/.test(w)), "plain lowercase words");
  assert.ok(SONGS.length >= 20, `only ${SONGS.length} songs`);
  assert.ok(THINGS.length >= 60, `only ${THINGS.length} things`);
});

test("trivia: parsing, picking without repeats, levels, choices and checking", () => {
  const p = parseBank("science", ["2|What planet is known as the Red Planet?|Mars|Venus|Jupiter|Saturn"]);
  assert.deepEqual(p[0], { q: "What planet is known as the Red Planet?", a: "Mars", wrong: ["Venus", "Jupiter", "Saturn"], level: 2, topic: "science" });
  const seen = new Set();
  const a = pickQuestions(BANK, { topic: "geography", level: 1, n: 10, seen, rnd: seeded(3) });
  assert.equal(a.length, 10);
  assert.ok(a.every((q) => q.topic === "geography" && q.level === 1));
  const b = pickQuestions(BANK, { topic: "geography", level: 1, n: 10, seen, rnd: seeded(3) });
  assert.ok(!b.some((q) => a.includes(q)), "seen questions don't come back while others are left");
  const all = pickQuestions(BANK, { topic: "all", level: 0, n: 500, seen: new Set(), rnd: seeded(5) });
  assert.equal(all.length, BANK.length, "asking for more than there are gives them all, once each");
  const few = pickQuestions(p, { topic: "science", level: 3, n: 3, seen: new Set(), rnd: seeded(1) });
  assert.equal(few.length, 1, "relaxes the level when it must");
  const q = p[0];
  const ch = choicesFor(q, seq(0.1, 0.7, 0.3, 0.9));
  assert.equal(ch.length, 4);
  assert.ok(ch.includes("Mars"));
  assert.equal(checkAnswer(q, "mars"), true);
  assert.equal(checkAnswer(q, "venus"), false);
  assert.equal(checkAnswer(q, String.fromCharCode(97 + ch.indexOf("Mars")), ch), true, "a letter picks a choice");
  assert.equal(checkAnswer(q, String.fromCharCode(97 + ch.indexOf("Venus")), ch), false);
  assert.equal(levelFor("easy", 0.9), 1);
  assert.equal(levelFor("hard", 0.1), 3);
  assert.equal(levelFor("adaptive", 0.1), 1);
  assert.equal(levelFor("adaptive", 0.5), 2);
  assert.equal(levelFor("adaptive", 0.9), 3);
  assert.ok(scoreFor(3, 1000, 20000, 0) > scoreFor(1, 1000, 20000, 0), "harder is worth more");
  assert.ok(scoreFor(2, 1000, 20000, 0) > scoreFor(2, 15000, 20000, 0), "faster is worth more");
  assert.ok(scoreFor(2, 1000, 20000, 5) > scoreFor(2, 1000, 20000, 0), "streaks add a bonus");
});

test("trivia from the offline wikis: the article's name is hidden in its own passage", () => {
  const hits = [
    { title: "Mount Etna (Wikipedia)", snippet: "«Mount Etna» is an active stratovolcano on the east coast of Sicily, Italy, between Messina and Catania." },
    { title: "Vesuvius (Wikipedia)", snippet: "Mount Vesuvius is a somma-stratovolcano located on the Gulf of Naples in Campania, Italy." },
    { title: "Stromboli (Wikipedia)", snippet: "Stromboli is a small island in the Tyrrhenian Sea, off the north coast of Sicily, with an active volcano." },
  ];
  const w = wikiQuestion(hits, seq(0), ["Krakatoa", "Fuji"]);
  assert.ok(w);
  assert.equal(w.a, "Mount Etna");
  assert.ok(!/etna/i.test(w.q), "the answer isn't in the question");
  assert.ok(w.q.includes("____"));
  assert.equal(w.wrong.length, 3);
  assert.ok(w.wrong.includes("Vesuvius") && w.wrong.includes("Stromboli"));
  assert.equal(w.topic, "wiki");
  assert.equal(wikiQuestion([], seq(0), []), null);
  assert.equal(wikiQuestion([{ title: "X (W)", snippet: "short" }], seq(0), ["a", "b", "c"]), null, "too little text");
});

test("quizzes about the owner's projects come from the release plan and the project list", () => {
  const rel = [{ id: "5.10", name: "Coding cockpit" }, { id: "5.11", name: "Every AI" }, { id: "5.12", name: "Massive Hotfix Update" }, { id: "5.9", name: "Smart picker" }];
  const proj = [{ name: "Garden", description: "Plans for the vegetable garden" }, { name: "Taxes", description: "" }, { name: "Trip", description: "Our summer road trip" }];
  const qs = projectQuestions(rel, proj, seeded(2));
  assert.ok(qs.length >= 6);
  assert.ok(qs.some((q) => q.a === "5.12" && q.q.includes("Massive Hotfix Update")));
  assert.ok(qs.some((q) => q.a === "Garden" && q.q.includes("vegetable garden")));
  assert.ok(!qs.some((q) => q.a === "Taxes"), "a project without a description isn't asked about");
  for (const q of qs) {
    assert.equal(q.topic, "projects");
    assert.ok(!q.wrong.includes(q.a));
    assert.ok(q.wrong.length >= 1);
  }
});

test("guess the song: a lyric line with the title hidden, and lenient title checks", () => {
  const lrc = "[00:01.00]Intro\n[00:10.00]We sail along the river wide\n[00:15.00]Under the river moon tonight\n[00:20.00]River moon, river moon\n[00:25.00]Hold me close until the light";
  const q = lyricQuestion({ title: "River Moon", artist: "The Pebbles", synced: lrc, plain: null }, seq(0.5));
  assert.ok(q);
  assert.ok(!/river moon/i.test(q.line), "the title isn't in the line");
  assert.equal(q.answer, "River Moon");
  assert.equal(lyricQuestion({ title: "X", artist: "Y", synced: null, plain: null }, seq(0)), null);
  assert.ok(songMatches("river moon", "River Moon (Remastered 2011)", "The Pebbles"));
  assert.ok(songMatches("its river moon by the pebbles", "River Moon - Live", "The Pebbles"));
  assert.ok(songMatches("the pebbles", "River Moon", "The Pebbles", true), "the artist counts when allowed");
  assert.ok(!songMatches("the pebbles", "River Moon", "The Pebbles"));
  assert.ok(!songMatches("sun song", "River Moon", "The Pebbles"));
  for (const s of SONGS) assert.ok(s.title && s.line && !s.line.toLowerCase().includes(s.title.toLowerCase()), s.title);
});

test("hangman: letters by voice, hits, misses, repeats, word guesses, win and lose", () => {
  assert.equal(letterFrom("e"), "e");
  assert.equal(letterFrom("the letter q"), "q");
  assert.equal(letterFrom("echo"), "e", "the radio alphabet");
  assert.equal(letterFrom("is there a t"), "t");
  assert.equal(letterFrom("bee"), "b");
  assert.equal(letterFrom("elephant"), null);
  const h = new Hangman("apple", 6);
  assert.equal(h.masked(), "_ _ _ _ _");
  assert.equal(h.guess("p"), "hit");
  assert.equal(h.masked(), "_ p p _ _");
  assert.equal(h.guess("p"), "repeat");
  assert.equal(h.guess("z"), "miss");
  assert.equal(h.wrong, 1);
  assert.equal(h.guess("orange"), "miss", "a wrong word costs a life");
  assert.equal(h.wrong, 2);
  assert.equal(h.guess("apple"), "win");
  const l = new Hangman("ox", 2);
  l.guess("a");
  assert.equal(l.guess("b"), "lose");
  assert.equal(l.state, "lose");
  const w = pickWord(WORDS, 1, seeded(4));
  assert.ok(w.length >= 3 && w.length <= 6, "easy words are short");
  assert.ok(pickWord(WORDS, 3, seeded(4)).length >= 7, "hard words are long");
});

test("word chain: each word starts with the last letter, no repeats, he can run out", () => {
  const c = new WordChain(["apple", "eagle", "egg", "lemon", "night", "tiger"], false);
  assert.deepEqual(c.play("apple"), { ok: true });
  assert.deepEqual(c.play("apple"), { ok: false, why: "used" });
  assert.deepEqual(c.play("tiger"), { ok: false, why: "letter" });
  assert.equal(c.need(), "e");
  const m = c.botMove(seq(0), 1);
  assert.ok(m === "eagle" || m === "egg");
  assert.equal(c.need(), m.at(-1));
  assert.deepEqual(c.play("xq"), { ok: false, why: "short" });
  const strict = new WordChain(["apple"], true);
  assert.deepEqual(strict.play("zebra"), { ok: false, why: "unknown" });
  const lenient = new WordChain(["apple"], false);
  assert.deepEqual(lenient.play("zebra"), { ok: true }, "any real-looking word when lenient");
  const out = new WordChain(["apple"], false);
  out.play("apple");
  assert.equal(out.botMove(seq(0), 1), null, "no word left: he loses");
  const hard = new WordChain(["tax", "tea", "toe"], false);
  hard.last = "t";
  assert.equal(hard.botMove(seq(0.99), 1), "tax", "hard play ends on a tough letter");
});

test("riddles: guesses, a hint after a miss, giving up, and running out of tries", () => {
  const r = new RiddleRound({ q: "What has keys but can't open locks?", a: "piano/a piano/keyboard", hint: "It makes music." }, 3);
  assert.deepEqual(r.answer("a door"), { result: "wrong", hint: "It makes music." });
  assert.deepEqual(r.answer("is it a piano"), { result: "right" });
  const g = new RiddleRound({ q: "?", a: "echo", hint: "h" }, 3);
  assert.deepEqual(g.answer("hint please"), { result: "hint", hint: "h" });
  assert.deepEqual(g.answer("i give up"), { result: "reveal", answer: "echo" });
  const t = new RiddleRound({ q: "?", a: "echo", hint: "h" }, 2);
  t.answer("x");
  assert.deepEqual(t.answer("y"), { result: "reveal", answer: "echo" });
  for (const x of RIDDLES) assert.ok(x.q.endsWith("?") && x.a && x.hint, x.q);
});

test("20 questions, he thinks of something: questions answered from the table, guesses checked", () => {
  assert.equal(parseYesNo("yes it is"), "yes");
  assert.equal(parseYesNo("nope"), "no");
  assert.equal(parseYesNo("sometimes"), "maybe");
  assert.equal(parseYesNo("i don't know"), "maybe");
  assert.equal(parseYesNo("banana"), null);
  const dog = THINGS.find((t) => t.name === "dog");
  const g = new BotThinks(dog);
  assert.deepEqual(g.ask("is it alive?"), { kind: "answer", answer: "yes" });
  assert.deepEqual(g.ask("is it a plant"), { kind: "answer", answer: "no" });
  assert.deepEqual(g.ask("can you keep it as a pet"), { kind: "answer", answer: "yes" });
  assert.deepEqual(g.ask("does it like jazz"), { kind: "unknown" });
  assert.equal(g.asked, 3, "unknown questions don't count");
  assert.deepEqual(g.ask("is it a cat"), { kind: "wrong" });
  assert.deepEqual(g.ask("is it a dog?"), { kind: "right" });
  const out = new BotThinks(dog, 2);
  out.ask("is it alive");
  assert.deepEqual(out.ask("is it big"), { kind: "over", answer: "dog" });
});

test("20 questions, you think of something: he narrows it down and guesses, and learns what he missed", () => {
  for (const target of ["dog", "banana", "car", "guitar", "moon"]) {
    const thing = THINGS.find((t) => t.name === target);
    assert.ok(thing, target);
    const b = new BotAsks(THINGS);
    let step = b.next();
    let n = 0;
    while (step.kind !== "guess" && step.kind !== "lost" && n++ < 25) step = b.answer(thing.yes.includes(step.attr) ? "yes" : "no");
    assert.equal(step.kind, "guess", `${target}: he should guess`);
    let tries = 0;
    while (step.kind === "guess" && step.name !== target && tries++ < 5) step = b.wrongGuess();
    assert.equal(step.name, target, `${target}: found within 20 questions`);
    assert.ok(b.asked <= 20);
  }
  const b = new BotAsks(THINGS.slice(0, 3), 3);
  let s = b.next();
  while (s.kind === "ask") s = b.answer("maybe");
  while (s.kind === "guess") s = b.wrongGuess();
  assert.equal(s.kind, "lost");
  const learned = b.learn("kazoo");
  assert.equal(learned.name, "kazoo");
  assert.ok(Array.isArray(learned.yes));
});
