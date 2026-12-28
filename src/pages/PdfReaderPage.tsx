// 5.9: PDF reader with highlights. Open a PDF, read it page by page, select text and highlight it (saved
// for that file), add a note, and ask the AI about any highlight. pdf.js renders on this PC.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE, requestOpenConversation } from "../lib/api";
import { PREFILL_COMPOSER } from "../components/MissionControl";
import { PDF_RECENT_KEY, readRecentPdfs, rememberPdf } from "../lib/libHome";
import "../pills-libai.css";

interface Rect { x: number; y: number; w: number; h: number }
interface Highlight { id: string; page: number; text: string; note: string; color: string; rects: Rect[]; at: number }
interface Doc { path: string; name: string }
// 5.12 (AUTO-02): pdfjs 6 destroys a document through its loading task.
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<unknown>; loadingTask: { destroy: () => Promise<void> } };

const COLORS = ["#fde68a", "#a7f3d0", "#bfdbfe", "#fbcfe8"];
const COLOR_NAMES: Record<string, string> = { "#fde68a": "yellow", "#a7f3d0": "green", "#bfdbfe": "blue", "#fbcfe8": "pink" };
const uid = () => Math.random().toString(36).slice(2, 10);

export function PdfReaderPage() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [pdf, setPdf] = useState<PdfDoc | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [scale, setScale] = useState(1.3);
  const [notes, setNotes] = useState<Highlight[]>([]);
  const [sel, setSel] = useState<{ text: string; rects: Rect[] } | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [msg, setMsg] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const open = async () => {
    setMsg(null);
    try {
      const r = await invoke<{ path: string; name: string; base64: string } | null>("pdf_pick");
      if (!r) return;
      const bin = atob(r.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      if (pdf) await pdf.loadingTask.destroy();
      // 5.12 (AUTO-02): pdfjs 6 (no eval-based fonts); no XFA forms, no background fetching.
      const d = (await pdfjs.getDocument({ data: bytes, enableXfa: false, disableAutoFetch: true }).promise) as unknown as PdfDoc;
      setPdf(d);
      setDoc({ path: r.path, name: r.name });
      setPageNo(1);
      setNotes(await invoke<Highlight[]>("pdf_notes_get", { path: r.path }));
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  // Pill Tabs (P2-D): the Library hub's "Continue" card shows the PDF read last and its page.
  useEffect(() => {
    if (!doc || !pdf) return;
    try {
      localStorage.setItem(PDF_RECENT_KEY, JSON.stringify(rememberPdf(readRecentPdfs(), { path: doc.path, name: doc.name, page: pageNo, pages: pdf.numPages, at: Date.now() })));
    } catch {
      // Storage full or off: the Library just doesn't list it.
    }
  }, [doc, pdf, pageNo]);

  // Draw the page and its text layer (so text can be selected).
  useEffect(() => {
    if (!pdf || !canvas.current || !layer.current) return;
    let cancelled = false;
    // 5.12: a running render is cancelled before the next one uses the same canvas (fast page flips).
    let task: { cancel: () => void } | null = null;
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      const page = (await pdf.getPage(pageNo)) as { getViewport: (o: { scale: number }) => { width: number; height: number; scale: number }; render: (o: object) => { promise: Promise<void>; cancel: () => void }; streamTextContent: () => ReadableStream };
      if (cancelled) return;
      const vp = page.getViewport({ scale });
      const c = canvas.current!;
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const t = page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      task = t;
      await t.promise;
      if (cancelled) return;
      const l = layer.current!;
      l.innerHTML = "";
      l.style.width = `${vp.width}px`;
      l.style.height = `${vp.height}px`;
      l.style.setProperty("--scale-factor", String(vp.scale));
      const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: l, viewport: vp as never });
      await tl.render();
    })().catch((e) => { if (!cancelled) setMsg(errorText(e)); });
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, pageNo, scale]);
  // 5.12: free the pdf.js document when the reader closes.
  const pdfRef = useRef<PdfDoc | null>(null);
  pdfRef.current = pdf;
  useEffect(() => () => void pdfRef.current?.loadingTask.destroy().catch(() => {}), []); // pdf.js 6: the loading task frees the document

  const save = (next: Highlight[]) => { setNotes(next); if (doc) void invoke("pdf_notes_set", { path: doc.path, notes: next }).catch((e) => setMsg(errorText(e))); };
  const onMouseUp = () => {
    const s = window.getSelection();
    const box = wrap.current?.getBoundingClientRect();
    if (!s || s.isCollapsed || !box || !s.toString().trim()) return setSel(null);
    const rects = [...s.getRangeAt(0).getClientRects()].filter((r) => r.width > 1).map((r) => ({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height }));
    setSel({ text: s.toString().trim().slice(0, 4000), rects });
  };
  const highlight = () => {
    if (!sel) return;
    save([...notes, { id: uid(), page: pageNo, text: sel.text, note: "", color, rects: sel.rects, at: Date.now() }]);
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };
  const ask = (h: Highlight) => {
    const text = `From "${doc?.name}", page ${h.page}:\n\n> ${h.text.replace(/\n/g, "\n> ")}${h.note ? `\n\nMy note: ${h.note}` : ""}\n\n`;
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
    window.setTimeout(() => { requestOpenConversation(null); window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: text })), 150); }, 150);
  };
  const here = notes.filter((n) => n.page === pageNo);

  return (
    <div className="page pdf-page">
      <div className="row wrap">
        <h1 className="grow">PDF reader</h1>
        {/* Kept in the page: this page stays mounted while hidden, so its buttons can't sit on the hub's title row. */}
        <button className="btn btn-primary btn-sm" onClick={() => void open()}>Open a PDF…</button>
      </div>
      {msg && <div className="alert alert-error">{msg}</div>}
      {!pdf ? (
        <p className="muted">Open a PDF to read it here. Select text to highlight it; highlights are saved for that file, and you can ask the AI about any of them.</p>
      ) : (
        <div className="pdf-layout">
          <div className="pdf-main">
            <div className="row pdf-bar">
              <b className="grow">{doc?.name}</b>
              <button className="btn btn-sm btn-ghost" disabled={pageNo <= 1} onClick={() => setPageNo((p) => p - 1)}>‹</button>
              <span className="small">Page {pageNo} of {pdf.numPages}</span>
              <button className="btn btn-sm btn-ghost" disabled={pageNo >= pdf.numPages} onClick={() => setPageNo((p) => p + 1)}>›</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setScale((s) => Math.max(0.6, s - 0.15))}>−</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setScale((s) => Math.min(3, s + 0.15))}>＋</button>
            </div>
            {sel && (
              <div className="row pdf-selbar">
                {COLORS.map((c) => <button key={c} className={"pdf-swatch" + (c === color ? " on" : "")} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Highlight color: ${COLOR_NAMES[c] ?? c}`} aria-pressed={c === color} />)}
                <button className="btn btn-sm btn-primary" onClick={highlight}>Highlight</button>
                <span className="muted small grow">{sel.text.slice(0, 80)}{sel.text.length > 80 ? "…" : ""}</span>
              </div>
            )}
            <div className="pdf-page-wrap" ref={wrap} onMouseUp={onMouseUp}>
              <canvas ref={canvas} />
              <div className="pdf-marks">{here.flatMap((h) => h.rects.map((r, i) => <span key={h.id + i} style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, background: h.color }} />))}</div>
              <div className="textLayer" ref={layer} />
            </div>
          </div>
          <aside className="pdf-side">
            <h3>Highlights ({notes.length})</h3>
            {notes.length === 0 && <p className="muted small">Select text on the page, then Highlight.</p>}
            {[...notes].sort((a, b) => a.page - b.page || a.at - b.at).map((h) => (
              <div key={h.id} className="pdf-note" style={{ borderLeftColor: h.color }}>
                <button className="link-btn small" onClick={() => setPageNo(h.page)}>Page {h.page}</button>
                <div className="small">{h.text.slice(0, 300)}</div>
                <input className="input small" placeholder="Add a note" value={h.note} onChange={(e) => save(notes.map((x) => (x.id === h.id ? { ...x, note: e.target.value } : x)))} />
                <div className="row">
                  <button className="btn btn-sm" onClick={() => ask(h)}>Ask the AI</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => save(notes.filter((x) => x.id !== h.id))}>Remove</button>
                </div>
              </div>
            ))}
          </aside>
        </div>
      )}
    </div>
  );
}
