// 5.9 (N96): the tray popover (left-click the tray icon) and the wallboard (a read-only full-screen
// dashboard for a second monitor or a tablet). Pause and Emergency stop work from both.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, automation } from "../lib/api";
import { askYes } from "../lib/ask";
import { PlanBars, usePlanUsage } from "./PlanUsage";
import { DashboardWidgets } from "./Dashboard";
import { GpuModeButtons, useGpuMode } from "./GpuModeCard";
import { offerGame, statusLine } from "../lib/gpuMode";

function useAutomation(): [boolean | null, () => void, string] {
  const [on, setOn] = useState<boolean | null>(null);
  const [err, setErr] = useState("");
  // 5.12 (CORE-03): the command is settings_get_all; show the error instead of a button that stays greyed out.
  const load = () => void api.settingsAll().then((s) => { setOn(s["automation.enabled"] !== "0"); setErr(""); }).catch((e) => setErr(String(e)));
  useEffect(() => {
    load();
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, []);
  return [on, () => void automation.set(!on).then(load).catch((e) => setErr(String(e))), err];
}

function PauseButtons() {
  const [on, toggle, err] = useAutomation();
  return (
    <div className="row pop-actions">
      {err && <span className="muted small" title={err}>Could not read the automation state.</span>}
      <button className="btn btn-sm" onClick={toggle} disabled={on === null}>{on ? "⏸ Pause agents" : "▶ Resume agents"}</button>
      <button className="btn btn-sm danger-text" onClick={() => void askYes("Stop every running AI task and pause automation?").then((ok) => { if (ok) void invoke("automation_emergency_stop"); })}>■ Emergency stop</button>
    </div>
  );
}

// N176: who gets the graphics card, one click from the tray.
function CardMode() {
  const { state, busy, error, pick } = useGpuMode();
  return (
    <div className="pop-section">
      <div className="row small"><span className="muted grow">Graphics card</span><span className="muted">{busy ? "Switching…" : statusLine(state)}</span></div>
      <GpuModeButtons mode={state?.mode ?? null} busy={busy || !state} onPick={pick} />
      {offerGame(state) && <div className="small warn-text">A full-screen game is running. Choose Game to free the card.</div>}
      {error && <div className="small danger-text" title={error}>{error}</div>}
    </div>
  );
}

function PlanMini() {
  const [plans] = usePlanUsage();
  const shown = plans.filter((u) => u.windows.length);
  return <div className="pop-section">{shown.length ? shown.map((u) => <div key={u.providerId}><div className="muted small">{u.label}</div><PlanBars usage={u} compact /></div>) : <div className="muted small">Plan usage shows here once Claude or ChatGPT is signed in.</div>}</div>;
}

interface Agent { sessionId: string; ai: string; project: string | null; status: string; detail: string | null; updatedAt: number }

export function TrayPopover() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    document.documentElement.classList.add("popover-mode");
    const load = () => {
      void invoke<Agent[]>("agents_live").then(setAgents).catch(() => {});
      void invoke<number>("notifications_unread").then(setUnread).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 5000);
    const blur = () => void invoke("popover_hide");
    const esc = (e: KeyboardEvent) => e.key === "Escape" && blur();
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", esc);
    return () => { window.clearInterval(t); window.removeEventListener("blur", blur); window.removeEventListener("keydown", esc); };
  }, []);
  const active = agents.filter((a) => a.status !== "finished" && Date.now() - a.updatedAt < 3_600_000);
  const open = (page?: string) => void invoke("app_show_main", { page: page ?? null });
  return (
    <div className="tray-pop">
      <div className="row"><b className="grow">Omnex</b><button className="btn btn-sm btn-primary" onClick={() => open()}>Open Omnex</button></div>
      <PlanMini />
      <div className="pop-section">
        <div className="muted small">Agents now</div>
        {active.length ? active.slice(0, 4).map((a) => <div key={a.sessionId} className="row small"><i className={"live-dot" + (a.status === "working" || a.status === "tool" ? " on" : "")} /><span className="grow">{a.project ?? a.ai}</span><span className="muted">{a.detail ?? a.status}</span></div>) : <div className="muted small">No agents running.</div>}
      </div>
      <button className="pop-section pop-link" onClick={() => open("inbox")}><span className="grow">Inbox</span><b>{unread}</b></button>
      <CardMode />
      <PauseButtons />
      <div className="row small"><button className="link-btn" onClick={() => void invoke("quick_open")}>Quick entry</button><span className="grow" /><button className="link-btn" onClick={() => void invoke("wallboard_open")}>Wallboard</button></div>
    </div>
  );
}

export function Wallboard() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    document.documentElement.classList.add("wallboard-mode");
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="wallboard">
      <div className="row wb-head">
        <h1 className="grow">Omnex</h1>
        <span className="wb-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
        <button className="btn btn-sm btn-ghost" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>⤢ Full screen</button>
      </div>
      <DashboardWidgets onNavigate={(p) => void invoke("app_show_main", { page: p })} readOnly />
      <PauseButtons />
    </div>
  );
}
