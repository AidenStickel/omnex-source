// 5.6.9 (N51): live plan usage for Claude (asked live, like Claude Code's /usage) and ChatGPT (Codex's
// saved readings): 5-hour and weekly bars with exact reset times, shown like the real apps.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { aiColor } from "../lib/aiColors";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { onAiAccountSwitched } from "../lib/accountSwitch";

export interface PlanWindow { kind: string; label: string; percent: number; resetsAt: number | null; severity: string }
export interface PlanUsage {
  providerId: string; label: string; source: "live" | "files" | "unavailable"; plan: string | null;
  windows: PlanWindow[]; extra: { used: number; limit: number; percent: number; currency: string } | null;
  asOf: number | null; note: string | null;
}

const listeners = new Set<(v: PlanUsage[]) => void>();
let last: PlanUsage[] = [];
let timer: number | null = null;
let busy = false;
let offSwitch: (() => void) | null = null;
/** 5.7 (N76): the backend pushes plan and live usage every second; polling is only the fallback. */
export const USAGE_PUSH = "omnex://usage-live";
let lastPush = 0;
let pushHooked = false;
function hookPush() {
  if (pushHooked) return;
  pushHooked = true;
  void listen<{ plans: PlanUsage[] }>(USAGE_PUSH, (e) => {
    lastPush = Date.now();
    if (!e.payload.plans?.length) return;
    last = e.payload.plans;
    listeners.forEach((f) => f(last));
  });
}
async function fetchPlans(force = false) {
  if (busy && !force) return; // the last check is still running
  busy = true;
  try {
    last = await invoke<PlanUsage[]>("plan_usage", { force });
    listeners.forEach((f) => f(last));
  } catch {
    /* keep the last reading */
  } finally {
    busy = false;
  }
}
/** 5.6.11: shared and refreshed every second while anything shows plan usage (paused while Omnex is hidden).
 * Codex is read fresh each time; Claude returns its last live reading between Anthropic checks (5–15 s). */
export function usePlanUsage(): [PlanUsage[], () => void] {
  const [v, setV] = useState<PlanUsage[]>(last);
  useEffect(() => {
    listeners.add(setV);
    if (!last.length) void fetchPlans();
    hookPush();
    if (timer === null) timer = window.setInterval(() => { if (!document.hidden && Date.now() - lastPush > 3_000) void fetchPlans(); }, 1_000);
    // Switching accounts anywhere shows the new account's usage at once.
    if (!offSwitch) offSwitch = onAiAccountSwitched(() => void fetchPlans(true));
    return () => {
      listeners.delete(setV);
      if (!listeners.size) {
        if (timer !== null) { window.clearInterval(timer); timer = null; }
        offSwitch?.(); offSwitch = null;
      }
    };
  }, []);
  return [v, useCallback(() => void fetchPlans(true), [])];
}

export function resetText(ms: number | null): string {
  if (!ms) return "";
  const d = ms - Date.now();
  if (d <= 0) return "resets any moment";
  // Round up to whole minutes first, so 1 h 59.5 min reads "2h 0m", never "1h 60m".
  const mins = Math.ceil(d / 60_000), h = Math.floor(mins / 60), m = mins % 60;
  if (d < 24 * 3_600_000) return `resets in ${h > 0 ? `${h}h ${m}m` : `${m}m`}`;
  return `resets ${new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
}
export const ago = (ms: number) => {
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const tone = (s: string, p: number) => (s === "critical" || p >= 100 ? "bad" : s === "warning" || p >= 80 ? "warn" : "ok");
/** The window that matters most right now: the fullest one. */
export const tightest = (u: PlanUsage | undefined) => (u?.windows.length ? [...u.windows].sort((a, b) => b.percent - a.percent)[0] : undefined);

/** 5.7 (N70): where a number came from and how old it is; it fades when older than twice its refresh time. */
export function Fresh(props: { at: number | null | undefined; every: number; label: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1_000); return () => window.clearInterval(t); }, []);
  if (!props.at) return <span className="fresh waiting">{props.label} · waiting for a first reading</span>;
  const age = Date.now() - props.at;
  const state = age <= props.every * 2 + 2_000 ? "live" : "stale";
  return (
    <span className={`fresh ${state}`} title={`${props.label}. Updated ${new Date(props.at).toLocaleTimeString()}.`}>
      <i aria-hidden />{props.label} · {ago(props.at)}
    </span>
  );
}

export function PlanBars(props: { usage: PlanUsage; compact?: boolean; below?: (w: PlanWindow) => ReactNode }) {
  const u = props.usage;
  return (
    <div className={"plan-bars" + (props.compact ? " compact" : "")}>
      {u.windows.map((w) => (
        <div key={w.kind} className="plan-win">
          <div className="row small"><span className="grow">{w.label}</span><strong className={`tone-${tone(w.severity, w.percent)}`}>{Math.round(w.percent)}% used</strong></div>
          <div className="plan-meter" aria-label={`${w.label}: ${Math.round(w.percent)}% used`}><i className={tone(w.severity, w.percent)} style={{ width: `${Math.min(100, Math.max(w.percent > 0 ? 2 : 0, w.percent))}%` }} /></div>
          {w.resetsAt && !props.compact && <div className="muted small">{resetText(w.resetsAt)}</div>}
          {!props.compact && props.below?.(w)}
        </div>
      ))}
      {u.extra && (
        <div className="plan-win">
          <div className="row small"><span className="grow">Extra usage this month</span><strong>{u.extra.currency === "USD" ? "$" : ""}{u.extra.used.toFixed(2)} of {u.extra.currency === "USD" ? "$" : ""}{u.extra.limit.toFixed(0)}</strong></div>
          <div className="plan-meter"><i className={tone("", u.extra.percent)} style={{ width: `${Math.min(100, u.extra.percent)}%` }} /></div>
        </div>
      )}
      {!props.compact && (
        <p className="muted small plan-src">
          {u.source === "live" ? <Fresh at={u.asOf} every={15_000} label="Live from Anthropic" /> : u.source === "files" ? <Fresh at={u.asOf} every={3_600_000} label="From Codex logs (updates when you use Codex)" /> : ""}
          {u.plan ? ` · ${u.plan[0].toUpperCase()}${u.plan.slice(1)} plan` : ""}
        </p>
      )}
      {u.note && <p className="small tone-warn plan-note">{u.note}</p>}
    </div>
  );
}

/** The "Your plans" card on Usage & Stats. */
export function PlanUsageCard(props: { below?: (u: PlanUsage, w: PlanWindow) => ReactNode } = {}) {
  const [plans, refresh] = usePlanUsage();
  if (!plans.length) return null;
  return (
    <div className="card plan-card">
      <div className="row"><h3 className="grow">Your plans</h3><button className="btn btn-sm btn-ghost" onClick={refresh} title="Check again now">↻ Refresh</button></div>
      <p className="muted small">How much of your Claude and ChatGPT plans you've used, the same numbers the real apps show. A window at 100% counts down to its exact reset, and queued tasks wait for it.</p>
      <div className="plan-grid">
        {plans.map((u) => (
          <div key={u.providerId} className="plan-col" style={{ ["--ai" as string]: aiColor(u.providerId) }}>
            <strong>{u.label}</strong>
            <PlanBars usage={u} below={props.below ? (w) => props.below!(u, w) : undefined} />
          </div>
        ))}
      </div>
    </div>
  );
}
