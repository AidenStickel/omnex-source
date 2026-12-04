// 5.10 (N149, N152): Run and preview, tests, files, terminal and the one editor for CLAUDE.md and
// AGENTS.md, as side panels of the Code page.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { CODE_EVENT, codeCall, type Environment, type Host, type Session } from "../../lib/code";
import { errorText } from "../../lib/api";
import { BrowserPanel, TerminalPanel } from "../ChatWorkbench";
import { Ico } from "./Ico";

interface Log { lines: [boolean, string][]; url?: string | null; exit?: number | null; running: boolean; command?: string; summary?: string | null }

function useRun(key: string | null, host: Host) {
  const [log, setLog] = useState<Log>({ lines: [], running: false });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const pull = () => void codeCall<Log>({ type: "runLog", key }, host).then((l) => { if (alive) setLog(l); }).catch(() => {});
    pull();
    if (host === "server") {
      const t = window.setInterval(pull, 1500);
      return () => { alive = false; window.clearInterval(t); };
    }
    const un = listen<{ kind: string; key: string; line?: string; err?: boolean; url?: string | null; exit?: number | null; summary?: string }>(CODE_EVENT, (e) => {
      const p = e.payload;
      if (p.kind !== "run" || p.key !== key) return;
      setLog((l) => ({
        ...l,
        lines: p.line !== undefined ? [...l.lines.slice(-2999), [!!p.err, p.line]] : l.lines,
        url: p.url ?? l.url,
        running: p.exit === undefined ? l.running || p.line !== undefined : false,
        exit: p.exit ?? l.exit,
        summary: p.summary ?? l.summary,
      }));
    });
    return () => { alive = false; void un.then((f) => f()); };
  }, [key, host]);
  return [log, setLog] as const;
}

function LogView({ lines }: { lines: [boolean, string][] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { void end.current?.scrollIntoView({ block: "end" }); }, [lines.length]);
  return (
    <pre className="cx-out cx-runlog">
      {lines.map(([e, l], i) => <span key={i} className={e ? "cx-del" : ""}>{l}{"\n"}</span>)}
      <div ref={end} />
    </pre>
  );
}

