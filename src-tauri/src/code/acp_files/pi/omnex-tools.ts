// Omnex as a tool for Pi (N205). Pi has no MCP support of its own, so this extension adds Omnex's
// tools to Pi and calls Omnex's tool server on this PC (src-tauri/src/mcp_server.rs) with your
// program key. Omnex decides what Pi may read; writing only asks, and you press Allow in Omnex.
// Address and key: OMNEX_MCP_URL and OMNEX_MCP_KEY, else ~/.pi/agent/omnex.json ({"url","key"}),
// which Omnex writes when you press "Set up Pi". The key is only ever sent to this PC.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface OmnexConfig { url: string; key: string }

type Env = Record<string, string | undefined>;

export function readConfig(env: Env = process.env, home: string = homedir(), read: (p: string) => string = (p) => readFileSync(p, "utf8")): OmnexConfig | undefined {
  if (env.OMNEX_MCP_URL && env.OMNEX_MCP_KEY) return { url: env.OMNEX_MCP_URL, key: env.OMNEX_MCP_KEY };
  try {
    const v = JSON.parse(read(join(home, ".pi", "agent", "omnex.json")));
    if (typeof v.url === "string" && typeof v.key === "string" && v.key) return { url: v.url, key: v.key };
  } catch {
    // No file: Omnex isn't set up for Pi.
  }
  return undefined;
}

/** Only Omnex on this PC: the key never goes anywhere else. */
export function isLocal(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

interface ToolResult { content: { type: string; text: string }[]; isError?: boolean }

let nextId = 1;

/** One JSON-RPC call to Omnex. Throws with Omnex's own message when it refuses. */
export async function call(cfg: OmnexConfig, method: string, params: unknown, fetchFn: typeof fetch = fetch): Promise<any> {
  const res = await fetchFn(cfg.url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new Error(body?.error?.message ?? `Omnex answered ${res.status}.`);
  return body.result;
}

const str = (description: string) => ({ type: "string", description });

/** Omnex's tools as Pi sees them. Omnex refuses the ones this program may not use. */
export const TOOLS: { name: string; description: string; parameters: Record<string, unknown> }[] = [
  { name: "search", description: "Search the owner's Omnex: notes, offline library and project documents. Each result has a link. When you use a result, quote its words and give its link.", parameters: { type: "object", properties: { query: str("Words to look for."), where: { type: "string", enum: ["all", "notes", "library", "projects"] }, limit: { type: "integer", minimum: 1, maximum: 10 } }, required: ["query"] } },
  { name: "read_note", description: "Read one of the owner's Omnex notes in full, with its link. Quote it and give the link.", parameters: { type: "object", properties: { id: str("The note id from omnex_search.") }, required: ["id"] } },
  { name: "read_library", description: "Read one article from the owner's offline library.", parameters: { type: "object", properties: { file: str("Archive file from omnex_search."), path: str("Article path from omnex_search.") }, required: ["file", "path"] } },
  { name: "list_projects", description: "List the Omnex projects you may read.", parameters: { type: "object", properties: {} } },
  { name: "task_status", description: "Status of the owner's Omnex automation tasks: one by id, or the latest ones.", parameters: { type: "object", properties: { id: str("A task id (optional).") } } },
  { name: "add_note", description: "Ask to add a note in Omnex. The owner presses Allow in Omnex first; check with omnex_request_status.", parameters: { type: "object", properties: { title: str("Title."), body: str("Text.") }, required: ["title", "body"] } },
  { name: "append_note", description: "Ask to add text to the end of an Omnex note. The owner presses Allow in Omnex first.", parameters: { type: "object", properties: { id: str("The note id."), text: str("Text to add.") }, required: ["id", "text"] } },
  { name: "request_status", description: "Whether the owner allowed one of your omnex_add_note or omnex_append_note requests.", parameters: { type: "object", properties: { id: str("The request id.") }, required: ["id"] } },
];

export default function (pi: ExtensionAPI) {
  const cfg = readConfig();
  if (!cfg || !isLocal(cfg.url)) return;
  for (const t of TOOLS) {
    pi.registerTool({
      name: `omnex_${t.name}`,
      label: `Omnex: ${t.name.replace(/_/g, " ")}`,
      description: t.description,
      parameters: t.parameters as any,
      async execute(_toolCallId: string, params: unknown) {
        const r: ToolResult = await call(cfg, "tools/call", { name: t.name, arguments: params ?? {} });
        const text = (r?.content ?? []).map((c) => c.text).join("\n");
        if (r?.isError) throw new Error(text || "Omnex refused.");
        return { content: [{ type: "text" as const, text }], details: {} };
      },
    } as any);
  }
}
