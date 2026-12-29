// 5.10 Coding cockpit: the Code page's environments and agent sessions (Rust: src-tauri/src/code).
// Every action goes through one call; on the server PC the same actions run remotely.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { acpName, isAcp, rememberAcp, type AcpList } from "./acp";
import { boardState, type Proof } from "./proof";
import { HOME_AGENT_TITLE, homeAgentName } from "./homeAi";

export interface EnvVar { key: string; value: string }
export interface Environment {
  id: string;
  name: string;
  folders: string[];
  vars: EnvVar[];
  pinned: boolean;
  source: "omnex" | "claude" | "codex" | "file" | string;
  keepSync: boolean;
  worktrees: boolean;
  runCmd?: string | null;
  testCmd?: string | null;
  /** N183: the check that must pass before Done, and the exact command you approved. */
  checkCmd?: string | null;
  checkOk?: string | null;
  createdAt: number;
  lastUsed: number;
  /** 5.10.1: skills and connectors turned off in this environment. */
  skillsOff?: string[];
  connectorsOff?: string[];
}
export interface Pr {
  number: number; url: string; state: string; draft: boolean; pass: number; fail: number; pending: number;
  autoMerge: boolean; fixes: Record<string, number>; fixing?: string | null; seenComments: number[]; newComments: number; checkedAt: number;
}
export type Status = "queued" | "starting" | "running" | "waiting" | "idle" | "failed" | "stopped" | "limited" | "finished";
export type Mode = "plan" | "ask" | "acceptEdits" | "auto";
export interface Session {
  id: string; envId: string; title: string; /** claude | codex | acp:<id> (N182) */ agent: string; account?: string | null; accountLabel?: string | null;
  model?: string | null; effort: string; mode: Mode; status: Status; cwd: string; repo?: string | null; worktree?: string | null;
  branch?: string | null; base?: string | null; baseBranch?: string | null; shared: boolean; agentSession?: string | null;
  parent?: string | null; handedTo?: string | null; createdAt: number; updatedAt: number; costUsd: number; tokensOut: number;
  contextPct?: number | null; planPct?: number | null; filesChanged: number; adds: number; dels: number; pr?: Pr | null;
  finished?: string | null; error?: string | null; waiting?: string | null; lastText?: string | null; pending: CodeEvent[];
  limit?: string | null; origin?: string | null;
  /** 5.11: the Claude Code / Codex session file followed, and the last activity outside Omnex. */
  extFile?: string | null; extOffset?: number; liveAt?: number | null;
  /** N183: the last check and its output. */
  proof?: Proof | null;
  /** 5.14 (N181): "home" runs on the home AI server; anything else is the Cloud. */
  place?: string | null; homeAi?: { baseUrl: string; model: string; effort: string } | null;
}
/** 5.11: the outside session was written in the last two minutes. */
export const isLiveOutside = (s: Session) => !!s.origin && !!s.liveAt && Date.now() - s.liveAt < 120_000;
export interface CodeEvent {
  t: "user" | "text" | "tool" | "toolResult" | "ask" | "answer" | "result" | "error" | "note" | "limit" | "pr" | "test" | "check";
  at?: number; text?: string; id?: string; name?: string; summary?: string; ok?: boolean; cost?: number | null; ms?: number;
  rid?: string; kind?: "permission" | "plan" | "question"; tool?: string; plan?: string; questions?: Question[]; allow?: boolean;
  todos?: { content: string; status: string; activeForm?: string }[]; url?: string; error?: string | null; reason?: string;
  /** 5.11: happened outside Omnex, in "claude" (Claude Code) or "codex". */
  ext?: string;
  /** N183 "check" events: the check's state. */
  state?: string;
}
export interface Question { question: string; header?: string; multiSelect?: boolean; options: { label: string; description?: string }[] }
export interface Detected { path: string; name: string; from: string; claude: number; codex: number; sessions: number; lastUsed: number }
export interface Account { id: string; label: string; agent: "claude" | "codex"; active: boolean }
export interface Snapshot {
  envs: Environment[]; sessions: Session[]; detected: Detected[]; added: { id: string; name: string; source: string }[];
  accounts: Account[]; agents: { claude: boolean; codex: boolean };
  /** N182: agents from the ACP list (missing on older PCs). */
  acp?: AcpList;
  settings: { notify: "status" | "needs" | "every" | "off"; maxParallel: number; autoAdd: boolean }; device: string;
}
export interface DiffLine { t: " " | "+" | "-" | "\\"; old?: number | null; new?: number | null; s: string }
export interface Hunk { header: string; oldStart: number; oldLines: number; newStart: number; newLines: number; lines: DiffLine[] }
export interface FileDiff { path: string; oldPath?: string | null; status: string; binary: boolean; adds: number; dels: number; hunks: Hunk[] }
export interface ExternalSession { tool: "claude" | "codex"; sessionId: string; title: string; at: number; live?: boolean }

/** "local" = this PC; "server" = the always-on PC (N150). */
export type Host = "local" | "server";

export async function codeCall<T = unknown>(action: Record<string, unknown>, host: Host = "local"): Promise<T> {
  return host === "server" ? invoke<T>("code_remote", { action }) : invoke<T>("code_call", { action });
}

export const CODE_EVENT = "omnex://code";
export const OPEN_CODE_SESSION = "omnex:open-code-session";

export function openCodeSession(id: string) {
  window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "code" }));
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_CODE_SESSION, { detail: id })), 80);
}

