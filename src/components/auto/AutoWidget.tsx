// Autonomy widget (owner, 2026-12-28): the floating "Automation" button in its own small window
// (index.html?window=autowidget, src-tauri/src/auto/widget.rs). Collapsed it is a 180 x 40 pill: a status dot, the
// word "Automation" and an on/off switch (on = no STOP file). Hover ~400 ms or click to open a small card: state and
// task, since, weekly usage, the last 3 reports, approvals waiting, the newest backup, and Open Autonomy page /
// Back up now / Hide widget. Drag the pill to move it anywhere (the system's own window move). The window is always
// sized to what is drawn, so it never blocks clicks elsewhere; it reads the files every 3 s only while open.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../../lib/api";
import { agoIso, auto, AUTO_EVENT, kindLabel, usagePct } from "../../lib/auto/api";
import { confirmOff, DRAG_PX, expandNext, fitSize, HOVER_MS, LEAVE_MS, POLL_MS, stateText, view, widget, type Ex, type ExEvent, type Glance } from "../../lib/auto/widget";
import "./autoWidget.css";

export function AutoWidget() {
  const [g, setG] = useState<Glance | null>(null);
  const [ex, setEx] = useState<Ex>({ open: false, pinned: false });
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const hoverT = useRef<number | undefined>(undefined);
  const leaveT = useRef<number | undefined>(undefined);
  const press = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const lastFit = useRef("");

  const load = useCallback(() => void widget.glance().then((x) => setG(x)).catch((e) => setMsg(errorText(e))), []);
  const go = useCallback((e: ExEvent) => setEx((s) => expandNext(s, e)), []);

  useEffect(() => {
    document.documentElement.classList.add("aw-doc");
    load();
    const t = window.setInterval(() => document.visibilityState !== "hidden" && load(), POLL_MS);
    const un = listen(AUTO_EVENT, load);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(hoverT.current);
      window.clearTimeout(leaveT.current);
      void un.then((f) => f()).catch(() => {});
    };
  }, [load]);

  // The window always matches what is drawn (the pill, or the card's height).
  useLayoutEffect(() => {
    const s = fitSize(ex.open, box.current?.scrollHeight ?? 0);
    const key = `${s.w}x${s.h}`;
    if (key === lastFit.current) return;
    lastFit.current = key;
    void widget.fit(s.w, s.h).catch(() => {});
  });

  const v = view(g);
  const st = g?.status ?? null;
  const pct = usagePct(st?.usageWeeklyPct);

  const setOn = async (on: boolean, sure = false) => {
    if (!on && !sure && confirmOff(g)) {
      setAsk(true);
      go("ask");
      return;
    }
    setAsk(false);
    setBusy(true);
    setMsg(null);
    try {
      if (on) await auto.resume();
      else await auto.stop("button");
      load();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const backup = async () => {
    setMsg(null);
    try {
      await auto.run("backup");
      setMsg("Backing up… the newest backup changes when it finishes.");
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const open = (page: string) => void invoke("app_show_main", { page }).catch(() => {});
  const hide = () => void widget.show(false).catch((e) => setMsg(errorText(e)));

  const onDown = (e: RMouseEvent) => {
    if (e.button !== 0) return;
    press.current = { x: e.screenX, y: e.screenY };
    dragged.current = false;
  };
  const onMove = (e: RMouseEvent) => {
    const p = press.current;
    if (!p || !(e.buttons & 1)) return;
    if (Math.abs(e.screenX - p.x) > DRAG_PX || Math.abs(e.screenY - p.y) > DRAG_PX) {
      press.current = null;
      dragged.current = true;
      window.clearTimeout(hoverT.current);
      void widget.drag().catch(() => {});
    }
  };
  const onClick = () => {
    press.current = null;
    if (dragged.current) { dragged.current = false; return; }
    window.clearTimeout(hoverT.current);
    go("click");
  };
  const enterPill = () => {
    window.clearTimeout(hoverT.current);
    if (!ex.open) hoverT.current = window.setTimeout(() => go("hover"), HOVER_MS);
  };

  return (
    <div
      ref={box}
      className={"aw" + (ex.open ? " aw-open" : "") + " aw-t-" + v.tone}
      onMouseEnter={() => window.clearTimeout(leaveT.current)}
      onMouseLeave={() => { window.clearTimeout(hoverT.current); leaveT.current = window.setTimeout(() => go("leave"), LEAVE_MS); }}
    >
      <div className="aw-pill" onMouseEnter={enterPill} onMouseLeave={() => window.clearTimeout(hoverT.current)}>
        <button className="aw-main" aria-expanded={ex.open} title={`${v.label}: ${v.line}`} onMouseDown={onDown} onMouseMove={onMove} onClick={onClick}>
          <span className={"aw-dot " + v.tone} aria-hidden />
          <span className="aw-name">Automation</span>
        </button>
        <button className={"aw-tog" + (v.on ? " on" : "")} role="switch" aria-checked={v.on} aria-label="Automation on or off" disabled={!g || busy} onClick={() => void setOn(!v.on)}><i /></button>
      </div>
      {ex.open && (
        <div className="aw-card">
          <div className="aw-head"><b>{v.label}</b>{st?.state && v.label !== stateText(st.state) && <small>{stateText(st.state)}</small>}</div>
          <p className="aw-line">{v.line}</p>
          {st?.task && v.line !== st.task && <p className="aw-task">{st.task}</p>}
          {(st?.since || st?.next) && <small className="aw-mut">{[st?.since ? `Since ${agoIso(st.since)}` : "", st?.next ? `Next: ${st.next}` : ""].filter(Boolean).join(" · ")}</small>}
          {pct != null && (
            <div className="aw-usage" aria-label="Weekly usage"><small>Weekly usage</small><span className={"aw-meter" + (pct >= 85 ? " warn" : "")}><i style={{ width: `${pct}%` }} /></span><b>{pct}%</b></div>
          )}
          {ask && (
            <div className="aw-confirm" role="alertdialog" aria-label="Stop during an install?">
              <span>An install is in progress ({stateText(st?.state)}). Stop anyway? It stops before the next step.</span>
              <span className="aw-btns"><button className="aw-btn bad" onClick={() => void setOn(false, true)}>Stop anyway</button><button className="aw-btn" onClick={() => setAsk(false)}>Cancel</button></span>
            </div>
          )}
          <div className="aw-sec">
            <small className="aw-mut">Latest</small>
            {g?.recent.length ? g.recent.map((r) => (
              <div key={r.id} className={"aw-rep aw-k-" + r.kind}><code>{kindLabel(r.kind)}</code><span className="aw-rt">{r.title}</span><small>{agoIso(r.at)}</small></div>
            )) : <small className="aw-mut">No reports yet.</small>}
          </div>
          <div className="aw-row">
            <span className="aw-grow">{g?.approvals ? `${g.approvals} waiting for your OK` : "Nothing waiting for your OK"}</span>
            {!!g?.approvals && <button className="aw-btn" onClick={() => open("inbox")}>Open Inbox</button>}
          </div>
          <div className="aw-row"><small className="aw-mut">Newest backup</small><span className="aw-bk" title={g?.backup ?? ""}>{g?.backup ?? "None yet"}</span></div>
          {msg && <small className="aw-msg">{msg}</small>}
          <div className="aw-btns">
            <button className="aw-btn acc" onClick={() => open("autonomy")}>Open Autonomy page</button>
            <button className="aw-btn" onClick={() => void backup()}>Back up now</button>
            <button className="aw-btn" onClick={hide}>Hide widget</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AutoWidget;
