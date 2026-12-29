// 5.14 (N187): under an answer, the library passages it was given (article, archive, date) with a small Read
// button that opens the whole article from the archive on this PC. Article text is shown as plain text.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { archiveAge, dateLabel, sourceLine, type LibraryArticle, type LibraryPassage } from "../lib/library";

function Reader(props: { passage: LibraryPassage; onClose: () => void }) {
  const [art, setArt] = useState<LibraryArticle | null>(null);
  const [err, setErr] = useState("");
  const { file, path } = props.passage;
  useEffect(() => {
    let live = true;
    invoke<LibraryArticle>("library_article", { file, path }).then((a) => live && setArt(a)).catch((e) => live && setErr(errorText(e)));
    return () => {
      live = false;
    };
  }, [file, path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [props]);
  const age = archiveAge(art?.date ?? props.passage.date);
  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Read ${props.passage.title}`} onMouseDown={(e) => e.stopPropagation()} style={{ width: "min(760px, 94vw)", maxHeight: "86vh", display: "flex", flexDirection: "column" }}>
        <h2>{art?.title ?? props.passage.title}</h2>
        <p className="muted small">
          {art?.archive ?? props.passage.archive} · {dateLabel(art?.date ?? props.passage.date)}
          {age && <span className="tone-warn"> · {age}, so newer facts may be missing</span>}
        </p>
        <div style={{ overflow: "auto", flex: 1, paddingRight: 6 }}>
          {!art && !err && <p className="muted small">Opening the article…</p>}
          {err && <p className="small tone-warn" role="alert">{err}</p>}
          {art?.paragraphs.map((t, i) => <p key={i} style={{ margin: "0 0 10px" }}>{t}</p>)}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={props.onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function LibraryPassages(props: { passages: LibraryPassage[] }) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<LibraryPassage | null>(null);
  return (
    <div className="lib-sources" style={{ marginTop: 8 }}>
      <button className="link-btn small" aria-expanded={open} onClick={() => setOpen(!open)}>
        📚 From your library ({props.passages.length})
      </button>
      {open && (
        <ol className="small" style={{ margin: "6px 0 0", paddingLeft: 20 }}>
          {props.passages.map((p, i) => (
            <li key={`${p.file}/${p.path}/${i}`} style={{ marginBottom: 6 }}>
              <div className="row" style={{ gap: 8, alignItems: "baseline" }}>
                <strong className="grow">{sourceLine(p)}</strong>
                <button className="btn btn-sm btn-ghost" onClick={() => setReading(p)} title="Open the whole article (works offline)">Read</button>
              </div>
              <div className="muted" style={{ whiteSpace: "pre-wrap" }}>{p.text.length > 320 ? `${p.text.slice(0, 320)}…` : p.text}</div>
            </li>
          ))}
        </ol>
      )}
      {reading && <Reader passage={reading} onClose={() => setReading(null)} />}
    </div>
  );
}
