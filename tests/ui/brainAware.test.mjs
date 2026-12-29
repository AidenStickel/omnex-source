// Argus brain part 2, Task 6: awareness (clipboard, selection, recent files, the light screen summary).
// Run: node --test tests/ui/brainAware.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { awareNote, awareOps, clipLine, glanceDue, glanceLine } from "../../src/lib/argus/brain/aware.ts";
import { brainNote, brainSystem } from "../../src/lib/argus/brain/persona.ts";

const g = { title: "Inbox (3) - Gmail - Google Chrome", exe: "chrome.exe", names: ["Compose", "Inbox", "Search mail", "Starred"], at: 1000 };

test("the screen summary is one short line, and goes stale", () => {
  assert.match(glanceLine(g, 2000), /^chrome: “Inbox \(3\)/);
  assert.match(glanceLine(g, 2000), /showing Compose, Inbox, Search mail, Starred$/);
  assert.equal(glanceLine(g, 60_000), "", "older than 30 s is left out");
  assert.equal(glanceLine(null, 0), "");
  assert.match(glanceLine({ ...g, uac: true }, 2000), /permission prompt/);
  assert.ok(glanceDue(null, "x", 0));
  assert.ok(glanceDue(g, "Other title", 2000));
  assert.ok(!glanceDue(g, g.title, 2000));
  assert.ok(glanceDue(g, g.title, 40_000));
});

test("the clipboard goes in as a short snippet, never a secret", () => {
  assert.equal(clipLine("  hello\n world  "), "Clipboard: “hello world”");
  assert.equal(clipLine("sk-abcdefghijklmnopqrstuvwxyz123456"), "");
  assert.equal(clipLine("my password is hunter2"), "");
  assert.equal(clipLine("4111 1111 1111 1111"), "");
  assert.ok(clipLine("x".repeat(500)).length < 140);
  assert.equal(awareNote(g, "hello", 2000), "Screen now: chrome: “Inbox (3) - Gmail - Google Chrome”, showing Compose, Inbox, Search mail, Starred.\nClipboard: “hello”");
});

test("awareness goes in the note next to the words, never the system prompt", () => {
  const base = { persona: "argus", address: "sir", realWorld: "checkout", fast: true, clock: "8 PM", screen: "Screen now: Notepad." };
  assert.equal(brainSystem({ ...base, split: true }), brainSystem({ ...base, screen: "Screen now: Chrome.", split: true }));
  assert.match(brainNote(base), /Screen now: Notepad\./);
});

test("clipboard, selection and recent files abilities", async () => {
  const ops = awareOps({ clipboard: async () => "copied words", selection: async () => "picked text", recent: async () => ["a.pdf", "b.docx"] });
  assert.match((await ops.read_clipboard()).say, /copied words/);
  assert.match((await ops.selected_text()).say, /picked text/);
  assert.match((await ops.recent_files()).say, /a\.pdf; b\.docx/);
  const secret = awareOps({ clipboard: async () => "password: hunter2", selection: async () => { throw new Error("Nothing is selected."); }, recent: async () => [] });
  assert.equal((await secret.read_clipboard()).ok, false);
  assert.equal((await secret.selected_text()).say, "Nothing is selected.");
  assert.equal((await secret.recent_files()).ok, false);
});
