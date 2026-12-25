// N198 Tool kits: one kit per project, turned on with one click. Loaded only when the tab opens.
// Rules: src/lib/kits.ts. Rust: src-tauri/src/kits.rs.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import { CRITICS, archiveLine, kitSummary, tokenLine, toolLine, type Applied, type KitStatus, type KitView, type ToolState } from "../lib/kits";

export default function KitPanel({ projectId }: { projectId: string }) {
  const [kits, setKits] = useState<KitView[]>([]);
  const [status, setStatus] = useState<KitStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => setStatus(await invoke<KitStatus>("kit_status", { projectId }));
  useEffect(() => {
    setStatus(null); setNotice(""); setError("");
    void invoke<KitView[]>("kit_list").then(setKits).catch(e => setError(errorText(e)));
    void load().catch(e => setError(errorText(e)));
  }, [projectId]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await f(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const turn = (kitId: string | null) => run(async () => {
    const a = await invoke<Applied>("kit_set", { projectId, kitId });
    const added = [...a.addedTemplates.map(t => `template “${t}”`), ...a.addedPersonas.map(p => `persona “${p}”`)];
    setNotice(a.kit ? `Turned on.${added.length ? ` Added ${added.join(", ")}.` : ""}` : "Turned off. Tools stay set up.");
    await load();
  });
  const addTool = (t: ToolState) => run(async () => {
    if (t.page) { window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: t.page })); return; }
    const notes = await invoke<string[]>("mcp_add", { connector: { name: t.name, kind: "stdio", command: t.command ?? "", args: t.args ?? [], url: "", envKeys: [] }, env: [] });
    setNotice(notes.length ? notes.join(" ") : `${t.name} is set up for Claude Code and Codex.`);
    await load();
  });
  const on = status?.kit?.kit.id ?? null;
  const critics = (ids: string[]) => ids.map(id => CRITICS.find(c => c.id === id)?.name ?? id).join(", ");

  return <section>
    <p className="muted small">A kit gives this project a prompt, tools, Library archives, saved prompts and critics. One kit per project. Nothing installs by itself.</p>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {notice && <p role="status">{notice}</p>}
    {status?.kit && <div className="card">
      <div className="row"><h3 className="grow">{status.kit.kit.name} is on</h3><button className="btn btn-sm" disabled={busy} onClick={() => void turn(null)}>Turn off</button></div>
      <p className="small">{kitSummary(status)} {tokenLine(status.kit.cost)}.</p>
      {status.warning && <div className="alert alert-warn" role="alert">{status.warning}</div>}
      {status.tools.length > 0 && <><h4>Tools</h4>{status.tools.map(t => <div className="row small" key={t.name}><span className="grow"><strong>{t.name}</strong> · {t.about} · {toolLine(t)}</span>{!t.present && <button className="btn btn-sm" disabled={busy} onClick={() => void addTool(t)}>{t.page ? "Open" : "Add"}</button>}</div>)}</>}
      {status.skills.length > 0 && <><h4>Skills</h4>{status.skills.map(s => <p className="small" key={s.name}><strong>{s.name}</strong> · {s.present ? "Installed" : "Not installed (Skills store)"}</p>)}</>}
      {status.archives.length > 0 && <><h4>Library archives</h4>{status.archives.map(a => <p className="small" key={a.name}>{a.title} · {archiveLine(a)}</p>)}{status.archives.some(a => !a.present) && <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "library" }))}>Open Library</button>}</>}
      {status.kit.kit.checks.length > 0 && <p className="small">Checks for Code projects: <code>{status.kit.kit.checks.join(" · ")}</code>. Set one on the Code page; it runs only after you approve it.</p>}
      {status.kit.kit.critics.length > 0 && <p className="small">Critics: {critics(status.kit.kit.critics)}. On the Code page they run after the check passes.</p>}
    </div>}
    <div className="grid">{kits.map(k => <div className="card" key={k.kit.id}>
      <h3>{k.kit.name}</h3>
      <p className="small">{k.kit.about}</p>
      <p className="small muted">{tokenLine(k.cost)} · {k.kit.tools.length} tool{k.kit.tools.length === 1 ? "" : "s"} · {k.kit.library.length} archives · {k.kit.prompts.length} saved prompts</p>
      <button className="btn btn-sm btn-primary" disabled={busy || on === k.kit.id} onClick={() => void turn(k.kit.id)}>{on === k.kit.id ? "On" : on ? "Switch to this kit" : "Turn on"}</button>
    </div>)}</div>
  </section>;
}
