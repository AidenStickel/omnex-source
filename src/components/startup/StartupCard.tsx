// Settings → Startup (owner, 2026-12-27): what starts when Omnex opens, what shuts down when it closes, the start
// commands for this PC and the live start-up list. Loaded on demand (start-up budget). The model is
// src/lib/startup/plan.ts; the starting and stopping run in Rust (src-tauri/src/ready).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../../lib/api";
import { CLOSE_SWITCHES, COMMANDS, lines, MARK, OPEN_SWITCHES, READY_EVENT, switchOn, type Status, type Switch } from "../../lib/startup/plan";

const STATE_TEXT: Record<string, string> = { off: "Off", waiting: "Waiting", starting: "Starting…", running: "Already running", started: "Started", loaded: "Loaded", failed: "Didn't start", missing: "Not set up" };

export default function StartupCard() {
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Status>({ running: false, rows: [] });
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void api.settingsAll().then(setRaw).catch(() => {});
    void invoke<Status>("ready_status").then(setStatus).catch(() => {});
    const un = listen<Status>(READY_EVENT, (e) => setStatus(e.payload));
    return () => void un.then((f) => f());
  }, []);

  const save = async (key: string, value: string) => {
    setRaw((r) => ({ ...r, [key]: value }));
    await api.settingsSet(key, value).catch((e) => setMsg(errorText(e)));
  };

  const toggles = (list: Switch[]) =>
    list.map((s, i) => (
      <label key={s.key} className="row toggle" title={s.hint} style={i > 0 ? { marginLeft: 18 } : undefined}>
        <input type="checkbox" checked={switchOn(raw, s)} disabled={i > 0 && !switchOn(raw, list[0])} onChange={(e) => void save(s.key, e.target.checked ? "1" : "0")} />
        {s.label}
        <span className="muted small"> {s.hint}</span>
      </label>
    ));

  return (
    <div className="card">
      <h3>When Omnex opens</h3>
      {toggles(OPEN_SWITCHES)}
      <h3>When Omnex closes</h3>
      {toggles(CLOSE_SWITCHES)}
      <p className="muted small">SignalRGB keeps running when Omnex closes. Omnex never downloads anything to start up.</p>
      <h3>Start commands on this PC</h3>
      <p className="muted small">Leave empty and Omnex finds them. Use full paths; a .cmd, .vbs or .ps1 script runs with its own program.</p>
      {COMMANDS.map((c) => (
        <label key={c.key} className="row" style={{ gap: 8 }}>
          <span style={{ minWidth: 190 }}>{c.label}</span>
          <input className="input" style={{ flex: 1 }} placeholder={`Automatic (for example ${c.example})`} defaultValue={raw[c.key] ?? ""} key={`${c.key}:${raw[c.key] ?? ""}`} onBlur={(e) => e.target.value.trim() !== (raw[c.key] ?? "") && void save(c.key, e.target.value.trim())} />
        </label>
      ))}
      <h3>Right now</h3>
      <p className="small">{lines(status.rows).map((l) => `${l.label} ${MARK[l.state]}`).join("   ") || "Nothing has started yet."}</p>
      <ul className="small" style={{ margin: "4px 0 8px 18px" }}>
        {status.rows.map((r) => (
          <li key={r.key}>
            {r.name}: {STATE_TEXT[r.state] ?? r.state}
            {r.detail && (r.state === "failed" || r.state === "missing") ? <span className="muted"> {r.detail}</span> : null}
          </li>
        ))}
      </ul>
      <div className="row">
        <button className="btn" disabled={status.running} onClick={() => void invoke<Status>("ready_run").then(setStatus).catch((e) => setMsg(errorText(e)))}>
          {status.running ? "Starting…" : "Start everything now"}
        </button>
        <button className="btn" onClick={() => void invoke<number>("ready_stop").then((n) => setMsg(n ? `Stopped ${n} program${n === 1 ? "" : "s"} Omnex started.` : "Nothing Omnex started is running.")).catch((e) => setMsg(errorText(e)))}>
          Stop what Omnex started
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}
