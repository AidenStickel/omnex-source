// Voice control: wake phrase matching, transcript cleanup, fuzzy lookup and spoken confirm replies.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestMatch, cleanTranscript, confirmReply, matchWake, normalize, similarity } from "../../src/lib/voice/text.ts";

test("normalize lowercases, drops punctuation and accents, collapses spaces", () => {
  assert.equal(normalize("  Hey, OMNEX!!  Open   Settings. "), "hey omnex open settings");
  assert.equal(normalize("Café — naïve’s"), "cafe naives");
  assert.equal(normalize("What's new?"), "whats new");
});

test("cleanTranscript removes whisper markers like [BLANK_AUDIO] and (music)", () => {
  assert.equal(cleanTranscript("[BLANK_AUDIO]"), "");
  assert.equal(cleanTranscript(" (music) Hey Omnex [noise] "), "Hey Omnex");
});

test("similarity is 1 for equal strings and lower for different ones", () => {
  assert.equal(similarity("omnex", "omnex"), 1);
  assert.ok(similarity("omnex", "omnix") >= 0.8);
  assert.ok(similarity("omnex", "banana") < 0.5);
});

test("wake phrase matches regardless of case and punctuation", () => {
  for (const t of ["Hey Omnex.", "hey omnex", "HEY, OMNEX!", "Hey Omnex?"]) {
    const m = matchWake(t, "Hey Omnex");
    assert.ok(m.matched, t);
    assert.equal(m.rest, "", t);
  }
});

test("wake phrase tolerates common mishearings", () => {
  for (const t of ["Hey Omnix", "Hey omni x", "Hey on next", "Hey, Omnex,"]) assert.ok(matchWake(t, "Hey Omnex").matched, t);
});

test("the words after the wake phrase are returned as the command, with their original casing", () => {
  const m = matchWake("Hey Omnex, open Settings please.", "Hey Omnex");
  assert.ok(m.matched);
  assert.equal(m.rest, "open Settings please.");
  assert.equal(matchWake("Jarvis, new chat", "Jarvis").rest, "new chat");
});

test("a custom wake word works, and the name alone at the start counts", () => {
  assert.ok(matchWake("Jarvis", "Jarvis").matched);
  assert.ok(matchWake("jarvis open notes", "Jarvis").matched);
  assert.ok(matchWake("Omnex, open notes", "Hey Omnex").matched);
  assert.equal(matchWake("Omnex, open notes", "Hey Omnex").rest, "open notes");
});

test("unrelated speech does not wake Omnex", () => {
  for (const t of ["hey", "hello there", "open settings", "I was talking about the next one", "", "[BLANK_AUDIO]", "hey there how are you"]) {
    assert.ok(!matchWake(t, "Hey Omnex").matched, t);
  }
  assert.ok(!matchWake("service is down", "Jarvis").matched);
  // The name far into a sentence is ordinary talk, not a wake-up.
  assert.ok(!matchWake("we should really ask someone about omnex later", "Hey Omnex").matched);
});

test("an empty or greeting-only wake phrase never matches everything", () => {
  assert.ok(!matchWake("open settings", "").matched);
  assert.ok(!matchWake("hey", "hey").matched || matchWake("hey", "hey").rest === "");
});

test("bestMatch finds the closest title and ignores weak matches", () => {
  const chats = [{ t: "Tax return 2026" }, { t: "Budget plan" }, { t: "Omnex voice control ideas" }];
  assert.equal(bestMatch(chats, (c) => c.t, "budget")?.t, "Budget plan");
  assert.equal(bestMatch(chats, (c) => c.t, "voice control")?.t, "Omnex voice control ideas");
  assert.equal(bestMatch(chats, (c) => c.t, "taxes")?.t, "Tax return 2026");
  assert.equal(bestMatch(chats, (c) => c.t, "zebra migration"), null);
});

test("confirm replies: yes, no, or unclear", () => {
  for (const t of ["confirm", "Yes.", "yes please", "do it", "go ahead", "Confirm!", "yep", "okay do it"]) assert.equal(confirmReply(t), "yes", t);
  for (const t of ["cancel", "no", "No thanks", "stop", "never mind", "don't"]) assert.equal(confirmReply(t), "no", t);
  for (const t of ["maybe", "what?", "open settings", ""]) assert.equal(confirmReply(t), null, t);
});
