// N182 test helper: a tiny ACP agent (JSON-RPC over stdin/stdout) that stands in for Pi in cargo tests.
// On a prompt it asks permission to write hello.txt in its folder, writes it only when allowed, and
// finishes the turn. FAKE_ACP_DIE=1 makes it crash in the middle of its answer.
// Run by src-tauri/src/code/acp.rs tests with `node fake-agent.mjs`; it never touches the network.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const update = (sessionId, u) => send({ method: "session/update", params: { sessionId, update: u } });
const chunk = (sessionId, text) => update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });

let prompt = null; // { id, sessionId }
const PERMISSION_ID = 100;

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false }, authMethods: [] } });
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "fake-1" } });
  if (m.method === "session/cancel") {
    if (prompt) send({ id: prompt.id, result: { stopReason: "cancelled" } });
    prompt = null;
    return;
  }
  if (m.method === "session/prompt") {
    const sessionId = m.params.sessionId;
    prompt = { id: m.id, sessionId };
    chunk(sessionId, "I'll write hello.txt.");
    if (process.env.FAKE_ACP_DIE === "1") {
      chunk(sessionId, " Halfway");
      process.stderr.write("fake agent crashed\n");
      setTimeout(() => process.exit(3), 50);
      return;
    }
    const path = join(process.cwd(), "hello.txt");
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: "call_1", title: "write hello.txt", kind: "edit", status: "pending", locations: [{ path }], rawInput: { path: "hello.txt" } });
    send({
      id: PERMISSION_ID,
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall: { toolCallId: "call_1", title: "Edit hello.txt?", kind: "edit", rawInput: { path: "hello.txt" } },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "reject", name: "Reject", kind: "reject_once" },
        ],
      },
    });
    return;
  }
  // The answer to the permission request.
  if (m.id === PERMISSION_ID && m.result && prompt) {
    const { sessionId } = prompt;
    const o = m.result.outcome;
    if (o.outcome === "selected" && o.optionId === "allow") {
      const path = join(process.cwd(), "hello.txt");
      writeFileSync(path, "hi from the fake agent\n");
      update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "call_1", status: "completed", content: [{ type: "diff", path, oldText: null, newText: "hi from the fake agent\n" }] });
      chunk(sessionId, "Wrote hello.txt.");
    } else {
      update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "call_1", status: "failed", rawOutput: "Not allowed" });
      if (o.outcome === "cancelled") return; // session/cancel ends the turn
      chunk(sessionId, "OK, I left it alone.");
    }
    update(sessionId, { sessionUpdate: "usage_update", used: 1200, size: 100000, cost: { amount: 0.01, currency: "USD" } });
    send({ id: prompt.id, result: { stopReason: "end_turn" } });
    prompt = null;
  }
});
