// 5.9: Office add-ins. Omnex inside Excel, Word and PowerPoint (a task pane on the Home tab).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../lib/api";
import { askYes } from "../lib/ask";
import { ModelPicker } from "./ModelPicker";

interface Status { installed: boolean; port: number | null; code: string; model: string }

export function OfficeSettings() {
  const [s, setS] = useState<Status | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const load = () => void invoke<Status>("office_status").then(setS).catch((e) => setMsg(errorText(e)));
  useEffect(load, []);
  if (!s) return null;
  return (
    <div className="card">
      <h3>Office add-ins</h3>
      <p className="muted small">
        Use Omnex inside Excel, Word and PowerPoint: ask about your selection and insert the answer (tables go into cells in Excel).
        The add-in talks only to Omnex on this computer{s.port ? ` (port ${s.port})` : ""}, which must be open.
      </p>
      <div className="row wrap">
        {s.installed ? (
          <button className="btn btn-sm" onClick={() => void invoke("office_uninstall").then(() => { setMsg("Removed from Office."); load(); }).catch((e) => setMsg(errorText(e)))}>Remove from Office</button>
        ) : (
          <button className="btn btn-sm btn-primary" onClick={() => void invoke<string>("office_install").then((m) => { setMsg(m); load(); }).catch((e) => setMsg(errorText(e)))}>Install in Excel, Word and PowerPoint</button>
        )}
        <span className="small">Pairing code: <code className="mono">{show ? s.code : "••••••••••••"}</code></span>
        <button className="btn btn-sm btn-ghost" onClick={() => setShow((v) => !v)}>{show ? "Hide" : "Show"}</button>
        <button className="btn btn-sm btn-ghost" onClick={() => void navigator.clipboard.writeText(s.code).then(() => setMsg("Code copied. Paste it into the Omnex pane in Office once."))}>Copy</button>
        {/* 5.12 (CORE-28): replace a code that leaked. */}
        <button className="btn btn-sm btn-ghost" onClick={() => void askYes("Make a new pairing code? The Office add-in needs the new code before it works again.").then((ok) => { if (ok) void invoke<string>("office_new_code").then(() => { setMsg("New code made. Paste it into the Omnex pane in Office."); load(); }).catch((e) => setMsg(errorText(e))); })}>New code</button>
      </div>
      <label className="row small">
        AI for Office
        <ModelPicker value={s.model || "claude-cli::sonnet"} onChange={(v) => void api.settingsSet("office.model", v).then(load)} />
      </label>
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
