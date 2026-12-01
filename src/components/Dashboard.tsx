// 5.7 (feature 28): the Overview becomes your own dashboard. Ten live widgets you can show, hide and
// reorder (Customize), a Today / Week range, and every number opens its history.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { automation, type Task } from "../lib/api";
import { aiColor, aiName } from "../lib/aiColors";
import { useAiAccounts } from "../pages/AccountsPage";
import type { Page } from "./Sidebar";
import { resetText, tightest, usePlanUsage } from "./PlanUsage";
import { accountName, contextPct, fmtTokens, liveKey, useLiveUsage } from "./LiveUsage";
import { HistoryModal, usePace } from "./Insights";
import { useInboxUnread } from "./MenuExtras";

type W = "plan" | "tokens" | "context" | "value" | "forecast" | "resets" | "agents" | "waiting" | "queue" | "work";
const ALL: [W, string][] = [
  ["plan", "Plan meters"], ["tokens", "Live tokens"], ["context", "Context"], ["value", "Subscription value"], ["forecast", "Limit forecast"],
  ["resets", "Reset calendar"], ["agents", "Agents now"], ["waiting", "Waiting on you"], ["queue", "Queue and autopilot"], ["work", "Work done"],
];
const KEY = "omnex.dashWidgets";
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const weekStart = () => Date.now() - 7 * 86_400_000;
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

export function DashboardWidgets(props: { onNavigate: (p: Page) => void }) {
  const [order, setOrder] = useState<W[]>(() => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (Array.isArray(v)) return v; } catch { /* default */ } return ALL.map((a) => a[0]); });
  const [editing, setEditing] = useState(false);
  const [range, setRange] = useState<"today" | "week">("today");
  const [hist, setHist] = useState<Hist | null>(null);
  const save = (v: W[]) => { setOrder(v); localStorage.setItem(KEY, JSON.stringify(v)); };
  const from = range === "today" ? dayStart() : weekStart();

  const [plans] = usePlanUsage();
  const live = useLiveUsage();
  const pace = usePace();
  const [accounts] = useAiAccounts();
  const agents = useAgents();
  const unread = useInboxUnread();
  const tokens = useTotals("tokens.total", from);
  const work = useTotals("work.", from, 10_000);
  const edits = useTotals("edits.", from, 10_000);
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
  const approvals = tasks.filter((t) => t.requiresApproval && !t.approved && !["done", "failed", "cancelled"].includes(String(t.state)));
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
        <button className={"btn btn-sm" + (editing ? " btn-primary" : " btn-ghost")} onClick={() => setEditing((e) => !e)}>{editing ? "Done" : "Customize"}</button>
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
            <div className="dw-head"><b>{ALL.find((a) => a[0] === w)![1]}</b>{editing && <span className="dw-move"><button className="icon-btn" onClick={() => move(w, -1)} aria-label="Move left">‹</button><button className="icon-btn" onClick={() => move(w, 1)} aria-label="Move right">›</button></span>}</div>
            <div className="dw-body">{body(w)}</div>
          </div>
        ))}
      </div>
      {hist && <HistoryModal {...hist} onClose={() => setHist(null)} />}
    </section>
  );
}
