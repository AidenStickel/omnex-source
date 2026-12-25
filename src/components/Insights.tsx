// 5.7 "Live foundation": the cards that turn Omnex's usage history into answers.
// Pace forecasts (N71), reset calendar (N71), side-by-side accounts (N78), subscription value (N73),
// local AI and GPU (N81), voice credits (N82), alerts (N72), data health and one-click telemetry (N68/N70),
// export (N83) and history charts (dashboard drill-down).
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../lib/api";
import { aiColor, aiName } from "../lib/aiColors";
import { useAiAccounts } from "../pages/AccountsPage";
import { ago, PlanUsageCard, type PlanUsage, type PlanWindow } from "./PlanUsage";
import { fmtTokens } from "./LiveUsage";

// ---------- shared polling ----------

function usePoll<T>(cmd: string, args: Record<string, unknown>, everyMs: number, initial: T): [T, () => void] {
  const [v, setV] = useState<T>(initial);
  const key = JSON.stringify(args);
  useEffect(() => {
    let alive = true;
    const load = () => { if (!document.hidden) invoke<T>(cmd, JSON.parse(key)).then((x) => alive && setV(x)).catch(() => {}); };
    load();
    const t = window.setInterval(load, everyMs);
    return () => { alive = false; window.clearInterval(t); };
  }, [cmd, key, everyMs]);
  return [v, () => void invoke<T>(cmd, JSON.parse(key)).then(setV).catch(() => {})];
}

