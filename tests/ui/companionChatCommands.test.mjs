// Companion Part 1d: saved prompts run as /commands (/standup, /fixbuild). Built-in chat commands keep their names.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, encodePrompts, expandSlash, parsePrompts, RESERVED, savePrompt, slashMatches, STARTER_PROMPTS } from "../../src/lib/companion/chat/prompts.ts";

test("the starter set has /standup and /fixbuild; /fixbuild goes to a Code session", () => {
  const list = parsePrompts("");
  assert.deepEqual(list, STARTER_PROMPTS);
  assert.ok(list.some((p) => p.name === "standup"));
  assert.match(expandSlash("/fixbuild", list).text, /^@code /);
});

test("expanding: {input} takes the words after the command, else they go on a new line", () => {
  const list = [{ name: "explain", text: "Explain simply:\n{input}" }, { name: "standup", text: "Write my standup." }];
  assert.deepEqual(expandSlash("/explain monads", list), { name: "explain", text: "Explain simply:\nmonads" });
  assert.deepEqual(expandSlash("/standup focus on Omnex", list), { name: "standup", text: "Write my standup.\nfocus on Omnex" });
  assert.deepEqual(expandSlash("/STANDUP", list), { name: "standup", text: "Write my standup." });
  assert.equal(expandSlash("/unknown thing", list), null);
  assert.equal(expandSlash("standup", list), null);
  assert.equal(expandSlash("/web cats", [{ name: "web", text: "x" }]), null, "built-ins keep their meaning");
});

test("saving, removing and reading prompts", () => {
  let list = savePrompt([], "/Daily-Plan!", "Plan my day.");
  assert.deepEqual(list, [{ name: "daily-plan", text: "Plan my day." }]);
  list = savePrompt(list, "daily-plan", "Plan my whole day.");
  assert.equal(list.length, 1);
  assert.equal(list[0].text, "Plan my whole day.");
  assert.equal(savePrompt(list, "x", "too short"), null);
  assert.equal(savePrompt(list, "image", "taken"), null);
  assert.equal(savePrompt(list, "ok-name", "   "), null);
  for (const r of ["web", "deep", "image", "code", "new", "translate"]) assert.ok(RESERVED.includes(r));
  const raw = encodePrompts(list);
  assert.deepEqual(parsePrompts(raw), list);
  assert.deepEqual(parsePrompts("not json"), STARTER_PROMPTS);
  assert.deepEqual(parsePrompts('[{"name":"a","text":"x"},{"name":"good","text":"y"}]'), [{ name: "good", text: "y" }]);
  assert.equal(cleanName("  /Hello World "), "helloworld");
});

test("suggestions while typing /", () => {
  const list = [{ name: "standup", text: "a" }, { name: "summary-day", text: "b" }, { name: "fixbuild", text: "c" }];
  assert.deepEqual(slashMatches("/s", list).map((p) => p.name), ["standup", "summary-day"]);
  assert.equal(slashMatches("/", list).length, 3);
  assert.deepEqual(slashMatches("/s more", list), []);
});
