// 5.6.11: live tokens and context for the Claude and ChatGPT accounts in use, refreshed every second
// from the session logs Claude Code and Codex write on this computer (live_usage.rs).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { onAiAccountSwitched } from "../lib/accountSwitch";
import { ago, USAGE_PUSH } from "./PlanUsage";

export interface Tokens { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number; total: number }
export interface LiveSession {
  id: string; model: string | null; project: string | null; contextUsed: number; contextWindow: number | null;
  sessionTokens: number; lastTurn: Tokens; turns: number; updatedAt: number;
}
export interface LiveUsage {
  /** accountId null = this computer's own sign-in; label = the saved account's name; active = the account in use (5.7.1: every account with logs is listed, the one in use first). */
  providerId: string; accountId: string | null; label?: string | null; active?: boolean; available: boolean; note: string | null;
  today: Tokens; turnsToday: number; sessionsToday: number; modelsToday: [string, number][];
  lastMinute: number; perMinute: number[]; lastActivity: number | null; streaming: boolean;
  current: LiveSession | null; asOf: number;
  modelTokens?: [string, Tokens][];
}

const listeners = new Set<(v: LiveUsage[]) => void>();
let last: LiveUsage[] = [];
let timer: number | null = null;
let busy = false;
let offSwitch: (() => void) | null = null;
let lastPush = 0;
let pushHooked = false;
function hookPush() {
  if (pushHooked) return;
  pushHooked = true;
  void listen<{ live: LiveUsage[] }>(USAGE_PUSH, (e) => {
    lastPush = Date.now();
    if (!e.payload.live?.length) return;
    last = e.payload.live;
    listeners.forEach((f) => f(last));
  });
}
async function fetchLive() {
  if (busy) return;
  busy = true;
  try {
    last = await invoke<LiveUsage[]>("live_usage");
    listeners.forEach((f) => f(last));
  } catch {
    /* keep the last reading */
  } finally {
    busy = false;
  }
}
/** Shared; refreshed every second while anything shows it (paused while Omnex is hidden). */
export function useLiveUsage(): LiveUsage[] {
  const [v, setV] = useState<LiveUsage[]>(last);
  useEffect(() => {
    listeners.add(setV);
    if (!last.length) void fetchLive();
    hookPush();
    if (timer === null) timer = window.setInterval(() => { if (!document.hidden && Date.now() - lastPush > 3_000) void fetchLive(); }, 1_000);
    if (!offSwitch) offSwitch = onAiAccountSwitched(() => void fetchLive());
    return () => {
      listeners.delete(setV);
      if (!listeners.size) {
        if (timer !== null) { window.clearInterval(timer); timer = null; }
        offSwitch?.(); offSwitch = null;
      }
    };
  }, []);
  return v;
}

/** The account in use for this AI (falls back to the first reading for older backends). */
export const liveFor = (all: LiveUsage[], providerId: string) => all.find((l) => l.providerId === providerId && l.active !== false) ?? all.find((l) => l.providerId === providerId);
/** "This computer's sign-in" or the saved account's name. */
export const accountName = (l: LiveUsage) => l.label || (l.accountId ? "Saved account" : "This computer's sign-in");
export const liveKey = (l: LiveUsage) => `${l.providerId}/${l.accountId ?? "default"}`;
export const brandOf = (providerId: string) => (providerId === "claude-cli" ? "Claude" : "ChatGPT");
export const toolOf = (providerId: string) => (providerId === "claude-cli" ? "Claude Code" : "Codex");