const when = (ms: number) => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const money = (n: number) => (n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`);
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

// ---------- pace (N71) ----------

export interface Pace { ai: string; account: string; kind: string; percent: number; perHour: number | null; fullAt: number | null; resetsAt: number | null }
export function usePace() { return usePoll<Pace[]>("plan_pace", {}, 5_000, [])[0]; }

export function PaceNote(props: { pace: Pace | undefined }) {
  const p = props.pace;
  if (!p || p.perHour === null) return null;
  if (p.fullAt) return <div className="pace-note warn">↗ {p.perHour.toFixed(1)}%/h · runs out {when(p.fullAt)}{p.resetsAt ? ` (${Math.round((p.resetsAt - p.fullAt) / 3_600_000)} h before reset)` : ""}</div>;
  return <div className="pace-note ok">↗ {p.perHour.toFixed(1)}%/h · on pace to last until it resets</div>;
}

/** "Your plans" with a pace line under each window. */
export function PlansWithPace() {
  const pace = usePace();
  const find = (u: PlanUsage, w: PlanWindow) => pace.find((p) => p.ai === u.providerId && p.kind === w.kind);
  return <PlanUsageCard below={(u, w) => <PaceNote pace={find(u, w)} />} />;
}

// ---------- reset calendar (N71) ----------

interface Reminder { at: number; title: string }

export function ResetCalendar() {
  const [all] = useAiAccounts();
  const [rem, setRem] = useState<Reminder[]>([]);
  useEffect(() => { invoke<Reminder[]>("reset_reminders").then(setRem).catch(() => {}); }, []);
  const items = useMemo(() => {
    const out: { ai: string; account: string; label: string; at: number; percent: number }[] = [];
    for (const a of all ?? []) for (const w of a.usage.windows) if (w.resetsAt && w.resetsAt > Date.now() && w.percent > 0) out.push({ ai: a.providerId, account: a.label, label: w.label, at: w.resetsAt, percent: w.percent });
    return out.sort((x, y) => x.at - y.at).slice(0, 12);
  }, [all]);
  if (!items.length) return null;
  const toggle = (title: string, at: number, on: boolean) => void invoke<Reminder[]>("reset_remind", { at, title, on }).then(setRem).catch(() => {});
  return (
    <div className="card">
      <h3>Reset calendar</h3>
      <p className="muted small">Every upcoming reset across your accounts. Tap the bell to get a notice when one resets.</p>
      <ul className="reset-cal">
        {items.map((i) => {
          const title = `${aiName(i.ai)} · ${i.account}: ${i.label} reset`;
          const on = rem.some((r) => r.at === i.at && r.title === title);
          return (
            <li key={`${i.ai}${i.account}${i.label}${i.at}`} style={{ ["--ai" as string]: aiColor(i.ai) }}>
              <span className="rc-when"><b>{new Date(i.at).toLocaleDateString([], { weekday: "short" })}</b>{new Date(i.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
              <span className="grow"><b>{aiName(i.ai)} · {i.account}</b><small>{i.label} · {Math.round(i.percent)}% used now</small></span>
              <button className={"rc-bell" + (on ? " on" : "")} onClick={() => toggle(title, i.at, !on)} aria-pressed={on} title={on ? "You'll get a notice" : "Remind me when it resets"}>{on ? "🔔" : "🔕"}</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- side-by-side accounts (N78) ----------

export function SideBySideAccounts() {
  const [all] = useAiAccounts();
  const groups = ["claude-cli", "codex-cli"].map((p) => ({ p, list: (all ?? []).filter((a) => a.providerId === p && a.signedIn) })).filter((g) => g.list.length > 1);
  if (!groups.length) return null;
  const headroom = (a: { usage: PlanUsage }) => 100 - Math.max(0, ...a.usage.windows.map((w) => w.percent));
  return (
    <div className="card">
      <h3>Accounts side by side</h3>
      <p className="muted small">Same scales for every account, so the one with the most room is easy to spot.</p>
      {groups.map(({ p, list }) => {
        const best = [...list].sort((x, y) => headroom(y) - headroom(x))[0];
        return (
          <div key={p} className="sbs" style={{ ["--ai" as string]: aiColor(p) }}>
            <div className="sbs-head">{aiName(p)}</div>
            <div className="sbs-cols">
              {list.map((a) => (
                <div key={a.id ?? "default"} className={"sbs-col" + (a === best ? " best" : "") + (a.active ? " active" : "")}>
                  <div className="row small"><b className="grow">{a.label}</b>{a.active && <span className="badge">in use</span>}{a === best && <span className="badge ok">most room</span>}</div>
                  {a.usage.windows.map((w) => (
                    <div key={w.kind} className="sbs-win">
                      <div className="row small"><span className="grow">{w.label}</span><b>{Math.round(w.percent)}%</b></div>
                      <div className="plan-meter"><i className={w.percent >= 100 ? "bad" : w.percent >= 80 ? "warn" : "ok"} style={{ width: `${Math.min(100, w.percent)}%` }} /></div>
                    </div>
                  ))}
                  {!a.usage.windows.length && <p className="muted small">{a.usage.note ?? "No reading yet."}</p>}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- subscription value (N73) ----------

interface ValueRow { ai: string; account: string; model: string; input: number; output: number; cacheRead: number; cacheWrite: number; usd: number | null }

export function ValueCard() {
  const [accounts] = useAiAccounts();
  const acctName = (ai: string, id: string) => (id === "default" ? "This computer" : accounts?.find((a) => a.providerId === ai && a.id === id)?.label ?? id);
  const [month] = usePoll<ValueRow[]>("plan_value", { from: monthStart() }, 30_000, []);
  const [today] = usePoll<ValueRow[]>("plan_value", { from: dayStart() }, 30_000, []);
  const sum = (rows: ValueRow[], ai?: string) => rows.filter((r) => !ai || r.ai === ai).reduce((a, r) => a + (r.usd ?? 0), 0);
  const ais = [...new Set(month.map((r) => r.ai))];
  return (
    <div className="card">
      <h3>Subscription value</h3>
      <p className="muted small">What your Claude and ChatGPT subscription use would have cost at API list prices (cache reads at 10%, cache writes at 125% of the input price). Counted from Claude Code and Codex use since Omnex 5.7 started recording.</p>
      <div className="value-big">
        <span><b>{money(sum(month))}</b><small>this month</small></span>
        <span><b>{money(sum(today))}</b><small>today</small></span>
        {ais.map((ai) => <span key={ai} style={{ ["--ai" as string]: aiColor(ai) }} className="ai-tint"><b>{money(sum(month, ai))}</b><small>{aiName(ai)} this month</small></span>)}
      </div>
      {month.length > 0 && (
        <table className="table compact-table">
          <thead><tr><th>Model</th><th>Account</th><th>Input</th><th>Output</th><th>Cache read</th><th>Value</th></tr></thead>
          <tbody>
            {month.slice(0, 8).map((r) => (
              <tr key={r.ai + r.account + r.model}>
                <td><span className="ai-dot" style={{ background: aiColor(r.ai) }} />{r.model}</td><td>{acctName(r.ai, r.account)}</td>
                <td>{fmtTokens(r.input)}</td><td>{fmtTokens(r.output)}</td><td>{fmtTokens(r.cacheRead)}</td>
                <td>{r.usd === null ? <span className="muted" title="No list price known for this model">?</span> : money(r.usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!month.length && <p className="muted small">Nothing recorded yet this month. Use Claude Code or Codex and it shows up here within seconds.</p>}
    </div>
  );
}

// ---------- local AI and GPU (N81) ----------

interface LocalLive { gpu: { name: string; brand: string; load: number | null; usedMb: number | null; totalMb: number | null; heatC: number | null; powerW: number | null } | null; ollamaRunning: boolean; models: { name: string; sizeVramMb: number; expiresAt: string | null }[]; tokPerS: number | null; asOf: number }

export function LocalAiCard() {
  const [l] = usePoll<LocalLive | null>("local_live", {}, 2_000, null);
  if (!l || (!l.gpu && !l.ollamaRunning)) return null;
  const g = l.gpu;
  return (
    <div className="card" style={{ ["--ai" as string]: aiColor("local") }}>
      <h3>Local AI and GPU</h3>
      <div className="live-stats">
        {g && g.load !== null && <span><b>{Math.round(g.load)}%</b><small>GPU load</small></span>}
        {g && g.usedMb !== null && <span><b>{(g.usedMb / 1024).toFixed(1)}{g.totalMb !== null ? ` / ${(g.totalMb / 1024).toFixed(0)}` : ""} GB</b><small>VRAM</small></span>}
        {g && g.heatC !== null && <span><b>{Math.round(g.heatC)}°C</b><small>temperature{g.powerW ? ` · ${Math.round(g.powerW)} W` : ""}</small></span>}
        {l.tokPerS !== null && <span><b>{l.tokPerS.toFixed(0)} tok/s</b><small>last local answer</small></span>}
      </div>
      {g && g.usedMb !== null && g.totalMb ? <div className="plan-meter" aria-label="VRAM in use"><i className={g.usedMb / g.totalMb > 0.9 ? "warn" : "ok"} style={{ width: `${Math.min(100, (g.usedMb / g.totalMb) * 100)}%` }} /></div> : null}
      <p className="muted small">{g ? g.name : "No graphics card found"} · Ollama {l.ollamaRunning ? `running, ${l.models.length} model${l.models.length === 1 ? "" : "s"} loaded` : "not running"}</p>
      {l.models.length > 0 && <div className="live-models small">{l.models.map((m) => <span key={m.name} className="chip">{m.name} · {(m.sizeVramMb / 1024).toFixed(1)} GB</span>)}</div>}
    </div>
  );
}

// ---------- voice credits (N82) ----------

interface Voice { connected: boolean; tier: string | null; used: number; limit: number; resetsAt: number | null; note: string | null; asOf: number }

export function VoiceCreditsCard() {
  const [v, setV] = useState<Voice | null>(null);
  const [key, setKey] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = (force = false) => void invoke<Voice>("voice_credits", { force }).then(setV).catch(() => {});
  useEffect(() => { load(true); const t = window.setInterval(() => load(), 60_000); return () => window.clearInterval(t); }, []);
  if (!v) return null;
  const pct = v.limit > 0 ? (v.used / v.limit) * 100 : 0;
  return (
    <div className="card" style={{ ["--ai" as string]: aiColor("elevenlabs") }}>
      <h3>Voice credits (ElevenLabs)</h3>
      {v.connected && !v.note ? (
        <>
          <div className="row small"><span className="grow">{v.used.toLocaleString()} of {v.limit.toLocaleString()} characters{v.tier ? ` · ${v.tier}` : ""}</span><b>{Math.round(pct)}%</b></div>
          <div className="plan-meter"><i className={pct >= 100 ? "bad" : pct >= 80 ? "warn" : "ok"} style={{ width: `${Math.min(100, pct)}%` }} /></div>
          {v.resetsAt && <p className="muted small">Resets {new Date(v.resetsAt).toLocaleDateString([], { month: "short", day: "numeric" })} · checked {ago(v.asOf)}</p>}
        </>
      ) : (
        <>
          <p className="muted small">{v.note ?? "Add your ElevenLabs API key to see characters used, your limit and the next reset. It's stored in your system's credential vault."}</p>
          <div className="row">
            <input className="input grow" type="password" placeholder="ElevenLabs API key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="ElevenLabs API key" />
            <button className="btn btn-sm" disabled={!key.trim()} onClick={() => void api.credentialStore("elevenlabs", key.trim()).then(() => { setKey(""); setErr(null); load(true); }).catch((e) => setErr(errorText(e)))}>Save</button>
          </div>
          {err && <p className="small tone-warn">{err}</p>}
        </>
      )}
    </div>
  );
}

// ---------- alerts (N72) ----------

const ALERT_KINDS: [string, string][] = [
  ["pace", "Plan usage steps (with a warning if it will run out before it resets)"],
  ["context", "A session's context is 80% full (at most every 30 minutes)"],
  ["spike", "Unusual usage (3× your usual hour)"],
  ["weekly", "Monday summary of your AI week"],
  ["agent_waiting", "An agent is waiting for you (permission or a question)"],
  ["agent_done", "An agent finished (only while Omnex isn't in front)"],
];

export function AlertsCard() {
  const [s, setS] = useState<Record<string, string>>({});
  useEffect(() => { api.settingsAll().then(setS).catch(() => {}); }, []);
  const set = (k: string, v: string) => { setS((x) => ({ ...x, [k]: v })); void api.settingsSet(k, v); };
  return (
    <div className="card">
      <h3>Smart alerts</h3>
      <p className="muted small">Alerts always land in your Inbox. During quiet hours they don't pop up.</p>
      {ALERT_KINDS.map(([k, label]) => (
        <label key={k} className="row toggle"><input type="checkbox" checked={s[`alerts.${k}`] !== "0"} onChange={(e) => set(`alerts.${k}`, e.target.checked ? "1" : "0")} />{label}</label>
      ))}
      <label className="row">Usage notices every <select className="input" style={{ width: 90 }} value={s["alerts.usageStep"] ?? "15"} onChange={(e) => set("alerts.usageStep", e.target.value)} aria-label="Usage notice step">{["10", "15", "20", "25"].map((v) => <option key={v} value={v}>{v}%</option>)}</select><span className="muted small">used, per plan window</span></label>
      <label className="row">Quiet hours <input className="input" style={{ width: 90 }} placeholder="22-7" value={s["alerts.quiet"] ?? ""} onChange={(e) => set("alerts.quiet", e.target.value.replace(/[^0-9-]/g, ""))} aria-label="Quiet hours, for example 22-7" /><span className="muted small">e.g. 22-7 (10 PM to 7 AM)</span></label>
    </div>
  );
}

// ---------- data health + telemetry connect (N68/N70) ----------

interface Source { id: string; label: string; ai: string; lastOk: number | null; lastReading: number | null; readings: number; lastError: string | null; errorAt: number | null; expectedMs: number; detail: string | null; status: string }
interface Telemetry { port: number | null; claudeConnected: number; claudeTotal: number; codexConnected: number; codexTotal: number; notes: string[] }

export function TelemetryConnect() {
  const [t, setT] = useState<Telemetry | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { invoke<Telemetry>("telemetry_status").then(setT).catch(() => {}); }, []);
  const go = (target: string, on: boolean) => {
    setBusy(true); setMsg(null);
    invoke<Telemetry>("telemetry_connect", { target, on })
      .then((x) => { setT(x); setMsg(x.notes.length ? x.notes.join(" ") : on ? "Connected. New Claude Code and Codex sessions report to Omnex live (restart any that are open)." : "Disconnected. Omnex removed only what it added; backups are next to each file."); })
      .catch((e) => setMsg(errorText(e)))
      .finally(() => setBusy(false));
  };
  if (!t) return null;
  const claudeOn = t.claudeConnected > 0, codexOn = t.codexConnected > 0;
  // 5.12 (USE-35, USE-11): account folders added later (or pointing at an old port) can be connected
  // without disconnecting the others first.
  const claudeRest = claudeOn && (t.claudeConnected < t.claudeTotal || t.notes.length > 0);
  const codexRest = codexOn && (t.codexConnected < t.codexTotal || t.notes.length > 0);
  return (
    <div className="telemetry-connect">
      <div className="tc-row">
        <span className="ai-dot" style={{ background: aiColor("claude-cli") }} />
        <span className="grow"><b>Claude Code live telemetry and hooks</b><small>{claudeOn ? `Connected on ${t.claudeConnected} of ${t.claudeTotal} account folders` : "Tokens, cost, lines changed, commits and agent status, sent to Omnex the moment they happen"}</small></span>
        {claudeRest && <button className="btn btn-sm btn-primary" disabled={busy || !t.port} onClick={() => go("claude", true)}>Connect the rest</button>}
        <button className={"btn btn-sm" + (claudeOn ? "" : " btn-primary")} disabled={busy || !t.port} onClick={() => go("claude", !claudeOn)}>{claudeOn ? "Disconnect" : "Connect"}</button>
      </div>
      <div className="tc-row">
        <span className="ai-dot" style={{ background: aiColor("codex-cli") }} />
        <span className="grow"><b>Codex finished alerts</b><small>{codexOn ? `Connected on ${t.codexConnected} of ${t.codexTotal} account folders` : "An instant notice when a Codex turn finishes"}</small></span>
        {codexRest && <button className="btn btn-sm btn-primary" disabled={busy || !t.port} onClick={() => go("codex", true)}>Connect the rest</button>}
        <button className={"btn btn-sm" + (codexOn ? "" : " btn-primary")} disabled={busy || !t.port} onClick={() => go("codex", !codexOn)}>{codexOn ? "Disconnect" : "Connect"}</button>
      </div>
      {t.notes.length > 0 && !msg && <p className="small tone-warn">{t.notes.join(" ")}</p>}
      <p className="muted small">Omnex listens on 127.0.0.1:{t.port ?? "…"} only, with a private key. Connecting edits Claude Code's settings.json and Codex's config.toml (after a backup) and never touches your sign-ins.</p>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}

export function DataHealthCard() {
  const [sources] = usePoll<Source[]>("metrics_sources", {}, 2_000, []);
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1_000); return () => window.clearInterval(t); }, []);
  const word: Record<string, string> = { live: "Live", stale: "Stale", error: "Problem", waiting: "Waiting" };
  return (
    <div className="card">
      <div className="row"><h3 className="grow">Data health</h3><span className="muted small">every source Omnex reads</span></div>
      <TelemetryConnect />
      <ul className="health-sources">
        {sources.map((s) => (
          <li key={s.id} className={`hs-${s.status}`}>
            <span className="hs-dot" aria-hidden />
            <span className="grow">
              <b>{s.label}</b>
              <small>
                {s.status === "error" && s.lastError ? s.lastError : s.lastOk ? `Last answer ${ago(s.lastOk)}` : "No reading yet"}
                {s.readings > 0 ? ` · ${s.readings.toLocaleString()} readings` : ""}
                {s.detail ? ` · ${s.detail}` : ""}
              </small>
            </span>
            <span className={`badge hs-badge-${s.status}`}>{word[s.status] ?? s.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- export (N83) ----------

export function ExportCard() {
  const [msg, setMsg] = useState<string | null>(null);
  const go = (format: string) => void invoke<[string, number] | null>("metrics_export", { format }).then((r) => setMsg(r ? `Saved ${r[1].toLocaleString()} rows to ${r[0]}` : null)).catch((e) => setMsg(errorText(e)));
  return (
    <div className="card">
      <h3>Export your usage history</h3>
      <p className="muted small">Every reading Omnex keeps (per second for two hours, per minute for eight days, per hour for a year), for spreadsheets or your own tools.</p>
      <div className="row"><button className="btn btn-sm" onClick={() => go("csv")}>⭳ Export CSV</button><button className="btn btn-sm" onClick={() => go("json")}>⭳ Export JSON</button></div>
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}

/** Any table as a CSV download (CSV export on every table). */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2_000);
}

// ---------- history charts ----------

export interface Point { ts: number; value: number }

export function useSeries(metric: string, rangeMs: number, stepMs: number, agg: string, ai?: string) {
  const [pts, setPts] = useState<Point[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => { const now = Date.now(); invoke<Point[]>("metrics_series", { q: { metric, ai: ai ?? null, account: null, from: now - rangeMs, to: now + 1, stepMs, agg } }).then((p) => alive && setPts(p)).catch(() => {}); };
    load();
    const t = window.setInterval(load, Math.max(2_000, Math.min(60_000, stepMs)));
    return () => { alive = false; window.clearInterval(t); };
  }, [metric, rangeMs, stepMs, agg, ai]);
  return pts;
}

export function HistoryChart(props: { metric: string; rangeMs: number; stepMs: number; agg: string; ai?: string; unit?: string; color?: string; height?: number }) {
  const pts = useSeries(props.metric, props.rangeMs, props.stepMs, props.agg, props.ai);
  const n = Math.max(1, Math.round(props.rangeMs / props.stepMs));
  const start = Date.now() - props.rangeMs;
  const vals = Array.from({ length: n }, (_, i) => pts.find((p) => p.ts >= start + i * props.stepMs && p.ts < start + (i + 1) * props.stepMs)?.value ?? 0);
  const max = Math.max(1, ...vals);
  const h = props.height ?? 90;
  return (
    <div className="history-chart" style={{ height: h, ["--ai" as string]: props.color ?? "var(--accent)" }} aria-label={`${props.metric} history`}>
      {vals.map((v, i) => <i key={i} title={`${new Date(start + i * props.stepMs).toLocaleString()}: ${props.unit === "%" ? v.toFixed(1) + "%" : fmtTokens(Math.round(v))}`} style={{ height: `${Math.max(v > 0 ? 3 : 1, (v / max) * 100)}%` }} />)}
      {!pts.length && <span className="muted small hc-empty">No history yet</span>}
    </div>
  );
}

export function HistoryModal(props: { title: string; metric: string; agg: string; unit?: string; ai?: string; onClose: () => void }) {
  const [range, setRange] = useState<"h" | "d" | "w">("d");
  const cfg = { h: [3_600_000, 60_000], d: [86_400_000, 3_600_000], w: [7 * 86_400_000, 6 * 3_600_000] }[range];
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal history-modal" role="dialog" aria-label={props.title} onClick={(e) => e.stopPropagation()}>
        <div className="row"><h3 className="grow">{props.title}</h3>
          <div className="seg" role="tablist">{(["h", "d", "w"] as const).map((r) => <button key={r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{{ h: "Hour", d: "Day", w: "Week" }[r]}</button>)}</div>
          <button className="icon-btn" onClick={props.onClose} aria-label="Close">✕</button>
        </div>
        <HistoryChart metric={props.metric} rangeMs={cfg[0]} stepMs={cfg[1]} agg={props.agg} ai={props.ai} unit={props.unit} height={180} />
        <p className="muted small">From Omnex's usage history ({props.metric}).</p>
      </div>
    </div>
  );
}
