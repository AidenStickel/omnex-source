// Argus JARVIS brain, Task 5: long-term memory: keep, find, forget, and pick useful facts out of what was said.
// Run: node --test tests/ui/brainMemory.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addMemory, encodeMemories, extractFacts, forgetMemory, memoryExt, parseMemories, relevant } from "../../src/lib/argus/brain/memory.ts";

test("keep, replace the same subject, find by words, forget 'that'", () => {
  let l = addMemory([], "The owner's favorite color is green", 1, "pref");
  l = addMemory(l, "The owner's game project is RovePlay", 2, "project");
  l = addMemory(l, "The owner's favorite color is blue", 3, "pref");
  assert.equal(l.length, 2, "the newer favorite color replaces the old one");
  assert.deepEqual(relevant("what's my favorite color", l), ["The owner's favorite color is blue"]);
  assert.deepEqual(relevant("open my game", l, [{ key: "editor", value: "VS Code", at: 0 }]), ["The owner's game project is RovePlay"]);
  assert.deepEqual(relevant("which editor do I use", l, [{ key: "editor", value: "VS Code", at: 0 }]), ["The owner's editor is VS Code"], "voice control's facts count too");
  const f = forgetMemory(l, "forget that".replace("forget ", ""));
  assert.equal(f.removed.text, "The owner's favorite color is blue", "'that' = the newest");
  assert.equal(forgetMemory(l, "my game project").removed.text, "The owner's game project is RovePlay");
  assert.equal(forgetMemory(l, "zebras").removed, null);
  assert.deepEqual(parseMemories(encodeMemories(l)), l);
  assert.deepEqual(parseMemories("not json"), []);
});

test("useful facts are picked out of what the owner says; questions and chatter are not", () => {
  assert.deepEqual(extractFacts("my favorite color is green"), [{ text: "The owner's favorite color is green", kind: "pref" }]);
  assert.deepEqual(extractFacts("Argus, my sister's name is Maya"), [{ text: "The owner's sister is Maya", kind: "person" }]);
  assert.deepEqual(extractFacts("Maya is my sister"), [{ text: "The owner's sister is Maya", kind: "person" }]);
  assert.deepEqual(extractFacts("I'm working on a horror game in Godot"), [{ text: "The owner is working on a horror game in Godot", kind: "project" }]);
  assert.deepEqual(extractFacts("I really like my coffee black."), [{ text: "The owner likes their coffee black", kind: "pref" }]);
  assert.deepEqual(extractFacts("I usually game after 9"), [{ text: "The owner usually game after 9", kind: "habit" }]);
  assert.deepEqual(extractFacts("what's my favorite color?"), []);
  assert.deepEqual(extractFacts("open spotify"), []);
  assert.deepEqual(extractFacts("do you like pizza"), []);
});

test("remember, recall and forget as abilities (and forgetting a voice-control fact)", async () => {
  let saved = [];
  const forgotten = [];
  const ext = memoryExt({ load: async () => saved, save: async (l) => void (saved = l), facts: () => [{ key: "city", value: "Austin", at: 0 }], forgetFact: (w) => (forgotten.push(w), /city/.test(w) ? "city" : ""), now: () => 5 });
  assert.ok((await ext.remember({ fact: "The owner's dog is called Rex" })).ok);
  assert.equal(saved.length, 1);
  assert.match((await ext.recall({ query: "what's my dog called" })).say, /Rex/);
  assert.match((await ext.recall({ query: "what city do i live in" })).say, /Austin/);
  assert.match((await ext.recall({ query: "spaceships" })).say, /Nothing kept/);
  assert.match((await ext.forget({ what: "that" })).say, /Forgotten: The owner's dog/);
  assert.equal(saved.length, 0);
  assert.match((await ext.forget({ what: "my city" })).say, /Forgotten: city/);
  assert.equal((await ext.remember({ fact: "x" })).ok, false);
});