export const MODES: { id: Mode; label: string; desc: string }[] = [
  { id: "ask", label: "Ask", desc: "Asks before every edit or command. Prompts reach the Inbox and your phone." },
  { id: "acceptEdits", label: "Accept edits", desc: "Edits files freely; still asks before running commands." },
  { id: "plan", label: "Plan", desc: "Writes a checklist plan you edit and approve before anything changes." },
  { id: "auto", label: "Auto", desc: "No prompts at all. Only inside a worktree; off until you turn it on." },
];
export const modeLabel = (m: string) => MODES.find((x) => x.id === m)?.label ?? "Ask";
/** N182: ACP agents (acp:pi) use the names from the PC's agent list (lib/acp.ts). */
export const agentName = (a: string) => (isAcp(a) ? acpName(a) : a === "codex" ? "Codex" : "Claude Code");
/** The name a session shows: the home model at Home (lib/homeAi.ts homeAgentName), else the agent. */
export const sessionAgent = (s: Pick<Session, "agent" | "place" | "homeAi">) => homeAgentName(s) ?? agentName(s.agent);
/** Hover text for a session's name. */
export const sessionAgentTitle = (s: Pick<Session, "agent" | "place" | "homeAi">) => (homeAgentName(s) ? HOME_AGENT_TITLE : agentName(s.agent));

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

/** Board state for a session: needs you, running, done, failed or idle. N183: a running check counts
 *  as running and a failed one as failed (lib/proof.ts). */
export function stateOf(s: Session): "need" | "run" | "done" | "fail" | "idle" {
  return boardState(s);
}
export const STATE_LABEL: Record<string, string> = { need: "Needs you", run: "Running", done: "Done", fail: "Failed", idle: "Idle" };

export function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}

/** The Code snapshot, kept fresh by events (local) or polling (server PC). */
export function useCodeState(host: Host = "local") {
  const [state, setState] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void codeCall<Snapshot>({ type: "state" }, host)
        .then((s) => { if (alive) { rememberAcp(s.acp); setState(s); setError(null); } })
        .catch((e) => { if (alive) setError(String(e)); });
    const soon = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(load, 150);
    };
    load();
    const un = host === "local" ? listen<{ kind: string }>(CODE_EVENT, (e) => { if (e.payload.kind !== "delta" && e.payload.kind !== "run" && e.payload.kind !== "event") soon(); }) : null;
    const t = window.setInterval(load, host === "local" ? 30_000 : 5_000);
    return () => { alive = false; window.clearInterval(t); if (timer.current) window.clearTimeout(timer.current); void un?.then((f) => f()); };
  }, [host]);
  return { state, error, reload: () => void codeCall<Snapshot>({ type: "state" }, host).then(setState).catch((e) => setError(String(e))) };
}

/** Running / waiting counts for menu badges (cheap: listens for session changes). */
export function useCodeCounts() {
  const [c, setC] = useState({ run: 0, need: 0 });
  useEffect(() => {
    const load = () => void codeCall<Snapshot>({ type: "state" }).then((s) => setC({ run: s.sessions.filter((x) => stateOf(x) === "run").length, need: s.sessions.filter((x) => stateOf(x) === "need").length })).catch(() => {});
    load();
    const un = listen<{ kind: string }>(CODE_EVENT, (e) => { if (e.payload.kind === "session") load(); });
    const t = window.setInterval(load, 60_000);
    return () => { window.clearInterval(t); void un.then((f) => f()); };
  }, []);
  return c;
}

/** A session's log: events plus the live text being written. */
export function useSessionLog(id: string | null, host: Host = "local") {
  const [events, setEvents] = useState<CodeEvent[]>([]);
  const [live, setLive] = useState("");
  const [thinking, setThinking] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const next = useRef(0);
  useEffect(() => {
    setEvents([]); setLive(""); setThinking(0); setSession(null); next.current = 0;
    if (!id) return;
    let alive = true;
    let busy = false;
    const pull = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await codeCall<{ events: CodeEvent[]; next: number; live: string; thinking?: number; session: Session }>({ type: "events", id, after: next.current }, host);
        if (!alive) return;
        const fresh = r.events.slice(Math.max(0, next.current - (r.next - r.events.length)));
        if (fresh.length) setEvents((ev) => [...ev, ...fresh]);
        next.current = Math.max(next.current, r.next);
        setLive(r.live);
        setThinking(r.thinking ?? 0);
        setSession(r.session);
      } catch {
        /* the next event or poll retries */
      } finally {
        busy = false;
      }
    };
    void pull();
    if (host === "server") {
      const t = window.setInterval(() => void pull(), 1500);
      return () => { alive = false; window.clearInterval(t); };
    }
    const un = listen<{ kind: string; id: string; index?: number; event?: CodeEvent; text?: string; chars?: number; session?: Session }>(CODE_EVENT, (e) => {
      const p = e.payload;
      if (p.kind === "session" && p.session?.id === id) setSession(p.session);
      if (p.id !== id) return;
      if (p.kind === "events") void pull(); // 5.11: many at once (history or outside activity)
      if (p.kind === "delta") setLive((l) => l + (p.text ?? ""));
      if (p.kind === "think") setThinking(p.chars ?? 0);
      if (p.kind === "event" && p.event && p.index !== undefined) {
        if (p.index === next.current) {
          next.current = p.index + 1;
          setEvents((ev) => [...ev, p.event!]);
        } else if (p.index > next.current) void pull(); // missed some: catch up from the log
        if (p.event.t === "text") setLive("");
        if (p.event.t === "result") setThinking(0);
      }
    });
    return () => { alive = false; void un.then((f) => f()); };
  }, [id, host]);
  return { events, live, thinking, session };
}
