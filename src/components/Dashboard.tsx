// 5.7 (feature 28): the Overview becomes your own dashboard. Ten live widgets you can show, hide and
// reorder (Customize), a Today / Week range, and every number opens its history.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { automation, type Task } from "../lib/api";
import { awaitingApproval } from "../lib/notify";
import { aiColor, aiName } from "../lib/aiColors";
import { useAiAccounts } from "../pages/AccountsPage";
import type { Page } from "./Sidebar";
import { resetText, tightest, usePlanUsage } from "./PlanUsage";
import { accountName, contextPct, fmtTokens, liveKey, useLiveUsage } from "./LiveUsage";
import { HistoryModal, usePace } from "./Insights";
import { useInboxUnread } from "./MenuExtras";

type W = "plan" | "tokens" | "context" | "value" | "forecast" | "resets" | "agents" | "waiting" | "queue" | "work"
  // 5.9 (N97): the full catalog.
  | "spend" | "budgets" | "aistatus" | "vendors" | "recent" | "notes" | "projects" | "rotation" | "headroom" | "speed" | "sync" | "devices" | "time" | "report";
const ALL: [W, string][] = [
  ["plan", "Plan meters"], ["tokens", "Live tokens"], ["context", "Context"], ["value", "Subscription value"], ["forecast", "Limit forecast"],
  ["resets", "Reset calendar"], ["agents", "Agents now"], ["waiting", "Waiting on you"], ["queue", "Queue and autopilot"], ["work", "Work done"],
  ["spend", "API spending"], ["budgets", "Budgets"], ["aistatus", "AI status"], ["vendors", "Company status"], ["recent", "Recent chats"],
  ["notes", "Notes"], ["projects", "Projects"], ["rotation", "Account rotation"], ["headroom", "Rate-limit headroom"], ["speed", "Fastest AI"],
  ["sync", "Sync"], ["devices", "Your devices"], ["time", "Time in Omnex"], ["report", "Last week"],
];
const KEY = "omnex.dashWidgets";
/** 5.9 (N97): saved layouts. */
const LAYOUT_KEY = "omnex.dashLayouts";
const BUILT_IN: Record<string, W[]> = {
  "Coding day": ["plan", "context", "agents", "work", "queue", "speed", "aistatus", "time"],
  "Writing day": ["plan", "recent", "notes", "value", "time", "report"],
  Everything: ALL.map((a) => a[0]),
};
/** Widgets with their own time range. */
type Range = "today" | "week" | "month";
const RANGED: W[] = ["tokens", "work", "time"];
const RANGES_KEY = "omnex.dashRanges";
const loadJson = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? d; } catch { return d; } };
const saveJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

interface Extras {
  spend: number; budgets: { label: string; percent: number }[]; status: { state: string; label: string; headroom: number | null; tokensPerSec: number | null }[];
  vendors: { vendor: string; indicator: string }[]; recent: { id: string; title: string }[]; notes: { title: string; body: string }[];
  projects: { name: string; conversationCount: number }[]; rotation: number; sync: { state: string; pending: number; lastSyncAt: number } | null;
  devices: number; report: { messages: number; tokens: number; costUsd: number } | null;
}
const NO_EXTRAS: Extras = { spend: 0, budgets: [], status: [], vendors: [], recent: [], notes: [], projects: [], rotation: 0, sync: null, devices: 0, report: null };

