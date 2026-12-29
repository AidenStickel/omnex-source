// N182 Any coding agent (ACP): names and picker options for Pi, OpenCode, Gemini CLI.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { acpName, agentOptions, isAcp, rememberAcp } from "../../src/lib/acp.ts";

const list = {
  agents: [
    { id: "acp:pi", name: "Pi", installed: true, note: "Pi has no approval step of its own." },
    { id: "acp:opencode", name: "OpenCode", installed: false, install: "npm install -g opencode-ai" },
  ],
  file: "C:/data/code/acp-agents.json",
};

test("ACP agents are told apart from Claude Code and Codex", () => {
  assert.equal(isAcp("acp:pi"), true);
  for (const a of ["claude", "codex", "", null, undefined]) assert.equal(isAcp(a), false);
});

test("labels use the list's names, else the id with a capital", () => {
  assert.equal(acpName("acp:goose"), "Goose");
  rememberAcp(list);
  assert.equal(acpName("acp:pi"), "Pi");
  assert.equal(acpName("acp:opencode"), "OpenCode");
  assert.equal(acpName("acp:"), "Agent");
});

test("the picker lists Claude Code, Codex, then ACP agents with plain install hints", () => {
  const o = agentOptions({ claude: true, codex: false }, list);
  assert.deepEqual(o.map((x) => x.id), ["claude", "codex", "acp:pi", "acp:opencode"]);
  assert.equal(o[1].desc, "Not installed");
  assert.equal(o[2].label, "Pi");
  assert.equal(o[3].desc, "Not installed · npm install -g opencode-ai");
  // An older PC (no ACP list in its snapshot) still shows the two built-in agents.
  assert.equal(agentOptions(undefined, undefined).length, 2);
});
