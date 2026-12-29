// N198 Tool kits and critics: the screen's rules. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CRITICS, criticsAllowed, criticNote, tokenLine, toolLine, archiveLine, missingParts, kitSummary } from "../../src/lib/kits.ts";

const tool = (over = {}) => ({ name: "context7", about: "Current docs", tokens: 700, present: true, page: "", sharedWith: [], ...over });

test("three critics from the starter kit: bug hunter, security, plain-language reader", () => {
  assert.deepEqual(CRITICS.map(c => c.id), ["bug-hunter", "security", "plain-reader"]);
  assert.deepEqual(CRITICS.map(c => c.name), ["Bug hunter", "Security", "Plain-language reader"]);
});

test("a critic runs only after the checks pass", () => {
  assert.equal(criticsAllowed("pass"), true);
  for (const s of ["fail", "running", "timeout", "weakened", "needsOk", "none", "", undefined, null]) assert.equal(criticsAllowed(s), false, String(s));
  assert.equal(criticNote("pass"), "");
  assert.match(criticNote("fail"), /after the check passes/);
});

test("the kit's total token cost is shown with its parts", () => {
  assert.equal(tokenLine({ prompt: 140, tools: 700, skills: 0, total: 840 }), "About 840 tokens (prompt 140, tools 700, skills 0)");
  assert.equal(tokenLine({ prompt: 1200, tools: 1400, skills: 900, total: 3500 }), "About 3,500 tokens (prompt 1,200, tools 1,400, skills 900)");
});

test("a kit with a missing tool still turns on and says how to add the tool", () => {
  assert.equal(toolLine(tool()), "Ready");
  assert.equal(toolLine(tool({ present: false })), "Missing. Press Add to set it up for Claude Code and Codex.");
  assert.equal(toolLine(tool({ name: "library", present: false, page: "library" })), "Missing. Set it up on the Library page.");
  const status = {
    tools: [tool({ present: false }), tool({ name: "library", present: true })],
    skills: [{ name: "x", about: "", tokens: 10, present: false }],
    archives: [{ name: "devdocs_en_rust", title: "Rust docs", present: false }, { name: "b", title: "B", present: true }],
  };
  assert.deepEqual(missingParts(status), { tools: 1, skills: 1, archives: 1 });
  assert.equal(archiveLine(status.archives[0]), "Not downloaded yet");
  assert.equal(archiveLine(status.archives[1]), "On this PC");
});

test("two kits with the same tool: one tool, and the screen names the other kit", () => {
  const shared = tool({ sharedWith: [{ kit: "Websites and games", project: "Game jam" }] });
  assert.equal(toolLine(shared), "Ready. Also used by Websites and games in “Game jam”.");
  const two = tool({ present: false, sharedWith: [{ kit: "A", project: "P1" }, { kit: "B", project: "P2" }] });
  assert.equal(toolLine(two), "Missing. Press Add to set it up for Claude Code and Codex. Also used by A in “P1” and B in “P2”.");
});

test("the summary names what's ready and what's left", () => {
  assert.equal(kitSummary({ tools: [tool()], skills: [], archives: [] }), "Everything this kit needs is ready.");
  assert.equal(kitSummary({ tools: [tool({ present: false })], skills: [], archives: [{ name: "a", title: "A", present: false }, { name: "b", title: "B", present: false }] }),
    "On. Still to add: 1 tool, 2 Library archives.");
});
