// Companion Part 1b voice commands: every group's phrasings match (with or without the character's name or its
// own name), natural wordings go through the meaning ladder's synonyms, commands that would change an existing
// meaning only count while the companion is on, and the answers a game, the tour or an offer waits for.
// Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forms, matchCommand } from "../../src/lib/voice/commands.ts";
import { CATALOG, compilePhrase } from "../../src/lib/voice/catalog.ts";
import "../../src/lib/voice/v3/teachActions.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { COMPANION_1B, withoutName } from "../../src/lib/voice/companionCommands1b.ts";
import { rewriteSynonyms } from "../../src/lib/voice/v3/synonyms.ts";
import { live, resetLive } from "../../src/lib/companion/live.ts";

installCompanion({ "companion.on": "1" });
beforeEach(() => {
  resetLive();
  live.on = true;
});

const op = (t) => {
  const s = matchCommand(t);
  return s?.action === "companion" ? [s.args.op, s.args.arg ?? ""] : s ? [s.action, s.args.duration ?? s.args.op ?? ""] : null;
};

test("the table loads after start-up, once, before the Chat group", () => {
  const n = CATALOG.length;
  installCompanion({ "companion.on": "1" });
  assert.equal(CATALOG.length, n, "installing twice adds nothing");
  const first = CATALOG.findIndex((e) => e.group === "Companion");
  const chat = CATALOG.findIndex((e) => e.group === "Chat");
  assert.ok(first > 0 && first < chat);
  assert.ok(COMPANION_1B.length >= 55);
});

test("every Part 1b example matches its own entry", () => {
  for (const e of COMPANION_1B) {
    assert.ok(matchCommand(e.example), `no match: ${e.example}`);
    assert.ok(e.phrases.some((p) => compilePhrase(p).test(forms(e.example).n)), `not its own pattern: ${e.example}`);
  }
});