/** 1234 → "1.2k", 3400000 → "3.4M". */
export function fmtTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 2 : 1)}M`;
  return `${(n / 1_000_000_000).toFixed(2)}B`;
}
export const contextPct = (s: LiveSession | null) => (s && s.contextWindow ? Math.min(100, (s.contextUsed / s.contextWindow) * 100) : null);
const tone = (p: number) => (p >= 90 ? "bad" : p >= 70 ? "warn" : "ok");

/** One compact line for the menu: tokens today, context in use, and a pulsing dot while the AI is writing. */
export function LiveLine(props: { live: LiveUsage | undefined }) {
  const l = props.live;
  if (!l || !l.available) return null;
  const c = contextPct(l.current);
  return (
    <span className="live-line" title={`${toolOf(l.providerId)}: ${l.today.total.toLocaleString()} tokens today in ${l.turnsToday} replies${l.current ? `; context ${l.current.contextUsed.toLocaleString()} of ${l.current.contextWindow?.toLocaleString() ?? "?"}` : ""}`}>
      <i className={"live-dot" + (l.streaming ? " on" : "")} aria-hidden />
      <span>{fmtTokens(l.today.total)} today</span>
      {c !== null && <span>· ctx {Math.round(c)}%</span>}
      {l.lastMinute > 0 && <span className="live-rate">· {fmtTokens(l.lastMinute)}/min</span>}
    </span>
  );
}

function Spark(props: { values: number[] }) {
  const max = Math.max(1, ...props.values);
  return (
    <div className="live-spark" aria-label="Tokens per minute, last 30 minutes">
      {props.values.map((v, i) => <i key={i} style={{ height: `${Math.max(v > 0 ? 8 : 2, (v / max) * 100)}%` }} />)}
    </div>
  );
}

/** Context bar + session numbers for one AI (chat side panel and Usage page). */
export function LiveBlock(props: { live: LiveUsage; detailed?: boolean }) {
  const l = props.live;
  const s = l.current;
  const c = contextPct(s);
  if (!l.available) return <p className="muted small">{l.note}</p>;
  return (
    <div className="live-block">
      <div className="row small live-head">
        <i className={"live-dot" + (l.streaming ? " on" : "")} aria-hidden />
        <strong className="grow">{l.streaming ? `${toolOf(l.providerId)} is working…` : `${toolOf(l.providerId)}${l.lastActivity ? ` · active ${ago(l.lastActivity)}` : " · no activity today"}`}</strong>
        {s?.model && <span className="muted">{s.model}</span>}
      </div>
      {s && (
        <>
          <div className="row small"><span className="grow">Context{s.project ? ` · ${s.project}` : ""}</span><strong className={c !== null ? `tone-${tone(c)}` : ""}>{fmtTokens(s.contextUsed)}{s.contextWindow ? ` of ${fmtTokens(s.contextWindow)}` : ""}</strong></div>
          <div className="plan-meter" aria-label={`Context ${c !== null ? Math.round(c) : "?"}% used`}><i className={c !== null ? tone(c) : "ok"} style={{ width: `${c ?? 0}%` }} /></div>
        </>
      )}
      <div className="live-stats">
        <span><b>{fmtTokens(l.today.total)}</b><small>tokens today</small></span>
        <span><b>{fmtTokens(l.lastMinute)}</b><small>last minute</small></span>
        <span><b>{s ? fmtTokens(s.sessionTokens) : "0"}</b><small>this session</small></span>
        <span><b>{l.turnsToday}</b><small>replies today</small></span>
      </div>
      {props.detailed && (
        <>
          <Spark values={l.perMinute} />
          <div className="live-split small muted">
            <span>Input {fmtTokens(l.today.input)}</span>
            <span>Output {fmtTokens(l.today.output)}</span>
            <span>Cache read {fmtTokens(l.today.cacheRead)}</span>
            {l.today.input + l.today.cacheRead + l.today.cacheWrite > 0 && <span title="Share of input served from the prompt cache (cheaper and faster)">Cache hit {Math.round((l.today.cacheRead / (l.today.input + l.today.cacheRead + l.today.cacheWrite)) * 100)}%</span>}
            {l.today.cacheWrite > 0 && <span>Cache write {fmtTokens(l.today.cacheWrite)}</span>}
            {l.today.reasoning > 0 && <span>Reasoning {fmtTokens(l.today.reasoning)}</span>}
            <span>{l.sessionsToday} session{l.sessionsToday === 1 ? "" : "s"} today</span>
          </div>
          {l.modelsToday.length > 0 && (
            <div className="live-models small">
              {l.modelsToday.slice(0, 4).map(([m, n]) => <span key={m} className="chip">{m} · {fmtTokens(n)}</span>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** "Live tokens & context" card on Usage & Stats. */
export function LiveUsageCard() {
  const live = useLiveUsage();
  if (!live.length) return null;
  return (
    <div className="card plan-card live-card">
      <div className="row"><h3 className="grow">Live tokens & context</h3><span className="muted small">updates every second</span></div>
      <p className="muted small">What your Claude and ChatGPT accounts are doing right now, read from Claude Code's and Codex's logs on this computer (nothing leaves it): context in use, tokens per minute and today's totals for each account, counted under the account that did the work.</p>
      <div className="plan-grid">
        {live.map((l) => (
          <div key={liveKey(l)} className="plan-col">
            <strong>{brandOf(l.providerId)} ({toolOf(l.providerId)}) · {accountName(l)}{l.active !== false && live.filter((x) => x.providerId === l.providerId).length > 1 ? <span className="badge" style={{ marginLeft: 6 }}>in use</span> : null}</strong>
            <LiveBlock live={l} detailed />
          </div>
        ))}
      </div>
    </div>
  );
}
