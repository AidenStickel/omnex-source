// N205: Omnex as a tool for other AIs (src-tauri/src/mcp_server.rs). Switch the server on, add a
// program (Claude Code, Pi, …), tick what it may read, copy its key once. Loaded lazily.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, workspaces } from "../lib/api";
import { askYes } from "../lib/ask";
import { blankProgram, claudeCommand, hiddenProjects, programLine, serverLine, type ProjectLite, type ToolProgram, type ToolServerStatus } from "../lib/mcpServer";

type Draft = ReturnType<typeof blankProgram> & { id?: string };

export default function OmnexToolServer() {
  const [st, setSt] = useState<ToolServerStatus | null>(null);
  const [projects, setProjects] = useState<ProjectLite[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [shown, setShown] = useState<{ name: string; key: string } | null>(null);
  const [port, setPort] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () =>
    void invoke<ToolServerStatus>("mcp_server_status")
      .then((s) => { setSt(s); setPort(String(s.port)); })
      .catch((e) => setMsg(errorText(e)));
  useEffect(() => {
    load();
    workspaces.projects().then((ps) => setProjects(ps.map((p) => ({ id: p.id, name: p.name, offlineOnly: p.offlineOnly })))).catch(() => {});
  }, []);

  const run = async (f: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await f(); } catch (e) { setMsg(errorText(e)); }
    setBusy(false);
  };
  const toggle = (on: boolean) => run(async () => {
    const p = Number(port);
    setSt(await invoke<ToolServerStatus>("mcp_server_set", { enabled: on, port: Number.isInteger(p) && p > 0 ? p : null }));
  });
  const save = () => run(async () => {
    if (!draft) return;
    const r = await invoke<{ client: ToolProgram; key: string | null }>("mcp_server_client_save", { client: draft });
    if (r.key) setShown({ name: r.client.name, key: r.key });
    setDraft(null);
    load();
  });
  const newKey = (p: ToolProgram) => run(async () => {
    if (!(await askYes(`Make a new key for ${p.name}? The old key stops working at once.`))) return;
    const r = await invoke<{ client: ToolProgram; key: string | null }>("mcp_server_client_new_key", { id: p.id });
    if (r.key) setShown({ name: r.client.name, key: r.key });
  });
  const remove = (p: ToolProgram) => run(async () => {
    if (!(await askYes(`Remove ${p.name}? Its key stops working at once.`))) return;
    await invoke("mcp_server_client_remove", { id: p.id });
    load();
  });
  const setUpPi = (key: string) => run(async () => {
    const dir = await invoke<string>("mcp_server_pi_setup", { key });
    setMsg(`Saved for Pi in ${dir}. Start Pi again to load Omnex's tools.`);
  });
  const copy = (t: string) => void navigator.clipboard.writeText(t).then(() => setMsg("Copied.")).catch(() => setMsg("Couldn't copy; select the text instead."));

  if (!st) return <div className="card connectors-card"><h3>Omnex as a tool</h3><p className="muted small">{msg ?? "Loading…"}</p></div>;
  const hidden = draft ? hiddenProjects(draft, projects) : [];
  return (
    <div className="card connectors-card">
      <div className="row">
        <h3 className="grow">Omnex as a tool for other AIs</h3>
        <label className="row toggle small" title="Listens on this PC only (127.0.0.1). Programs need their own key.">
          <input type="checkbox" checked={st.enabled} disabled={busy} onChange={(e) => void toggle(e.target.checked)} /> On
        </label>
      </div>
      <p className="muted small">Let Claude Code, Pi and other programs on this PC search your notes, library, project documents and tasks, so you don't set them up in every program. Each program gets its own key and reads only what you tick. Offline-only projects stay hidden from programs that use cloud AI. Programs can only ask to add notes; you press Allow in the Inbox.</p>
      <p className="small">{serverLine(st)}</p>
      <label className="ws-edit-field" style={{ maxWidth: 200 }}><span>Port</span><input className="input" inputMode="numeric" value={port} disabled={busy} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} onBlur={() => st.enabled && Number(port) !== st.port && void toggle(true)} /></label>

      {st.clients.length > 0 && (
        <div className="conn-list">
          {st.clients.map((p) => (
            <div key={p.id} className="row conn-row">
              <b className="grow">{p.name}<small className="muted"> · {programLine(p, projects)}</small></b>
              <button className="btn btn-sm" disabled={busy} onClick={() => setDraft({ ...p })}>Edit</button>
              <button className="btn btn-sm" disabled={busy} onClick={() => void newKey(p)}>New key</button>
              <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void remove(p)}>Remove</button>
            </div>
          ))}
        </div>
      )}

      {shown && (
        <div className="conn-form">
          <p className="small"><b>Key for {shown.name}</b> · <span className="muted">shown once. Omnex keeps only a fingerprint of it.</span></p>
          <div className="row" style={{ gap: 6 }}><code className="grow" style={{ wordBreak: "break-all" }}>{shown.key}</code><button className="btn btn-sm" onClick={() => copy(shown.key)}>Copy</button></div>
          <p className="small muted">Claude Code (a terminal on this PC):</p>
          <div className="row" style={{ gap: 6 }}><code className="grow small" style={{ wordBreak: "break-all" }}>{claudeCommand(st.url, shown.key)}</code><button className="btn btn-sm" onClick={() => copy(claudeCommand(st.url, shown.key))}>Copy</button></div>
          <p className="small muted">Pi has no MCP of its own. Omnex can save a small Pi extension and this key in ~/.pi/agent:</p>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-sm" disabled={busy} onClick={() => void setUpPi(shown.key)}>Set up Pi</button>
            <span className="grow small muted">Other programs: address {st.url}, header Authorization: Bearer (the key).</span>
            <button className="btn btn-sm btn-ghost" onClick={() => setShown(null)}>Done</button>
          </div>
        </div>
      )}

      {draft ? (
        <div className="conn-form">
          <label className="ws-edit-field"><span>Program name</span><input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Claude Code, Pi" /></label>
          <label className="row toggle small"><input type="checkbox" checked={draft.cloud} onChange={(e) => setDraft({ ...draft, cloud: e.target.checked })} /> It uses cloud AI (Claude, ChatGPT…). Untick only for a home AI.</label>
          <p className="small muted">It may read:</p>
          <label className="row toggle small"><input type="checkbox" checked={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.checked })} /> Notes</label>
          <label className="row toggle small"><input type="checkbox" checked={draft.library} onChange={(e) => setDraft({ ...draft, library: e.target.checked })} /> Offline library</label>
          <label className="row toggle small"><input type="checkbox" checked={draft.tasks} onChange={(e) => setDraft({ ...draft, tasks: e.target.checked })} /> Task status (in the projects below)</label>
          {projects.map((p) => (
            <label key={p.id} className="row toggle small">
              <input type="checkbox" checked={draft.projects.includes(p.id)} onChange={(e) => setDraft({ ...draft, projects: e.target.checked ? [...draft.projects, p.id] : draft.projects.filter((x) => x !== p.id) })} /> Project: {p.name}{p.offlineOnly ? " (offline only)" : ""}
            </label>
          ))}
          {hidden.length > 0 && <p className="small tone-warn">Hidden anyway while it uses cloud AI: {hidden.join(", ")}.</p>}
          <label className="row toggle small"><input type="checkbox" checked={draft.write} onChange={(e) => setDraft({ ...draft, write: e.target.checked })} /> It may ask to add notes (you allow each one)</label>
          <div className="row" style={{ gap: 8 }}>
            <span className="grow" />
            <button className="btn btn-sm" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={busy || !draft.name.trim()} onClick={() => void save()}>{draft.id ? "Save" : "Add and show key"}</button>
          </div>
        </div>
      ) : (
        <div className="row" style={{ gap: 6, marginTop: 8 }}>
          <button className="btn btn-sm" disabled={busy} onClick={() => { setShown(null); setDraft(blankProgram()); }}>+ Add a program</button>
        </div>
      )}
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
