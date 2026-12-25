// N205 Omnex as a tool for other AIs: the Connections card's lines and the Pi extension.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { blankProgram, claudeCommand, hiddenProjects, programLine, requestLine, serverLine } from "../../src/lib/mcpServer.ts";
import piExtension, { call, isLocal, readConfig, TOOLS } from "../../src-tauri/src/code/acp_files/pi/omnex-tools.ts";

const projects = [
  { id: "work", name: "Work", offlineOnly: false },
  { id: "med", name: "Medical", offlineOnly: true },
];
const now = Date.parse("2026-12-24T12:00:00Z");
const prog = (over = {}) => ({ id: "p1", name: "Pi", cloud: true, projects: [], notes: false, library: true, tasks: false, write: false, createdAt: 0, lastUsedAt: 0, ...over });

test("a new program reads only the library and counts as cloud AI", () => {
  assert.deepEqual(blankProgram(), { name: "", cloud: true, projects: [], notes: false, library: true, tasks: false, write: false });
});

test("the Claude Code line adds Omnex with the key as a header, for every folder", () => {
  assert.equal(
    claudeCommand("http://127.0.0.1:20140/mcp", "omx_abc"),
    'claude mcp add --scope user --transport http omnex http://127.0.0.1:20140/mcp --header "Authorization: Bearer omx_abc"',
  );
});

test("offline-only projects are called out as hidden from cloud programs", () => {
  assert.deepEqual(hiddenProjects({ cloud: true, projects: ["work", "med"] }, projects), ["Medical"]);
  assert.deepEqual(hiddenProjects({ cloud: false, projects: ["work", "med"] }, projects), []);
  assert.equal(programLine(prog({ projects: ["work", "med"], notes: true }), projects, now), "Reads notes, library, 1 project · cloud AI · not used yet");
  assert.equal(programLine(prog({ cloud: false, projects: ["work", "med"], write: true, lastUsedAt: now - 2 * 3600_000 }), projects, now), "Reads library, 2 projects · home AI only · may ask to add notes · used 2h ago");
  assert.equal(programLine(prog({ library: false }), projects, now), "Reads nothing yet · cloud AI · not used yet");
});

test("status and Inbox lines are plain", () => {
  assert.equal(serverLine({ enabled: false, running: false, url: "" }), "Off. Programs can't reach Omnex.");
  assert.equal(serverLine({ enabled: true, running: true, url: "http://127.0.0.1:20140/mcp" }), "Running at http://127.0.0.1:20140/mcp (this PC only).");
  assert.match(serverLine({ enabled: true, running: false, url: "x" }), /not running/);
  assert.equal(requestLine({ client: "Pi", summary: "Add a note: Paint" }), "Pi: Add a note: Paint");
});

test("the Pi extension finds Omnex from variables or its file, and only ever talks to this PC", () => {
  assert.deepEqual(readConfig({ OMNEX_MCP_URL: "http://127.0.0.1:1/mcp", OMNEX_MCP_KEY: "k" }, "/h", () => { throw new Error("unused"); }), { url: "http://127.0.0.1:1/mcp", key: "k" });
  assert.equal(readConfig({}, "/h", () => { throw new Error("ENOENT"); }), undefined, "not set up: no tools");
  assert.equal(readConfig({}, "/h", () => JSON.stringify({ url: "http://127.0.0.1:20140/mcp", key: "" })), undefined, "no key: no tools");
  // path.join uses the OS separator, so compare with forward slashes.
  const seen = [];
  const read = (p) => { seen.push(p); return JSON.stringify({ url: "http://127.0.0.1:20140/mcp", key: "omx_1" }); };
  assert.deepEqual(readConfig({}, "/h", read), { url: "http://127.0.0.1:20140/mcp", key: "omx_1" });
  assert.match(seen[0].replace(/\\/g, "/"), /\/h\/\.pi\/agent\/omnex\.json$/);
  assert.equal(isLocal("http://127.0.0.1:20140/mcp"), true);
  assert.equal(isLocal("http://localhost:20140/mcp"), true);
  assert.equal(isLocal("https://evil.example/mcp"), false);
  assert.equal(isLocal("http://192.168.1.5:20140/mcp"), false);
  assert.equal(isLocal("not a url"), false);
});

test("the Pi extension registers Omnex's tools and calls Omnex with the program key", async () => {
  const sent = [];
  const fetchFn = async (url, init) => {
    sent.push({ url, init: { ...init, body: JSON.parse(init.body) } });
    const b = JSON.parse(init.body);
    if (b.params.name === "read_note" && b.params.arguments.id === "gone") return new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: { content: [{ type: "text", text: "No note with that id." }], isError: true } }));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: { content: [{ type: "text", text: "# Kitchen paint\n\nSage Green\n\nLink: http://127.0.0.1:20140/open/note/n1" }], isError: false } }));
  };
  const cfg = { url: "http://127.0.0.1:20140/mcp", key: "omx_1" };
  const r = await call(cfg, "tools/call", { name: "read_note", arguments: { id: "n1" } }, fetchFn);
  assert.match(r.content[0].text, /Sage Green/);
  assert.equal(sent[0].url, cfg.url);
  assert.equal(sent[0].init.headers.authorization, "Bearer omx_1");
  assert.equal(sent[0].init.body.method, "tools/call");
  // A refusal comes back as Omnex's own words.
  const refuse = async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Wrong or missing key." } }), { status: 401 });
  await assert.rejects(call(cfg, "tools/list", {}, refuse), /Wrong or missing key/);

  // Registration: every tool gets an omnex_ name; a tool error throws so Pi shows it as an error.
  const registered = [];
  const oldEnv = { ...process.env };
  const oldFetch = globalThis.fetch;
  process.env.OMNEX_MCP_URL = cfg.url;
  process.env.OMNEX_MCP_KEY = cfg.key;
  globalThis.fetch = fetchFn;
  try {
    piExtension({ registerTool: (t) => registered.push(t) });
    assert.deepEqual(registered.map((t) => t.name), TOOLS.map((t) => `omnex_${t.name}`));
    const read = registered.find((t) => t.name === "omnex_read_note");
    const out = await read.execute("call-1", { id: "n1" });
    assert.match(out.content[0].text, /open\/note\/n1/);
    await assert.rejects(read.execute("call-2", { id: "gone" }), /No note with that id/);
    // Pointed anywhere but this PC: nothing is registered, so the key can't leak.
    process.env.OMNEX_MCP_URL = "https://evil.example/mcp";
    const none = [];
    piExtension({ registerTool: (t) => none.push(t) });
    assert.equal(none.length, 0);
  } finally {
    process.env = oldEnv;
    globalThis.fetch = oldFetch;
  }
});
