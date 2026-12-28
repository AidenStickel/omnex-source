// Autonomy (System hub, owner 2026-12-28): Omnex and Argus improve themselves 24/7. This page shows the worker's
// state and task, weekly usage (it pauses at 70%), the big Stop all work / Resume button (G:\OmnexWork\auto\STOP),
// approvals waiting, the latest changes (one report per change), the backups on G: with Rollback and Back up now,
// Omnex Lab (runs only when you start it) and the Floating widget switch. Spec: docs/superpowers/specs/2026-12-28-autonomy.md.
import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { HubActions } from "../components/pills/PillShell";
import { ApprovalList } from "../components/auto/AutoApprovals";
import { AutoBackups } from "../components/auto/AutoBackups";
import { WidgetSwitch } from "../components/auto/WidgetSwitch";
import { api, errorText } from "../lib/api";
import { agoIso, auto, AUTO_EVENT, AUTO_KEYS, DEFAULT_ROOT, kindLabel, labRunning, stateLabel, stateTone, USAGE_CAP, usagePct, type AutoOverview, type AutoReport } from "../lib/auto/api";
import "../pills-sysset.css";
import "../autonomy.css";

function Changes(props: { items: AutoReport[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const list = all ? props.items : props.items.slice(0, 10);
  return (
    <section className="card ss-pnl auto-pnl" aria-label="Latest changes">
      <div className="ss-pnl-h"><h3>Latest changes</h3><span className="grow" /><small className="muted">Each one is also in the Inbox</small></div>
      {!props.items.length && <p className="muted small auto-empty">No reports yet. Every change the worker makes shows here.</p>}
      {list.map((r) => (
        <div key={r.id} className={"auto-row auto-k-" + r.kind}>
          <code className="auto-tag">{kindLabel(r.kind)}</code>
          <span className="grow">
            <button className="link-btn auto-title" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{r.title}</button>
            <small>{[agoIso(r.at), r.version ? `v${r.version}` : "", r.commit ? r.commit.slice(0, 7) : "", r.answer ? (r.answer === "approve" ? "You approved" : "You declined") : ""].filter(Boolean).join(" · ")}</small>
            {open === r.id && r.body && <span className="auto-body">{r.body}</span>}
          </span>
        </div>
      ))}
      {props.items.length > 10 && <button className="link-btn small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${props.items.length}`}</button>}
    </section>
  );
}

function Lab(props: { ov: AutoOverview; onChanged: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const on = labRunning(props.ov.lab);
  const start = async () => {
    setMsg(null);
    try {
      await auto.run("lab");
      setMsg("Starting Omnex Lab…");
      props.onChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const since = typeof props.ov.lab?.since === "string" ? agoIso(props.ov.lab.since) : "";
  const version = typeof props.ov.lab?.version === "string" ? props.ov.lab.version : "";
  return (
    <section className="card ss-pnl auto-pnl" aria-label="Omnex Lab">
      <div className="ss-pnl-h">
        <h3>Omnex Lab</h3>
        <span className={"auto-dot " + (on ? "ok" : "idle")} aria-hidden />
        <small className="muted">{on ? `Running${version ? ` v${version}` : ""}${since ? ` · since ${since}` : ""}` : "Not running"}</small>
        <span className="grow" />
        <button className="btn btn-sm" disabled={on || !props.ov.scripts.lab} title={props.ov.scripts.lab ? "Start the automated test copy" : "scripts\\auto\\lab-start.ps1 wasn't found"} onClick={() => void start()}>Start Omnex Lab</button>
      </div>
      <p className="muted small">The automated test copy of Omnex builds on the latest version nonstop, on its own data. It runs only when you start it.</p>
      {msg && <p className="small auto-msg">{msg}</p>}
    </section>
  );
}

function Folders(props: { ov: AutoOverview; onSaved: () => void }) {
  const [root, setRoot] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void api.settingsAll().then((s) => setRoot(s[AUTO_KEYS.root] ?? "")).catch(() => {}); }, []);
  const save = async () => {
    try {
      await api.settingsSet(AUTO_KEYS.root, root.trim());
      setMsg("Saved.");
      props.onSaved();
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  return (
    <details className="card ss-pnl auto-pnl auto-folders">
      <summary>Folders</summary>
      <label className="small">Shared folder (STOP, reports, answers, status)
        <span className="row"><input className="grow" value={root} placeholder={DEFAULT_ROOT} onChange={(e) => setRoot(e.target.value)} aria-label="Shared folder" /><button className="btn btn-sm" onClick={() => void save()}>Save</button></span>
      </label>
      <small className="muted">Now: {props.ov.root}{props.ov.rootFound ? "" : " (not found yet)"} · Backups: {props.ov.backupsDir}</small>
      {msg && <small>{msg}</small>}
    </details>
  );
}

export function AutonomyPage() {
  const [ov, setOv] = useState<AutoOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => void auto.overview().then((o) => { setOv(o); setErr(null); }).catch((e) => setErr(errorText(e))), []);
  useEffect(() => {
    load();
    const un = listen(AUTO_EVENT, load);
    const t = window.setInterval(() => document.visibilityState === "visible" && load(), 15_000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, [load]);
  const toggle = async () => {
    if (!ov) return;
    setBusy(true);
    try {
      if (ov.stopped) await auto.resume();
      else await auto.stop("button");
      load();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const st = ov?.status ?? null;
  const stopped = !!ov?.stopped;
  const pct = usagePct(st?.usageWeeklyPct);
  const stopBtn = (big: boolean) => (
    <button className={"btn " + (big ? "auto-stop" : "btn-sm") + (stopped ? " resume" : "")} disabled={!ov || busy} onClick={() => void toggle()}>
      {stopped ? "Resume" : "Stop all work"}
    </button>
  );
  return (
    <div className="page auto-page">
      <div className="row"><h1 className="grow pg-dup">Autonomy</h1>
        <HubActions>
          {stopBtn(false)}
          <button className="btn btn-sm btn-ghost" onClick={load}>Refresh</button>
        </HubActions>
      </div>
      <p className="muted">Omnex and Argus improve themselves around the clock. Changes stay on this PC; installs wait until you're away or it's 3 to 6 AM; anything big waits for your OK.</p>
      {err && <p className="small tone-warn">{err}</p>}
      {ov && !ov.rootFound && <p className="small tone-warn">The shared folder {ov.root} doesn't exist yet. It appears when the worker or the scripts run for the first time.</p>}

      <section className={"card auto-hero" + (stopped ? " stopped" : "")} aria-label="Worker">
        <div className="auto-hero-l">
          <small className="muted">Worker</small>
          <b className="auto-state"><span className={"auto-dot " + stateTone(st?.state, stopped)} aria-hidden />{stateLabel(st?.state, stopped)}</b>
          <span className="auto-task">{stopped ? `Stopped ${agoIso(ov?.stopInfo?.at) || ""}${ov?.stopInfo?.by === "voice" ? " by voice" : ""}. Nothing runs until you press Resume.` : st?.task || "No task right now."}</span>
          <small className="muted">{[st?.since ? `Since ${agoIso(st.since)}` : "", st?.next ? `Next: ${st.next}` : ""].filter(Boolean).join(" · ")}</small>
          <div className="auto-usage" aria-label="Weekly usage">
            <small>Weekly Claude usage</small>
            <span className={"px-meter" + (pct != null && pct >= USAGE_CAP - 10 ? " warn" : "")}><i style={{ width: `${pct ?? 0}%` }} /><em className="auto-cap" style={{ left: `${USAGE_CAP}%` }} title="Pauses here" /></span>
            <b>{pct == null ? "–" : `${pct}%`}</b>
            <small className="muted">Pauses at {USAGE_CAP}% and goes on after the weekly reset</small>
          </div>
        </div>
        {stopBtn(true)}
      </section>

      {ov && (
        <>
          <section className="card ss-pnl auto-pnl" aria-label="Waiting for your OK">
            <div className="ss-pnl-h"><h3>Waiting for your OK</h3>{ov.approvals.length > 0 && <em className="auto-count">{ov.approvals.length}</em>}</div>
            <ApprovalList items={ov.approvals} onAnswered={load} />
          </section>
          <Changes items={ov.reports} />
          <AutoBackups ov={ov} onChanged={load} />
          <Lab ov={ov} onChanged={load} />
          <WidgetSwitch />
          <Folders ov={ov} onSaved={load} />
        </>
      )}
    </div>
  );
}