test("each group, with or without the name", () => {
  const cases = {
    // fun
    "tell me a joke": ["joke", ""], "bot tell me a joke": ["joke", ""], "make me laugh": ["joke", ""], "tell me a fun fact": ["fact", ""],
    "how are you feeling": ["feel", ""], "robot how are you doing": ["feel", ""], "do a trick": ["trick", ""], "high five": ["highfive", ""],
    "play rock paper scissors": ["game", "rps"], "guess my number": ["game", "guess"], "play catch": ["game", "catch"], "play fetch": ["game", "fetch"],
    // attention
    "look at me": ["look", ""], "watch this": ["watch", ""], "be quiet for an hour": ["mute", "60"], "mute yourself for 15 minutes": ["mute", "15"],
    "talk louder": ["louder", ""], "speak softer": ["softer", ""],
    "you talk too much": ["hush", ""], "stay quiet": ["hush", ""], "quiet mode": ["hush", ""], "bot youre talking too much": ["hush", ""],
    "you can talk again": ["talkagain", ""], "talk normally": ["talkagain", ""], "quiet mode off": ["talkagain", ""], "unmute yourself": ["talkagain", ""],
    // timers
    "remind me at 5 pm to stretch": ["remindat", "5 pm|stretch"], "remind me to call mom at 6 30 pm": ["remindat", "6 30 pm|call mom"],
    "hold a timer for 10 minutes": ["timer", "10 minutes"], "start a focus timer": ["pomodoro", "start"], "stop the focus timer": ["pomodoro", "stop"],
    "tell me when the download finishes": ["watchfor", "the download"],
    // modes
    "focus mode": ["mode", "focus"], "turn on party mode": ["mode", "party"], "night mode": ["mode", "night"], "gaming mode": ["mode", "game"],
    "stop focus mode": ["mode", "off"], "back to normal": ["mode", "off"], "party mode off": ["mode", "off"],
    // personality
    "be calmer": ["calmer", ""], "be more playful": ["playful", ""], "talk less": ["talkless", ""], "talk more": ["talkmore", ""],
    "call me sam": ["callme", "sam"], "your name is pip": ["rename", "pip"],
    // pet care
    "good job": ["goodjob", ""], "bad companion": ["bad", ""], "come say hi": ["sayhi", ""],
    // chat
    "chat with me": ["chat", ""], "lets chat": ["chat", ""], "remember that i like green tea": ["remember", "i like green tea"], "what do you remember about me": ["recall", ""],
    // Omnex
    "switch your brain to faster": ["brain", "faster"], "change your brain to a bigger one": ["brain", "smarter"], "hows my pc": ["pc", ""], "whats downloading": ["downloads", ""],
    "pause my downloads": ["pausedl", ""], "improve yourself": ["voice_teach", "train"],
    // media
    "play music and dance": ["musicdance", ""], "rate this song 4 stars": ["rate", "4"], "i love this song": ["rate", ""],
    // info
    "whats on my calendar": ["calendar", ""], "whats the weather": ["weather", ""], "whats in the news": ["news", ""], "find out about axolotls": ["lookup", "axolotls"],
    // routines
    "good morning": ["morning", ""], "good night": ["night", ""], "im back": ["back", ""], "im leaving": ["leaving", ""],
    // capture
    "note this": ["notethis", ""], "summarize this page": ["summarize", ""], "copy that": ["copy_last_answer", ""],
    // what's new
    "whats new": ["whatsnew", ""], "bot whats new": ["whatsnew", ""], "what was new in 5.11": ["whatsnew", "5.11.0"],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
});

test("phrases that had a meaning keep it while the companion is off", () => {
  live.on = false;
  assert.equal(matchCommand("copy that").action, "press_keys");
  assert.equal(matchCommand("good morning").action, "greet");
  assert.equal(matchCommand("whats new").action, "open_page");
  assert.notEqual(matchCommand("good job")?.action, "companion");
  // Its own commands still work (they open it).
  assert.deepEqual(op("tell me a joke"), ["joke", ""]);
});

test("existing commands keep working", () => {
  assert.equal(matchCommand("pause the music").action, "media");
  assert.equal(matchCommand("take a screenshot").action, "screenshot");
  assert.equal(matchCommand("set a timer for 5 minutes").action, "timer");
  assert.equal(matchCommand("stop").action, "stop");
  assert.equal(matchCommand("what time is it").action, "tell_time");
});

test("its own name works as a prefix, and the built-in names are taken off", () => {
  live.name = "pip";
  assert.deepEqual(op("pip tell me a joke"), ["joke", ""]);
  assert.deepEqual(op("hey pip come here"), ["come", ""]);
  assert.equal(withoutName("bot remind me at 5 to x"), "remind me at 5 to x");
  assert.equal(withoutName("crt bot whats new"), "whats new");
  installCompanion({ "companion.on": "1", "companion.name": "Pip" });
  assert.equal(live.name, "pip");
});

test("a game waits for its answers; stop ends it", () => {
  live.game = { kind: "rps" };
  assert.deepEqual(op("rock"), ["rps", "rock"]);
  assert.deepEqual(op("i pick scissors"), ["rps", "scissors"]);
  assert.deepEqual(op("robot paper"), ["rps", "paper"]);
  assert.deepEqual(op("i quit"), ["gameend", ""]);
  live.game = { kind: "guess", secret: 40, tries: 0 };
  assert.deepEqual(op("is it fifty"), ["guess", "50"]);
  assert.deepEqual(op("42"), ["guess", "42"]);
  assert.deepEqual(op("i give up"), ["guess", "giveup"]);
  live.game = null;
  assert.notDeepEqual(op("rock"), ["rps", "rock"], "no game, no move");
});

test("the tour's moves and the offer's yes / no only while they wait", () => {
  live.tour = true;
  for (const [said, move] of [["next", "next"], ["go back", "back"], ["skip", "skip"], ["later", "later"], ["tell me more", "more"], ["say that again", "repeat"]]) assert.deepEqual(op(said), ["tour", move], said);
  live.tour = false;
  assert.notDeepEqual(op("tell me more"), ["tour", "more"]);
  live.offerUntil = Date.now() + 60000;
  assert.deepEqual(op("yes please"), ["offeryes", ""]);
  assert.deepEqual(op("not now"), ["offerno", ""]);
  live.offerUntil = Date.now() - 1;
  assert.notDeepEqual(op("yes"), ["offeryes", ""]);
});

test("chat ends with bye; forget that undoes the last memory", () => {
  live.chat = true;
  assert.deepEqual(op("bye"), ["chatend", ""]);
  live.chat = false;
  assert.equal(matchCommand("bye").action, "voice_sleep", "bye outside a chat stops listening, as before");
  live.lastMemory = { id: "m1", text: "x", at: Date.now() };
  assert.deepEqual(op("forget that"), ["forgetmem", ""]);
  live.lastMemory = null;
  assert.equal(matchCommand("forget that").action, "voice_teach", "otherwise it unlearns, as before");
});

test("teach: when I say X, do Y saves a custom command for anything Omnex knows", () => {
  const s = matchCommand("when I say party time, dance");
  assert.equal(s.action, "macro_create");
  assert.equal(s.args.phrase, "party time");
  assert.equal(s.args.commands, "dance");
  assert.equal(matchCommand("when I say work mode, open notepad").action, "macro_create");
  assert.notEqual(matchCommand("when I say blorp, florp the zorp")?.action, "macro_create");
});

test("natural wordings reach the commands through the synonyms (meaning ladder)", () => {
  const cases = { "i need a laugh": "tell me a joke", "say something funny": "tell me a joke", "tell me something interesting": "tell me a fun fact", "you okay": "how are you feeling", "im off to bed": "good night", "i want to concentrate": "focus mode", "party time": "party mode", "wanna play": "play a game", "i want to talk": "lets chat" };
  for (const [said, to] of Object.entries(cases)) {
    assert.equal(rewriteSynonyms(said), to, said);
    assert.ok(matchCommand(to), to);
  }
});