/** Run (dev server + preview in an Omnex pane) and Test, in the session's worktree or the folder. */
export function RunPanel(props: { env: Environment; session: Session | null; host: Host; kind: "run" | "test"; onClose: () => void }) {
  const owner = props.session?.id ?? props.env.id;
  const key = `${owner}:${props.kind}`;
  const [log, setLog] = useRun(key, props.host);
  const [err, setErr] = useState<string | null>(null);
  const [cmds, setCmds] = useState<{ run?: string | null; test?: string | null; detected: { run?: string | null; test?: string | null; kind: string; notes: string[] } } | null>(null);
  const [edit, setEdit] = useState<{ run: string; test: string } | null>(null);
  const [preview, setPreview] = useState(props.kind === "run");
  useEffect(() => {
    void codeCall<typeof cmds>({ type: "commands", envId: props.env.id }, props.host).then(setCmds).catch(() => {});
  }, [props.env.id, props.host]);
  const start = () => {
    setErr(null);
    setLog({ lines: [], running: true });
    void codeCall({ type: "run", envId: props.env.id, sessionId: props.session?.id ?? null, kind: props.kind }, props.host).catch((e) => { setErr(errorText(e)); setLog((l) => ({ ...l, running: false })); });
  };
  const command = props.kind === "test" ? cmds?.test : cmds?.run;
  return (
    <div className="cx-pane cx-runp">
      <div className="cx-pane-h">
        <b>{props.kind === "test" ? "Tests" : "Run and preview"}</b>
        <code className="cx-m cx-sm cx-ell">{command ?? "No command yet"}</code>
        <span className="cx-sp" />
        {log.running ? (
          <button className="cx-btn cx-sm" onClick={() => void codeCall({ type: "runStop", key }, props.host)}><Ico n="stop" s={13} /> Stop</button>
        ) : (
          <button className="cx-btn cx-sm cx-pri" onClick={start} disabled={!command}><Ico n={props.kind === "test" ? "test" : "play"} s={13} /> {props.kind === "test" ? "Run tests" : "Run"}</button>
        )}
        <button className="cx-ib" onClick={() => setEdit({ run: cmds?.run ?? "", test: cmds?.test ?? "" })} title="Commands"><Ico n="edit" s={15} /></button>
        <button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button>
      </div>
      {edit && (
        <div className="cx-pad cx-cmds">
          <p className="cx-m cx-sm">Omnex found {cmds?.detected.kind && cmds.detected.kind !== "unknown" ? `a ${cmds.detected.kind} project` : "these"}. Change them if needed; they're saved for this environment.</p>
          <label className="cx-lab cx-sm" htmlFor="cx-run-c">Start command</label>
          <input id="cx-run-c" className="cx-in cx-mono" value={edit.run} placeholder={cmds?.detected.run ?? "npm run dev"} onChange={(e) => setEdit({ ...edit, run: e.target.value })} />
          <label className="cx-lab cx-sm" htmlFor="cx-test-c">Test command</label>
          <input id="cx-test-c" className="cx-in cx-mono" value={edit.test} placeholder={cmds?.detected.test ?? "npm test"} onChange={(e) => setEdit({ ...edit, test: e.target.value })} />
          {cmds?.detected.notes.map((n) => <p key={n} className="cx-m cx-sm">{n}</p>)}
          <div className="cx-ap-b"><button className="cx-btn cx-sm" onClick={() => setEdit(null)}>Cancel</button><button className="cx-btn cx-sm cx-pri" onClick={() => void codeCall({ type: "commandsSave", envId: props.env.id, run: edit.run, test: edit.test }, props.host).then(() => codeCall<typeof cmds>({ type: "commands", envId: props.env.id }, props.host)).then((c) => { setCmds(c); setEdit(null); }).catch((e) => setErr(errorText(e)))}>Save</button></div>
        </div>
      )}
      {err && <p className="cx-err cx-pad">{err}</p>}
      {props.kind === "test" && log.summary && (
        <div className="cx-pad cx-testres">
          <b className={log.exit === 0 ? "cx-ok" : "cx-del"}>{log.summary}</b>
          {log.exit !== 0 && log.exit != null && props.session && !props.session.finished && (
            <button className="cx-btn cx-sm cx-pri" onClick={() => {
              const tail = log.lines.slice(-80).map(([, l]) => l).join("\n");
              const fence = "```";
              void codeCall({ type: "send", id: props.session!.id, text: `The tests failed (${log.summary}). Here is the end of the output:\n${fence}\n${tail}\n${fence}\nFind the cause and fix it, then run the tests again.` }, props.host).then(() => setErr(null)).catch((e) => setErr(errorText(e)));
            }}>Send the failure to the agent</button>
          )}
        </div>
      )}
      {props.kind === "run" && log.url && props.host === "local" && (
        <div className="cx-prevbar">
          <Ico n="globe" s={13} /><code>{log.url}</code><span className="cx-sp" />
          <button className="cx-btn cx-sm" onClick={() => setPreview((p) => !p)}>{preview ? "Show the log" : "Show the preview"}</button>
          <button className="cx-ib cx-sm" onClick={() => void invoke("plugin:opener|open_url", { url: log.url })} title="Open in your browser"><Ico n="open" s={13} /></button>
        </div>
      )}
      <div className="cx-pane-b cx-runbody">
        {props.kind === "run" && log.url && preview && props.host === "local" ? <BrowserPanel start={log.url} /> : log.lines.length ? <LogView lines={log.lines} /> : <p className="cx-m cx-pad">{log.running ? "Starting…" : props.kind === "test" ? "Run the tests to see the results here." : "Run starts the project and shows the page here once it's up."}</p>}
      </div>
    </div>
  );
}