/** Data for the 5.9 widgets, refreshed every 30 seconds while any of them is shown. */
function useExtras(on: boolean): Extras {
  const [x, setX] = useState<Extras>(NO_EXTRAS);
  useEffect(() => {
    if (!on) return;
    const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
    const load = async () => {
      const [usage, budgets, status, vendors, convs, notes, projects, rot, auth, fleet, report] = await Promise.all([
        safe(invoke<{ costMonth: number }[]>("usage_meter"), []),
        safe(invoke<{ label: string; percent: number }[]>("budget_status"), []),
        safe(invoke<Extras["status"]>("ai_status"), []),
        safe(invoke<Extras["vendors"]>("ai_status_public", { force: false }), []),
        safe(invoke<{ id: string; title: string; archived?: boolean; temporary?: boolean }[]>("conversation_list"), []),
        safe(invoke<{ title: string; body: string; pinned: boolean }[]>("notes_list"), []),
        safe(invoke<{ name: string; conversationCount: number }[]>("project_list"), []),
        safe(invoke<unknown[]>("rotation_check", { projectId: null }), []),
        safe(invoke<{ sync?: Extras["sync"] }>("auth_status"), {}),
        safe(invoke<{ devices: unknown[] }>("fleet_status"), { devices: [] }),
        safe(invoke<{ messages: number; tokens: number; costUsd: number }>("weekly_report", { weeksAgo: 0 }), null),
      ]);
      setX({
        spend: usage.reduce((a, r) => a + (r.costMonth || 0), 0), budgets, status, vendors: vendors.filter((v) => v.indicator !== "none" && v.indicator !== "unknown"),
        recent: convs.filter((c) => !c.archived && !c.temporary).slice(0, 4), notes: [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned)).slice(0, 3),
        projects: [...projects].sort((a, b) => b.conversationCount - a.conversationCount).slice(0, 3), rotation: rot.length, sync: auth.sync ?? null,
        devices: fleet.devices.length, report,
      });
    };
    void load();
    const t = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(t);
  }, [on]);
  return x;
}
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
// 5.12 (USE-20): rounded to the minute, so it is a stable effect dependency (the Dashboard
// re-renders every second and a new value re-queried 7 days of roll-ups each time).
const weekStart = () => Math.floor((Date.now() - 7 * 86_400_000) / 60_000) * 60_000;
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const when = (ms: number) => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });

interface Agent { sessionId: string; ai: string; project: string | null; status: string; detail: string | null; updatedAt: number }
type Totals = [string, string, string, number][];
interface ValueRow { ai: string; usd: number | null }
interface Hist { title: string; metric: string; agg: string; unit?: string; ai?: string }

function useTotals(prefix: string, from: number, every = 5_000): Totals {
  const [v, setV] = useState<Totals>([]);
  useEffect(() => {
    let alive = true;
    const load = () => void invoke<Totals>("metrics_totals", { prefix, from }).then((x) => alive && setV(x)).catch(() => {});
    load();
    const t = window.setInterval(load, every);
    return () => { alive = false; window.clearInterval(t); };
  }, [prefix, from, every]);
  return v;
}

