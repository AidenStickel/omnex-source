// Knowledge Base (65) + Semantic Search (66).

import { useCallback, useEffect, useState } from "react";
import { errorText, knowledge, type ChunkHit, type KbDocument, type Project } from "../lib/api";
import { DrivePanel } from "./DrivePanel";

export function KnowledgePanel({ project }: { project: Project }) {
  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ChunkHit[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    knowledge.documents(project.id).then(setDocs).catch((e) => setMsg(errorText(e)));
  }, [project.id]);
  useEffect(load, [load]);

  const totalChunks = docs.reduce((a, d) => a + d.chunkCount, 0);
  const embedded = docs.reduce((a, d) => a + d.embeddedChunks, 0);

  async function add() {
    try {
      const added = await knowledge.add(project.id);
      if (added.length) setMsg(`Added ${added.length} document(s).`);
      load();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function index() {
    setBusy(true);
    setMsg("Building meaning index with the local Ollama embedding model…");
    try {
      const r = await knowledge.buildIndex(project.id);
      setMsg(`Indexed ${r.embedded} passage(s) with ${r.model}.${r.remaining ? ` ${r.remaining} remaining; run again to continue.` : ""}`);
      load();
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
  }

  async function search() {
    if (!query.trim()) return;
    try {
      const r = await knowledge.search(project.id, query);
      setHits(r.hits);
      setNote(r.semanticNote);
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <>
      {/* 5.9: Google Drive in Projects. */}
      <DrivePanel projectId={project.id} onChanged={load} />
      <div className="card">
        <h3>Documents</h3>
        <p className="muted small">
          Add PDF, Word, Excel, PowerPoint, text, Markdown, CSV, JSON, HTML or code files. Omnex splits them into passages and, when you chat in this project,
          includes the few passages most relevant to your message. They are fenced and labeled as reference data, not
          instructions. {project.docsCloudAllowed ? "Cloud models may receive excerpts (change this in Profile)." : "Excerpts are sent to local models only."}
        </p>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void add()}>
            + Add documents…
          </button>
          <button className="btn" onClick={() => void index()} disabled={busy || totalChunks === 0}>
            {busy ? "Indexing…" : "Build meaning index"}
          </button>
          <span className="muted small">
            {docs.length} docs · {totalChunks} passages · {embedded} with meaning vectors
          </span>
        </div>
        <table className="table">
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td>📄 {d.name}</td>
                <td className="muted small">{Math.max(1, Math.round(d.sizeBytes / 1024))} KB</td>
                <td className="muted small">
                  {d.chunkCount} passages{d.embeddedChunks ? ` · ${d.embeddedChunks} indexed` : ""}
                </td>
                <td>
                  <button className="link-btn danger-text" onClick={() => void knowledge.remove(d.id).then(load).catch((e) => setMsg(errorText(e)))}>
                    remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {msg && <p className="muted small">{msg}</p>}
      </div>
      <div className="card">
        <h3>Search the knowledge base</h3>
        <div className="row">
          <input
            className="input grow"
            value={query}
            placeholder="Search by keyword or meaning"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void search()}
          />
          <button className="btn" onClick={() => void search()}>
            Search
          </button>
        </div>
        {note && <p className="muted small">{note}</p>}
        {hits?.length === 0 && <p className="muted">No matches.</p>}
        {hits?.map((h) => (
          <div key={h.chunkId} className="kb-hit">
            <div className="msg-meta">
              {h.documentName} · part {h.idx + 1} <span className="badge">{h.matchedBy}</span>
            </div>
            <div className="small">{h.content.length > 500 ? h.content.slice(0, 500) + "…" : h.content}</div>
          </div>
        ))}
      </div>
    </>
  );
}
