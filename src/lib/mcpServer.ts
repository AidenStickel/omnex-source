// N205: Omnex as a tool for other AIs. Plain helpers for the Connections card and the Inbox
// (src-tauri/src/mcp_server.rs). No AI here.

export interface ToolProgram {
  id: string;
  name: string;
  cloud: boolean;
  projects: string[];
  notes: boolean;
  library: boolean;
  tasks: boolean;
  write: boolean;
  createdAt: number;
  lastUsedAt: number;
}

export interface ToolServerStatus { enabled: boolean; running: boolean; port: number; url: string; clients: ToolProgram[] }

export interface ToolRequest { id: string; clientId: string; client: string; action: string; summary: string; detail: unknown; at: number; state: string; result: string | null }

export interface ProjectLite { id: string; name: string; offlineOnly: boolean }

/** A new program reads only the offline library until you tick more (and uses cloud AI: the safe guess). */
export function blankProgram(): Omit<ToolProgram, "id" | "createdAt" | "lastUsedAt"> {
  return { name: "", cloud: true, projects: [], notes: false, library: true, tasks: false, write: false };
}

/** The line that adds Omnex to Claude Code (user scope, so every folder sees it). */
export function claudeCommand(url: string, key: string): string {
  return `claude mcp add --scope user --transport http omnex ${url} --header "Authorization: Bearer ${key}"`;
}

/** Listed projects this program still can't see: offline-only ones, when it uses cloud AI. */
export function hiddenProjects(p: Pick<ToolProgram, "cloud" | "projects">, all: ProjectLite[]): string[] {
  if (!p.cloud) return [];
  return all.filter((x) => x.offlineOnly && p.projects.includes(x.id)).map((x) => x.name);
}

function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** One plain line: what it reads, where its AI runs, whether it may ask to write, when it last called. */
export function programLine(p: ToolProgram, all: ProjectLite[], now = Date.now()): string {
  const reads: string[] = [];
  if (p.notes) reads.push("notes");
  if (p.library) reads.push("library");
  if (p.tasks) reads.push("tasks");
  const hidden = new Set(all.filter((x) => p.cloud && x.offlineOnly).map((x) => x.id));
  const visible = p.projects.filter((id) => all.some((x) => x.id === id) && !hidden.has(id)).length;
  if (visible) reads.push(`${visible} project${visible === 1 ? "" : "s"}`);
  const parts = [reads.length ? `Reads ${reads.join(", ")}` : "Reads nothing yet", p.cloud ? "cloud AI" : "home AI only"];
  if (p.write) parts.push("may ask to add notes");
  parts.push(p.lastUsedAt ? `used ${ago(p.lastUsedAt, now)}` : "not used yet");
  return parts.join(" · ");
}

/** The server's status line. */
export function serverLine(s: Pick<ToolServerStatus, "enabled" | "running" | "url">): string {
  if (!s.enabled) return "Off. Programs can't reach Omnex.";
  if (!s.running) return "On, but not running. Check that the port is free.";
  return `Running at ${s.url} (this PC only).`;
}

/** Inbox card line for a write request. */
export function requestLine(r: Pick<ToolRequest, "client" | "summary">): string {
  return `${r.client}: ${r.summary}`;
}
