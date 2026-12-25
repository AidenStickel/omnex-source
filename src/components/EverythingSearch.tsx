// N195: Search everything you own. One box for chats, notes, files, documents, learned pages and the Library.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE, requestOpenConversation } from "../lib/api";
import {
  canSearch, EVERYTHING_QUERY, KIND_ORDER, kindLabel, openTarget, setPendingEverything, snippetParts, statusLine,
  type EverythingHit, type EverythingKind, type EverythingResult, type EverythingStatus,
} from "../lib/everything";

export function openEverythingHit(h: Pick<EverythingHit, "kind" | "openId">) {
  const t = openTarget(h);
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: t.page }));
  if (t.conversationId) window.setTimeout(() => requestOpenConversation(t.conversationId), 150);
}

/** Opens History → Everything with these words in the box. */
export function searchEverythingFor(q: string) {
  setPendingEverything(q);
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "history" }));
  window.setTimeout(() => window.dispatchEvent(new Event(EVERYTHING_QUERY)), 50);
}

export function Snippet({ text }: { text: string }) {
  return <>{snippetParts(text).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

export function EverythingSearch({ initialQuery = "" }: { initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery);
  const [kinds, setKinds] = useState<EverythingKind[]>([]);
  const [res, setRes] = useState<EverythingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState<EverythingStatus | null>(null);
  const seq = useRef(0);

  const loadStatus = () => invoke<EverythingStatus>("search_status").then(setStatus).catch(() => {});
  useEffect(() => {
    void loadStatus();
    const t = window.setInterval(loadStatus, 5000);
    return () => window.clearInterval(t);
  }, []);

  // Results follow the typing (a short pause first), so there is no Search button to press.
  useEffect(() => {
    if (!canSearch(q)) { setRes(null); return; }
    const n = ++seq.current;
    const h = window.setTimeout(() => {
      setBusy(true);
      setErr(null);
      invoke<EverythingResult>("search_everything", { query: q, kinds, limit: 50 })
        .then((r) => { if (n === seq.current) setRes(r); })
        .catch((e) => { if (n === seq.current) setErr(errorText(e)); })
        .finally(() => { if (n === seq.current) setBusy(false); });
    }, 200);
    return () => window.clearTimeout(h);
  }, [q, kinds]);

  const toggle = (k: EverythingKind) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));

  return (
    <div className="card">
      <div className="row">
        <input className="input grow" autoFocus placeholder="Search chats, notes, files, documents, learned pages and the Library" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search everything" />
        {busy && <span className="muted small">Searching…</span>}
      </div>
      <div className="row wrap" role="group" aria-label="Only show">
        {KIND_ORDER.map((k) => (
          <button key={k} className={`chip${kinds.includes(k) ? " on" : ""}`} aria-pressed={kinds.includes(k)} onClick={() => toggle(k)}>{kindLabel(k)}</button>
        ))}
      </div>
      {status && <p className="muted small">{statusLine(status)}</p>}
      {err && <div className="alert alert-error">{err}</div>}
      {res?.meaningNote && <p className="muted small">{res.meaningNote}</p>}
      {res && (
        <>
          <p className="muted small">{res.hits.length} result{res.hits.length === 1 ? "" : "s"} in {res.tookMs} ms</p>
          <ul className="history-list">
            {res.hits.map((h) => (
              <li key={h.id} className="history-row">
                <span className="chip static">{kindLabel(h.kind)}</span>
                <button className="history-open grow" onClick={() => openEverythingHit(h)}>
                  <span className="conv-title">{h.title || "(untitled)"}</span>
                  <span className="muted small"><Snippet text={h.snippet} /></span>
                  {h.at > 0 && <span className="muted small">{new Date(h.at).toLocaleDateString()}{h.matchedBy !== "keyword" ? " · found by meaning" : ""}</span>}
                </button>
              </li>
            ))}
            {res.hits.length === 0 && <li className="muted">Nothing matches.</li>}
          </ul>
        </>
      )}
      {status && <EverythingSettings status={status} onSaved={loadStatus} />}
    </div>
  );
}

function EverythingSettings({ status, onSaved }: { status: EverythingStatus; onSaved: () => void }) {
  const [skip, setSkip] = useState(status.skip);
  const [url, setUrl] = useState(status.embedUrl);
  const [model, setModel] = useState(status.model);
  const [msg, setMsg] = useState<string | null>(null);
  const save = (args: Record<string, unknown>, done: string) => {
    setMsg(null);
    invoke("search_settings_set", { meaning: null, embedUrl: null, embedModel: null, skip: null, paused: null, ...args })
      .then(() => { setMsg(done); onSaved(); })
      .catch((e) => setMsg(errorText(e)));
  };
  return (
    <details className="small">
      <summary>Search settings</summary>
      <div className="row wrap">
        <button className="btn btn-sm" onClick={() => void invoke("search_update_now").then(() => setMsg("Updating now.")).catch((e) => setMsg(errorText(e)))}>Update now</button>
        <button className="btn btn-sm" onClick={() => save({ paused: !status.paused }, status.paused ? "Indexing resumed." : "Indexing paused.")}>{status.paused ? "Resume indexing" : "Pause indexing"}</button>
        <button className="btn btn-sm" onClick={() => void invoke("search_rebuild").then(() => { setMsg("Rebuilding the index."); onSaved(); }).catch((e) => setMsg(errorText(e)))}>Rebuild index</button>
      </div>
      <p className="muted small">The index stays on this PC, in the Omnex data folder. It is a copy: rebuilding it never changes your chats, notes or files. Indexing stops in Game mode.</p>
      <label className="small">Folders to skip, one per line (a folder path, or a project or chat folder name)</label>
      <textarea className="input" rows={3} value={skip} onChange={(e) => setSkip(e.target.value)} placeholder={"D:/Taxes\nPrivate"} aria-label="Folders to skip" />
      <p className="muted small">Always skipped: {status.alwaysSkipped.join(", ")} work folders.</p>
      <button className="btn btn-sm" onClick={() => save({ skip }, "Saved. Skipped folders leave the index on the next update.")}>Save folders</button>
      <hr />
      <label className="row small">
        <input type="checkbox" checked={status.meaning} onChange={(e) => save({ meaning: e.target.checked }, e.target.checked ? "Meaning search on." : "Meaning search off.")} />
        Search by meaning too (needs an embedding model on this PC)
      </label>
      <div className="row wrap">
        <input className="input grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Embedding server (empty = Ollama), e.g. http://127.0.0.1:1234/v1" aria-label="Embedding server" />
        <input className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="nomic-embed-text" aria-label="Embedding model" />
        <button className="btn btn-sm" onClick={() => save({ embedUrl: url, embedModel: model }, "Saved. A new model builds its meaning index again.")}>Save</button>
      </div>
      <p className="muted small">Any server on this PC with /v1/embeddings works: Ollama, LM Studio or llama.cpp. Your words never leave this PC.</p>
      {msg && <p className="muted small" role="status">{msg}</p>}
    </details>
  );
}
