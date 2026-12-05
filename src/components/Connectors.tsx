// 5.8 (N104): connectors hub. Add an MCP server once; Omnex sets it up for Claude Code and Codex on every
// account (src-tauri/src/mcp.rs) and shows whether each one is connected.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";

interface Connector { name: string; kind: "stdio" | "http"; command: string; args: string[]; url: string; envKeys: string[] }
interface Status { connector: Connector; claude: string; codex: string }
interface Preset { id: string; label: string; note: string; c: Connector; env?: { key: string; label: string; help?: string }[]; folder?: boolean }

const PRESETS: Preset[] = [
  { id: "github", label: "GitHub", note: "Repos, issues and pull requests.", c: { name: "github", kind: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], url: "", envKeys: [] }, env: [{ key: "GITHUB_PERSONAL_ACCESS_TOKEN", label: "GitHub token", help: "github.com → Settings → Developer settings → Personal access tokens" }] },
  { id: "notion", label: "Notion", note: "Pages and databases. Sign in from Claude Code the first time (/mcp).", c: { name: "notion", kind: "http", command: "", args: [], url: "https://mcp.notion.com/mcp", envKeys: [] } },
  { id: "linear", label: "Linear", note: "Issues and projects. Sign in from Claude Code the first time (/mcp).", c: { name: "linear", kind: "http", command: "", args: [], url: "https://mcp.linear.app/mcp", envKeys: [] } },
  { id: "fetch", label: "Web pages", note: "Read any web page (needs uv installed).", c: { name: "fetch", kind: "stdio", command: "uvx", args: ["mcp-server-fetch"], url: "", envKeys: [] } },
  { id: "files", label: "A folder", note: "Read and write files in one folder you choose.", c: { name: "files", kind: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem"], url: "", envKeys: [] }, folder: true },
  { id: "custom", label: "Custom", note: "Any MCP server: a command, or an https address.", c: { name: "", kind: "stdio", command: "", args: [], url: "", envKeys: [] } },
];

const STATE_LABEL: Record<string, string> = { connected: "connected", failed: "can't connect", "needs sign-in": "needs sign-in", added: "added", missing: "not added" };

export function ConnectorsCard() {
  const [list, setList] = useState<Status[] | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [form, setForm] = useState<Connector & { argsText: string }>({ ...PRESETS[0].c, argsText: "" });
  const [env, setEnv] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => void invoke<Status[]>("mcp_list").then(setList).catch((e) => setMsg(errorText(e)));
  useEffect(load, []);
  const pick = (p: Preset) => { setPreset(p); setForm({ ...p.c, argsText: p.c.args.join(" ") }); setEnv({}); setMsg(null); };
  const add = async () => {
    setBusy(true); setMsg(null);
    try {
      const args = form.argsText.trim() ? form.argsText.trim().split(/\s+/) : [];
      if (preset?.folder && env.__folder) args.push(env.__folder);
      const pairs = Object.entries(env).filter(([k, v]) => k !== "__folder" && v.trim());
      const notes = await invoke<string[]>("mcp_add", { connector: { ...form, args }, env: pairs });
      setMsg(notes.length ? `Added, with notes: ${notes.join(" · ")}` : `Added to Claude Code and Codex on every account.`);
      setPreset(null);
      load();
    } catch (e) { setMsg(errorText(e)); }
    setBusy(false);
  };
  const remove = async (name: string) => {
    setBusy(true);
    try { await invoke("mcp_remove", { name }); load(); } catch (e) { setMsg(errorText(e)); }
    setBusy(false);
  };
  return (
    <div className="card connectors-card">
      <h3>Connectors</h3>
      <p className="muted small">Give Claude Code and Codex access to your tools (GitHub, Notion, Linear, web pages, a folder…). Add one here and Omnex sets it up for both, on this computer's sign-in and every saved account. Omnex keeps tokens in Windows' credential vault, but Claude Code and Codex also save them in plain text in their own settings files (~/.claude.json and ~/.codex/config.toml), because that is where they read them. Use tokens with only the access you need.</p>
      {list && list.length > 0 && (
        <div className="conn-list">
          {list.map((s) => (
            <div key={s.connector.name} className="row conn-row">
              <b className="grow">{s.connector.name}<small className="muted"> · {s.connector.kind === "http" ? s.connector.url : [s.connector.command, ...s.connector.args].join(" ")}</small></b>
              <span className={"badge" + (s.claude === "connected" ? " ok" : "")} title="Claude Code">Claude Code: {STATE_LABEL[s.claude] ?? s.claude}</span>
              <span className="badge" title="Codex">Codex: {STATE_LABEL[s.codex] ?? s.codex}</span>
              <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void remove(s.connector.name)}>Remove</button>
            </div>
          ))}
        </div>
      )}
      {list && list.length === 0 && !preset && <p className="small muted">No connectors yet.</p>}
      {!preset ? (
        <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {PRESETS.map((p) => <button key={p.id} className="btn btn-sm" onClick={() => pick(p)} title={p.note}>+ {p.label}</button>)}
        </div>
      ) : (
        <div className="conn-form">
          <p className="small"><b>{preset.label}</b> · <span className="muted">{preset.note}</span></p>
          <label className="ws-edit-field"><span>Name</span><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. my-database" /></label>
          {preset.id === "custom" && (
            <div className="seg" role="tablist" style={{ marginBottom: 8 }}>
              <button className={form.kind === "stdio" ? "on" : ""} onClick={() => setForm({ ...form, kind: "stdio" })}>Command</button>
              <button className={form.kind === "http" ? "on" : ""} onClick={() => setForm({ ...form, kind: "http" })}>Web address</button>
            </div>
          )}
          {form.kind === "http" ? (
            <label className="ws-edit-field"><span>Address</span><input className="input" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" /></label>
          ) : (
            <>
              <label className="ws-edit-field"><span>Command</span><input className="input" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder="npx" /></label>
              <label className="ws-edit-field"><span>Arguments</span><input className="input" value={form.argsText} onChange={(e) => setForm({ ...form, argsText: e.target.value })} placeholder="-y some-mcp-server" /></label>
            </>
          )}
          {preset.folder && <label className="ws-edit-field"><span>Folder</span><input className="input" value={env.__folder ?? ""} onChange={(e) => setEnv({ ...env, __folder: e.target.value })} placeholder="C:\\Users\\you\\Projects" /></label>}
          {(preset.env ?? []).map((v) => (
            <label key={v.key} className="ws-edit-field"><span>{v.label}{v.help && <small className="muted"> · {v.help}</small>}</span><input className="input" type="password" value={env[v.key] ?? ""} onChange={(e) => setEnv({ ...env, [v.key]: e.target.value })} /></label>
          ))}
          <div className="row" style={{ gap: 8 }}>
            <span className="grow" />
            <button className="btn btn-sm" disabled={busy} onClick={() => setPreset(null)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={busy || !form.name.trim()} onClick={() => void add()}>{busy ? "Adding…" : "Add connector"}</button>
          </div>
        </div>
      )}
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
