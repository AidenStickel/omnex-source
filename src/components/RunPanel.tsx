// 5.9: results of the code runner under an answer: output, tables, charts and the files the AI
// made (Word, Excel, PowerPoint, PDF...), with Open, Save as and Attach. Runs on its own for new
// answers when Code & files is on; older answers show their stored results or a Run button.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, type AttachmentInfo } from "../lib/api";
import { loadFiles, runAndStore, type StoredRun } from "../lib/codeRunner";
import { ChatImage } from "./ChatExtras";

const ICON: Record<string, string> = { docx: "📝", doc: "📝", xlsx: "📊", csv: "📊", pptx: "📽", pdf: "📕", png: "🖼", jpg: "🖼", svg: "🖼", txt: "📄", md: "📄", json: "🧾", html: "🌐" };
const icon = (name: string) => ICON[name.split(".").pop()?.toLowerCase() ?? ""] ?? "📄";
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function RunPanel(props: {
  messageId: string;
  code: string;
  /** Attachment ids in this chat (the runner's `files`), oldest first. */
  fileIds: string[];
  autoRun: boolean;
  /** Puts text in the message box (e.g. "fix this error"). */
  onAsk: (text: string) => void;
  /** Attaches a made file to the next message. */
  onAttach?: (a: AttachmentInfo) => void;
}) {
  const [run, setRun] = useState<StoredRun | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const started = useRef(false);

  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const files = await loadFiles(props.fileIds);
      setRun(await runAndStore(props.messageId, props.code, files));
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    invoke<StoredRun | null>("run_load", { messageId: props.messageId })
      .then((r) => {
        setRun(r);
        setLoaded(true);
        // Re-run when the stored result came from different code (the answer was edited or retried).
        if ((!r || r.code !== props.code) && props.autoRun && !started.current) {
          started.current = true;
          void go();
        }
      })
      .catch(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.messageId, props.code]);

  const act = (cmd: string, path: string, done?: (r: unknown) => void) =>
    void invoke(cmd, { path }).then((r) => done?.(r)).catch((e) => setMsg(errorText(e)));

  return (
    <div className="run-panel">
      <div className="run-head row">
        <span className="grow">
          <b>⚙ Code runner</b>{" "}
          <span className="muted small">
            {busy ? "running in the sealed sandbox…" : run ? `ran in ${(run.ms / 1000).toFixed(1)} s · no internet, only this chat's files` : loaded ? "not run yet" : ""}
          </span>
        </span>
        <button className="link-btn" onClick={() => setShowCode((v) => !v)}>{showCode ? "Hide code" : "Code"}</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => void go()}>{run ? "↻ Run again" : "▶ Run"}</button>
      </div>
      {showCode && <pre className="md-code run-code">{props.code}</pre>}
      {msg && <div className="alert alert-error small">{msg}</div>}
      {run?.error && (
        <div className="run-error">
          <pre>{run.error}</pre>
          <button className="btn btn-sm" onClick={() => props.onAsk(`The code runner stopped with this error:\n\n${run.error}\n\nPlease fix the code and run it again.`)}>Ask the AI to fix it</button>
        </div>
      )}
      {run?.stdout && <pre className="run-out">{run.stdout.trimEnd()}</pre>}
      {run?.tables.map((t, i) => (
        <div key={i} className="run-table-wrap">
          {t.title && <div className="small muted">{t.title}</div>}
          <table className="table run-table">
            <thead><tr>{t.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{t.rows.map((r, j) => <tr key={j}>{r.map((v, k) => <td key={k}>{v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)}</td>)}</tr>)}</tbody>
          </table>
          {t.total > t.rows.length && <div className="small muted">Showing {t.rows.length} of {t.total} rows.</div>}
        </div>
      ))}
      {run && run.charts.length > 0 && (
        <div className="run-charts">{run.charts.map((p) => <ChatImage key={p} path={p} alt="Chart" />)}</div>
      )}
      {run && run.files.length > 0 && (
        <ul className="run-files">
          {run.files.map((f) => (
            <li key={f.path} className="row">
              <span className="run-file-icon" aria-hidden>{icon(f.name)}</span>
              <span className="grow"><b>{f.name}</b> <span className="muted small">{size(f.size)}</span></span>
              <button className="btn btn-sm btn-primary" onClick={() => act("output_open", f.path)}>Open</button>
              <button className="btn btn-sm" onClick={() => act("output_save_as", f.path, (r) => r && setMsg(`Saved to ${r}`))}>Save as…</button>
              {props.onAttach && <button className="btn btn-sm btn-ghost" title="Attach to your next message" onClick={() => void invoke<AttachmentInfo>("output_attach", { path: f.path }).then((a) => props.onAttach!(a)).catch((e) => setMsg(errorText(e)))}>📎</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