export function FilesPanel(props: { env: Environment; session: Session | null; host: Host; onClose: () => void; onMention?: (p: string) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<{ path: string; dir: boolean }[]>([]);
  const [root, setRoot] = useState("");
  const [view, setView] = useState<{ path: string; text: string } | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => void codeCall<{ root: string; items: { path: string; dir: boolean }[] }>({ type: "files", envId: props.env.id, sessionId: props.session?.id ?? null, q }, props.host).then((r) => { setItems(r.items); setRoot(r.root); }).catch(() => {}), 150);
    return () => window.clearTimeout(t);
  }, [q, props.env.id, props.session?.id, props.host]);
  const sep = root.includes("\\") ? "\\" : "/";
  return (
    <div className="cx-pane">
      <div className="cx-pane-h"><b>Files</b><code className="cx-m cx-sm cx-ell">{root}</code><span className="cx-sp" /><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button></div>
      <label className="cx-cmd cx-pad2"><Ico n="search" s={14} /><input placeholder="Find a file" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a file" /></label>
      <div className="cx-pane-b">
        {view ? (
          <>
            <div className="cx-prevbar"><button className="cx-ib cx-sm" onClick={() => setView(null)} aria-label="Back"><Ico n="chevL" s={13} /></button><code>{view.path}</code></div>
            <pre className="cx-out">{view.text}</pre>
          </>
        ) : (
          items.map((i) => (
            <button key={i.path} className="cx-sess" onClick={() => {
              if (i.dir) { setQ(i.path + "/"); return; }
              if (props.host !== "local") return;
              const full = root + sep + i.path.replace(/\//g, sep);
              void invoke<{ kind: string; text?: string }>("file_preview", { path: full }).then((p) => setView({ path: i.path, text: p.kind === "text" ? p.text ?? "" : `(${p.kind} file)` })).catch(() => void invoke("file_open", { path: full, reveal: false }));
            }} title={i.path}>
              <Ico n={i.dir ? "folder" : "docs"} s={14} /><span className="cx-st">{i.path}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function TermPanel(props: { cwd: string; onClose: () => void }) {
  return (
    <div className="cx-pane cx-termp">
      <div className="cx-pane-h"><b>Terminal</b><code className="cx-m cx-sm cx-ell">{props.cwd}</code><span className="cx-sp" /><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button></div>
      <div className="cx-pane-b cx-termbody"><TerminalPanel folder={props.cwd} hidden={false} /></div>
    </div>
  );
}

/** One editor keeps CLAUDE.md and AGENTS.md in step, with parts only one agent reads. */
export function InstructionsPanel(props: { env: Environment; host: Host; onClose: () => void }) {
  const [v, setV] = useState<{ shared: string; claude: string; codex: string; note?: string | null; folder: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void codeCall<typeof v>({ type: "instructions", envId: props.env.id }, props.host).then(setV).catch((e) => setErr(errorText(e)));
  }, [props.env.id, props.host]);
  return (
    <div className="cx-pane">
      <div className="cx-pane-h"><b>Instructions</b><span className="cx-m cx-sm">CLAUDE.md and AGENTS.md</span><span className="cx-sp" /><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button></div>
      <div className="cx-pane-b cx-pad">
        {err && <p className="cx-err">{err}</p>}
        {v && (
          <>
            {v.note && <p className="cx-warnmsg">{v.note}</p>}
            <label className="cx-lab" htmlFor="cx-ins-s">For both agents</label>
            <textarea id="cx-ins-s" className="cx-in cx-ta cx-mono" rows={12} value={v.shared} onChange={(e) => { setSaved(false); setV({ ...v, shared: e.target.value }); }} placeholder="How to build and test, the code style, what to avoid…" />
            <label className="cx-lab" htmlFor="cx-ins-c">Claude Code only <span className="cx-m">(CLAUDE.md)</span></label>
            <textarea id="cx-ins-c" className="cx-in cx-ta cx-mono" rows={4} value={v.claude} onChange={(e) => { setSaved(false); setV({ ...v, claude: e.target.value }); }} />
            <label className="cx-lab" htmlFor="cx-ins-x">Codex only <span className="cx-m">(AGENTS.md)</span></label>
            <textarea id="cx-ins-x" className="cx-in cx-ta cx-mono" rows={4} value={v.codex} onChange={(e) => { setSaved(false); setV({ ...v, codex: e.target.value }); }} />
            <div className="cx-ap-b">
              <span className="cx-m cx-sm">Saved in {v.folder}</span>
              <span className="cx-sp" />
              <button className="cx-btn cx-pri" onClick={() => void codeCall({ type: "instructionsSave", envId: props.env.id, shared: v.shared, claude: v.claude, codex: v.codex }, props.host).then(() => setSaved(true)).catch((e) => setErr(errorText(e)))}>{saved ? "Saved" : "Save both files"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
