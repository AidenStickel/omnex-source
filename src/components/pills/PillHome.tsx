// Pill Tabs Home (Clean Slate A, docs/overhaul-looks/preview/r2-cs-a.js "home"): the Home tabs and gear, the Argus
// mark, a big greeting, one ask box, four suggestions, then Tonight (scheduled prompts), Waiting for you (unread
// notifications) and This PC (live meters). Everything comes from data Omnex already has on this computer.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Page } from "../Sidebar";
import { api, automation, requestOpenConversation, type Conversation, type Task } from "../../lib/api";
import { useGreeting } from "../../lib/greeting";
import { NOTIFICATION_EVENT, notifications, type OmnexNotification } from "../../lib/notify";
import { useNc } from "../../lib/ncStore";
import { pillHub, pillTabs } from "../../lib/pillHubs";
import { ago, clock, kindTag, pcRows, suggestions, tonight, type Hw, type Scheduled } from "../../lib/pillHome";
import { HomeAsk } from "../homechat/HomeAsk";
import { PillIcon } from "./PillIcon";
import { HubGear, PillTabs } from "./PillShell";
import { openPillPage } from "./useHoverMenu";

/** The Argus mark: a calm cyan ring (the Live Stage keeps the full Argus). */
export function ArgusMark(props: { size?: number }) {
  const s = props.size ?? 64;
  return (
    <svg className="px-argus" width={s} height={s} viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" strokeOpacity=".28" strokeWidth="1.2" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeOpacity=".55" strokeWidth="3" strokeDasharray="1.4 2.4" />
      <circle cx="32" cy="32" r="15" fill="none" stroke="currentColor" strokeOpacity=".7" strokeWidth="1.4" />
      <circle cx="32" cy="32" r="7" fill="currentColor" />
    </svg>
  );
}

const NEEDS_YOU = ["blocked", "needs_approval"];
// Autonomy: a Stop chip while the 24/7 worker is busy (loads after Home draws).
const HomeStopChip = lazy(() => import("../auto/HomeStopChip"));

export function PillHome(props: { onNavigate: (p: Page) => void; advanced: boolean; devMode: boolean }) {
  const greeting = useGreeting();
  const nc = useNc();
  const hub = pillHub("home");
  const tabs = pillTabs(hub, props.advanced, props.devMode, "overview");
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sched, setSched] = useState<Scheduled[]>([]);
  const [waiting, setWaiting] = useState<OmnexNotification[]>([]);
  const [hw, setHw] = useState<Hw | null>(null);
  useEffect(() => {
    api.conversations().then((c) => setConvs(Array.isArray(c) ? c : [])).catch(() => {});
    automation.tasks().then((t) => setTasks(Array.isArray(t) ? t : [])).catch(() => {});
    invoke<Scheduled[]>("scheduled_prompts").then((l) => setSched(Array.isArray(l) ? l : [])).catch(() => {});
    const loadN = () => void notifications.list(40).then((l) => setWaiting((Array.isArray(l) ? l : []).filter((n) => !n.read && n.kind !== "auto"))).catch(() => {});
    loadN();
    const un = listen(NOTIFICATION_EVENT, loadN);
    const loadHw = () => document.visibilityState === "visible" && void invoke<Hw>("hw_now").then(setHw).catch(() => {});
    loadHw();
    const t = window.setInterval(loadHw, 5000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  const last = useMemo(() => [...convs].filter((c) => !c.archived).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null, [convs]);
  const runs = tonight(sched, new Date());
  const needs = tasks.filter((t) => NEEDS_YOU.includes(t.state));
  const sugg = suggestions({ lastChat: last, needsYou: needs.length, firstTask: needs[0]?.title, next: runs[0] ?? null });
  const rows = pcRows(hw);
  const go = (p: Page) => props.onNavigate(p);
  return (
    <div className="px-home">
      <div className="px-home-top">
        <PillTabs hub={hub} tabs={tabs} page="overview" onNavigate={props.onNavigate} className="soft" counts={{ inbox: nc.unread || waiting.length }} />
        <HubGear hub={hub} onNavigate={props.onNavigate} />
      </div>
      <ArgusMark />
      <h1 className="px-greet">{greeting}</h1>
      <p className="px-sub">What can I do for you?</p>
      <Suspense fallback={null}><HomeStopChip /></Suspense>
      <HomeAsk onNavigate={props.onNavigate} />
      <div className="px-sugg">
        {sugg.map((s) => (
          <button key={s.title} className="px-sg" onClick={() => (s.chat ? (go("chat"), window.setTimeout(() => requestOpenConversation(s.chat ?? null), 150)) : openPillPage({ id: s.page, sub: s.tab }, props.onNavigate))}>
            <PillIcon n={s.icon} s={18} />
            <b>{s.title}</b>
            <small>{s.sub}</small>
          </button>
        ))}
      </div>
      <div className="px-today">
        <section className="px-soft">
          <h4><PillIcon n="clock" s={14} />Tonight</h4>
          {runs.length ? runs.map((r) => (
            <button key={r.name + r.at.getTime()} className="px-row" onClick={() => go("schedules")}><code>{clock(r.at)}</code><span><b>{r.name}</b><small>Scheduled prompt</small></span></button>
          )) : <button className="px-row px-empty" onClick={() => go("schedules")}><span><b>Nothing scheduled</b><small>Plan a prompt in Code → Schedules</small></span></button>}
        </section>
        <section className="px-soft">
          <h4><PillIcon n="inbox" s={14} />Waiting for you {waiting.length > 0 && <em>{waiting.length}</em>}</h4>
          {waiting.length ? waiting.slice(0, 3).map((n) => (
            <button key={n.id} className="px-row" onClick={() => go("inbox")}><code className="px-tag">{kindTag(n.kind)}</code><span className="ell">{n.title}</span><small>{ago(n.createdAt)}</small></button>
          )) : <button className="px-row px-empty" onClick={() => go("inbox")}><span><b>All caught up</b><small>Nothing needs you right now</small></span></button>}
        </section>
        <section className="px-soft">
          <h4><PillIcon n="cpu" s={14} />This PC</h4>
          {rows.length ? rows.map((r) => (
            <div key={r.label} className="px-pc"><span>{r.label}</span><span className={"px-meter" + (r.warn ? " warn" : "")}><i style={{ width: `${r.pct}%` }} /></span><b>{r.value}</b></div>
          )) : <p className="px-empty-t">Reading this PC…</p>}
        </section>
      </div>
    </div>
  );
}