function useAgents(): Agent[] {
  const [v, setV] = useState<Agent[]>([]);
  useEffect(() => {
    void invoke<Agent[]>("agents_live").then(setV).catch(() => {});
    const un = listen<Agent[]>("omnex://agents", (e) => setV(e.payload));
    const t = window.setInterval(() => void invoke<Agent[]>("agents_live").then(setV).catch(() => {}), 10_000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  return v;
}

export function DashboardWidgets(props: { onNavigate: (p: Page) => void; readOnly?: boolean }) {
  const [order, setOrder] = useState<W[]>(() => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (Array.isArray(v)) return v; } catch { /* default */ } return ALL.map((a) => a[0]); });
  const [editing, setEditing] = useState(false);
  const [range, setRange] = useState<"today" | "week">("today");
  const [hist, setHist] = useState<Hist | null>(null);
  const save = (v: W[]) => { setOrder(v); localStorage.setItem(KEY, JSON.stringify(v)); };
  const from = range === "today" ? dayStart() : weekStart();
  // 5.9 (N97): layouts and a time range per widget.
  const [layouts, setLayouts] = useState<Record<string, W[]>>(() => loadJson(LAYOUT_KEY, {}));
  const [ranges, setRanges] = useState<Partial<Record<W, Range>>>(() => loadJson(RANGES_KEY, {}));
  const rangeOf = (w: W): Range => ranges[w] ?? range;
  const fromOf = (w: W) => { const r = rangeOf(w); return r === "today" ? dayStart() : r === "week" ? weekStart() : monthStart(); };
  const setRangeOf = (w: W, r: Range) => { const next = { ...ranges, [w]: r }; setRanges(next); saveJson(RANGES_KEY, next); };
  const pickLayout = (name: string) => {
    if (name === "__save") {
      const n = window.prompt("Name this layout (for example: Morning check)")?.trim();
      if (!n) return;
      const next = { ...layouts, [n]: order };
      setLayouts(next);
      saveJson(LAYOUT_KEY, next);
      return;
    }
    const l = layouts[name] ?? BUILT_IN[name];
    if (l) save(l);
  };
  const extras = useExtras(order.some((w) => ["spend", "budgets", "aistatus", "vendors", "recent", "notes", "projects", "rotation", "headroom", "speed", "sync", "devices", "report"].includes(w)));
  const timeTotals = useTotals("time.active_min", fromOf("time"), 60_000);

  const [plans] = usePlanUsage();
  const live = useLiveUsage();
  const pace = usePace();
  const [accounts] = useAiAccounts();
  const agents = useAgents();
  const unread = useInboxUnread();
  const tokens = useTotals("tokens.total", ranges.tokens ? (ranges.tokens === "today" ? dayStart() : ranges.tokens === "week" ? weekStart() : monthStart()) : from);
  const work = useTotals("work.", ranges.work ? (ranges.work === "today" ? dayStart() : ranges.work === "week" ? weekStart() : monthStart()) : from, 10_000);
  const edits = useTotals("edits.", ranges.work ? (ranges.work === "today" ? dayStart() : ranges.work === "week" ? weekStart() : monthStart()) : from, 10_000);
  const [value, setValue] = useState<ValueRow[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  useEffect(() => {
    const load = () => {
      void invoke<ValueRow[]>("plan_value", { from: range === "today" ? dayStart() : monthStart() }).then(setValue).catch(() => {});
      void automation.tasks().then(setTasks).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 15_000);
    return () => window.clearInterval(t);
  }, [range]);

  const sumBy = (t: Totals, metric?: string) => t.filter((r) => !metric || r[2] === metric).reduce((a, r) => a + r[3], 0);
  const perMin = live.reduce((a, l) => a + l.lastMinute, 0);
  const streaming = live.some((l) => l.streaming);
  // 5.7.1: today's total comes straight from the logs for every account; the history only starts when Omnex
  // started recording, so for Today the larger of the two is the real number.
  const tokensShown = range === "today" ? Math.max(sumBy(tokens), live.reduce((a, l) => a + l.today.total, 0)) : sumBy(tokens);
  const forecast = pace.filter((p) => p.fullAt).sort((a, b) => a.fullAt! - b.fullAt!)[0];
  const resets = useMemo(() => {
    const out: { ai: string; label: string; at: number }[] = [];
    for (const a of accounts ?? []) for (const w of a.usage.windows) if (w.resetsAt && w.resetsAt > Date.now() && w.percent > 0) out.push({ ai: a.providerId, label: `${a.label}: ${w.label}`, at: w.resetsAt });
    return out.sort((x, y) => x.at - y.at).slice(0, 3);
  }, [accounts]);
  const approvals = tasks.filter(awaitingApproval);
  const waitingAgents = agents.filter((a) => a.status === "waiting");
  const activeAgents = agents.filter((a) => a.status !== "finished" && Date.now() - a.updatedAt < 3_600_000);
  const qCount = (s: string) => tasks.filter((t) => String(t.state) === s).length;

  const open = (h: Hist) => setHist(h);
  const num = (text: string, h: Hist | null, cls = "") => h ? <button className={"dw-big link " + cls} onClick={() => open(h)} title="Show history">{text}</button> : <span className={"dw-big " + cls}>{text}</span>;

  const body = (w: W) => {
    switch (w) {
      case "plan":
        return plans.filter((u) => u.windows.length).map((u) => { const t = tightest(u)!; return (
          <div key={u.providerId} className="dw-line" style={{ ["--ai" as string]: aiColor(u.providerId) }}>
            <button className="link row small" onClick={() => open({ title: `${aiName(u.providerId)} · ${t.label}`, metric: `plan.${t.kind}`, agg: "last", unit: "%", ai: u.providerId })}><span className="grow">{aiName(u.providerId)} · {t.label}</span><b>{Math.round(t.percent)}%</b></button>
            <div className="plan-meter"><i className={t.percent >= 100 ? "bad" : t.percent >= 80 ? "warn" : "ok"} style={{ width: `${Math.min(100, t.percent)}%` }} /></div>
            {t.resetsAt && <small className="muted">{resetText(t.resetsAt)}</small>}
          </div>
        ); });
      case "tokens":
        return <>{num(`${fmtTokens(perMin)}/min`, { title: "Tokens per minute", metric: "tokens.total", agg: "sum" })}<small className="muted"><i className={"live-dot" + (streaming ? " on" : "")} /> {streaming ? "streaming" : "quiet"} · {fmtTokens(tokensShown)} {range === "today" ? "today" : "this week"}</small></>;
      case "context": {
        // 5.7.1: every account's session, but other accounts only while they're recent (the last hour).
        const rows = live.filter((l) => l.current && (l.active !== false || Date.now() - l.current.updatedAt < 3_600_000));
        if (!rows.length) return <small className="muted">No active session right now.</small>;
        return rows.map((l) => { const c = contextPct(l.current) ?? 0; return (
          <div key={liveKey(l)} className="dw-line" style={{ ["--ai" as string]: aiColor(l.providerId) }}>
            <button className="link row small" onClick={() => open({ title: `${aiName(l.providerId)} context`, metric: "context.pct", agg: "last", unit: "%", ai: l.providerId })} title={accountName(l)}><span className="grow">{l.current!.project ?? aiName(l.providerId)}{l.active === false ? <small className="muted"> · {accountName(l)}</small> : null}</span><b>{Math.round(c)}%</b></button>
            <div className="plan-meter"><i className={c >= 90 ? "bad" : c >= 80 ? "warn" : "ok"} style={{ width: `${c}%` }} /></div>
          </div>
        ); });
      }
      case "value": {
        const usd = value.reduce((a, r) => a + (r.usd ?? 0), 0);
        return <>{num(`$${usd.toFixed(usd >= 100 ? 0 : 2)}`, null, "teal")}<small className="muted">of API work {range === "today" ? "today" : "this month"} from your subscriptions</small></>;
      }
      case "forecast":
        return forecast ? <>{num(when(forecast.fullAt!), { title: `${aiName(forecast.ai)} ${forecast.kind}`, metric: `plan.${forecast.kind}`, agg: "last", unit: "%", ai: forecast.ai }, "warn")}<small className="muted">{aiName(forecast.ai)} {forecast.kind.replace(/_/g, " ")} runs out at this pace</small></> : <><span className="dw-big ok">On pace</span><small className="muted">every plan lasts until it resets</small></>;
      case "resets":
        return resets.length ? resets.map((r) => <div key={r.label + r.at} className="row small dw-line"><span className="ai-dot" style={{ background: aiColor(r.ai) }} /><span className="grow">{r.label}</span><span className="muted">{resetText(r.at).replace("resets ", "")}</span></div>) : <small className="muted">Nothing to wait for.</small>;
      case "agents":
        return activeAgents.length ? activeAgents.slice(0, 3).map((a) => <div key={a.sessionId} className="row small dw-line"><i className={"live-dot" + (a.status === "tool" || a.status === "working" ? " on" : "")} /><span className="grow">{a.project ?? aiName(a.ai)}</span><span className="muted">{a.detail ?? a.status}</span></div>) : <small className="muted">No agents running. Connect live telemetry on Usage to see Claude Code and Codex here.</small>;
      case "waiting":
        return <button className="link dw-stack" onClick={() => props.onNavigate("inbox")}>{num(String(approvals.length + waitingAgents.length), null, approvals.length + waitingAgents.length ? "warn" : "ok")}<small className="muted">{approvals.length} approval{approvals.length === 1 ? "" : "s"} · {waitingAgents.length} agent{waitingAgents.length === 1 ? "" : "s"} · {unread} unread</small></button>;
      case "queue":
        return <button className="link dw-stack" onClick={() => props.onNavigate("automation")}>{num(String(qCount("running") + qCount("queued") + qCount("ready")), null)}<small className="muted">{qCount("running")} running · {qCount("queued") + qCount("ready")} queued · {qCount("waiting_limit")} waiting for reset</small></button>;
      case "spend":
        return <>{num(`$${extras.spend.toFixed(2)}`, null)}<small className="muted">API spending this month</small></>;
      case "budgets":
        return extras.budgets.length ? extras.budgets.slice(0, 3).map((b) => (
          <div key={b.label} className="dw-line"><div className="row small"><span className="grow">{b.label}</span><b>{Math.round(b.percent)}%</b></div><div className="plan-meter"><i className={b.percent >= 100 ? "bad" : b.percent >= 80 ? "warn" : "ok"} style={{ width: `${Math.min(100, b.percent)}%` }} /></div></div>
        )) : <small className="muted">No budgets set (Accounts → Rotation & budgets).</small>;
      case "aistatus": {
        const used = extras.status.filter((s) => s.state !== "unused");
        const bad = used.filter((s) => s.state === "failing" || s.state === "limited").length;
        const slow = used.filter((s) => s.state === "slow").length;
        return <button className="link dw-stack" onClick={() => props.onNavigate("aistatus")}>{num(bad ? `${bad} failing` : slow ? `${slow} slow` : "All good", null, bad ? "bad" : slow ? "warn" : "ok")}<small className="muted">{used.length} AI{used.length === 1 ? "" : "s"} used in the last 24 hours</small></button>;
      }
      case "vendors":
        return extras.vendors.length ? extras.vendors.map((v) => <div key={v.vendor} className="row small dw-line"><span className="grow">{v.vendor}</span><span className="warn">{v.indicator}</span></div>) : <small className="muted">No incidents at AI companies.</small>;
      case "recent":
        return extras.recent.length ? extras.recent.map((c) => <button key={c.id} className="link row small dw-line" onClick={() => { props.onNavigate("chat"); window.setTimeout(() => window.dispatchEvent(new CustomEvent("omnex:open-conversation", { detail: c.id })), 150); }}><span className="grow">{c.title}</span></button>) : <small className="muted">No chats yet.</small>;
      case "notes":
        return extras.notes.length ? extras.notes.map((n, i) => <button key={i} className="link row small dw-line" onClick={() => props.onNavigate("notes")}><span className="grow">{n.title || n.body.slice(0, 40) || "Untitled"}</span></button>) : <small className="muted">No notes yet.</small>;
      case "projects":
        return extras.projects.length ? extras.projects.map((p) => <div key={p.name} className="row small dw-line"><span className="grow">{p.name}</span><span className="muted">{p.conversationCount} chats</span></div>) : <small className="muted">No projects yet.</small>;
      case "rotation":
        return <button className="link dw-stack" onClick={() => props.onNavigate("accounts")}>{num(String(extras.rotation), null, extras.rotation ? "warn" : "ok")}<small className="muted">{extras.rotation ? "account switch suggested" : "no switch needed"}</small></button>;
      case "headroom": {
        const h = extras.status.filter((s) => s.headroom !== null);
        return h.length ? h.slice(0, 4).map((s) => <div key={s.label} className="dw-line"><div className="row small"><span className="grow">{s.label}</span><b>{Math.round((s.headroom ?? 0) * 100)}%</b></div><div className="plan-meter"><i className={(s.headroom ?? 1) < 0.1 ? "bad" : (s.headroom ?? 1) < 0.3 ? "warn" : "ok"} style={{ width: `${Math.round((s.headroom ?? 0) * 100)}%` }} /></div></div>) : <small className="muted">API keys report headroom after their first answer.</small>;
      }
      case "speed": {
        const f = [...extras.status].filter((s) => s.tokensPerSec).sort((a, b) => (b.tokensPerSec ?? 0) - (a.tokensPerSec ?? 0))[0];
        return f ? <>{num(`${Math.round(f.tokensPerSec!)} tok/s`, null, "teal")}<small className="muted">{f.label}, last 24 hours</small></> : <small className="muted">Speeds show after a few answers.</small>;
      }
      case "sync":
        return extras.sync ? <>{num(extras.sync.state === "idle" ? "Synced" : extras.sync.state, null, extras.sync.state === "error" ? "bad" : "ok")}<small className="muted">{extras.sync.pending} waiting · last {extras.sync.lastSyncAt ? new Date(extras.sync.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "never"}</small></> : <small className="muted">Not signed in to your Omnex account.</small>;
      case "devices":
        return <button className="link dw-stack" onClick={() => props.onNavigate("accounts")}>{num(String(extras.devices), null)}<small className="muted">devices on your account</small></button>;
      case "time": {
        const mins = sumBy(timeTotals);
        const byPage = new Map<string, number>();
        for (const r of timeTotals) byPage.set(r[0], (byPage.get(r[0]) ?? 0) + r[3]);
        const top = [...byPage.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
        return <>{num(mins >= 60 ? `${Math.floor(mins / 60)} h ${Math.round(mins % 60)} m` : `${Math.round(mins)} m`, null)}<small className="muted">{top.map(([p, m]) => `${p} ${Math.round(m)} m`).join(" · ") || "active time"}</small></>;
      }
      case "report":
        return extras.report ? <button className="link dw-stack" onClick={() => props.onNavigate("report")}>{num(String(extras.report.messages), null)}<small className="muted">messages last week · {fmtTokens(extras.report.tokens)} tokens · ${extras.report.costUsd.toFixed(2)}</small></button> : <small className="muted">Your first report comes next Monday.</small>;
      case "work": {
        const added = sumBy(work, "work.lines_added"), removed = sumBy(work, "work.lines_removed");
        const accepted = sumBy(edits, "edits.accept"), rejected = sumBy(edits, "edits.reject");
        if (!work.length && !edits.length) return <small className="muted">Connect live telemetry on Usage to count lines, commits and pull requests AIs make.</small>;
        return <>{num(`+${fmtTokens(added)} −${fmtTokens(removed)}`, { title: "Lines added by AI", metric: "work.lines_added", agg: "sum" })}<small className="muted">{sumBy(work, "work.commits")} commits · {sumBy(work, "work.prs")} PRs · {accepted + rejected ? `${Math.round((accepted / (accepted + rejected)) * 100)}% edits kept` : "no edit decisions"}</small></>;
      }
    }
  };

  const shown = order.filter((w) => ALL.some((a) => a[0] === w));
  const move = (w: W, d: number) => { const i = order.indexOf(w); const j = i + d; if (i < 0 || j < 0 || j >= order.length) return; const v = [...order]; [v[i], v[j]] = [v[j], v[i]]; save(v); };
  return (
    <section className="dash">
      <div className="row dash-bar">
        <h3 className="grow">Your dashboard</h3>
        <div className="seg" role="tablist" aria-label="Range">{(["today", "week"] as const).map((r) => <button key={r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r === "today" ? "Today" : "Week"}</button>)}</div>
        {!props.readOnly && (
          <select className="select dash-layout" value="" onChange={(e) => pickLayout(e.target.value)} aria-label="Layout">
            <option value="">Layout…</option>
            {[...Object.keys(BUILT_IN), ...Object.keys(layouts)].map((n) => <option key={n} value={n}>{n}</option>)}
            <option value="__save">Save this layout…</option>
          </select>
        )}
        {!props.readOnly && <button className={"btn btn-sm" + (editing ? " btn-primary" : " btn-ghost")} onClick={() => setEditing((e) => !e)}>{editing ? "Done" : "Customize"}</button>}
      </div>
      {editing && (
        <div className="dash-edit">
          {ALL.map(([id, label]) => (
            <label key={id} className="tp-item"><input type="checkbox" checked={order.includes(id)} onChange={(e) => save(e.target.checked ? [...order, id] : order.filter((x) => x !== id))} />{label}</label>
          ))}
        </div>
      )}
      <div className="dash-grid">
        {shown.map((w) => (
          <div key={w} className={"dw dw-" + w}>
            <div className="dw-head"><b>{ALL.find((a) => a[0] === w)![1]}</b>{RANGED.includes(w) && !props.readOnly && (
              <select className="dw-range" value={rangeOf(w)} onChange={(e) => setRangeOf(w, e.target.value as Range)} aria-label="Time range">
                <option value="today">Today</option><option value="week">Week</option><option value="month">Month</option>
              </select>
            )}{editing && <span className="dw-move"><button className="icon-btn" onClick={() => move(w, -1)} aria-label="Move left">‹</button><button className="icon-btn" onClick={() => move(w, 1)} aria-label="Move right">›</button></span>}</div>
            <div className="dw-body">{body(w)}</div>
          </div>
        ))}
      </div>
      {hist && <HistoryModal {...hist} onClose={() => setHist(null)} />}
    </section>
  );
}
