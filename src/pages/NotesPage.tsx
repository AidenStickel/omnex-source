// 5.8.4 (N127): Notes on every device. Notes, checklists, pins and attached
// files sync live through your private server to every signed-in device
// (the phone has the same page). Start a chat from any note.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { NAVIGATE, requestOpenConversation } from "../lib/api";
import { PREFILL_COMPOSER } from "../components/MissionControl";
import { NoteEditor } from "../components/NoteEditor";
import { REFRESH_DONE } from "../components/RefreshButton";
import { askYes } from "../lib/ask";
import { HubActions } from "../components/pills/PillShell";
import "../pills-libai.css";

export interface CheckItem { id: string; text: string; done: boolean }
export interface NoteFile { id: string; noteId: string; name: string; mime: string; size: number; present: boolean; createdAt: number }
export interface Note {
  id: string; title: string; body: string; items: CheckItem[]; pinned: boolean; device: string;
  createdAt: number; updatedAt: number; files: NoteFile[];
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const errText = (e: unknown) => (typeof e === "string" ? e : (e as { message?: string })?.message ?? String(e));

export function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The text a chat starts with when you pick "Chat about this note". */
export function noteAsPrompt(n: Pick<Note, "title" | "body" | "items">) {
  const parts = [n.title.trim() && `# ${n.title.trim()}`, n.body.trim(), ...n.items.map((i) => `- [${i.done ? "x" : " "}] ${i.text}`)].filter(Boolean);
  return `Here is a note of mine:\n\n${parts.join("\n")}\n\n`;
}

/** Search across title, text and checklist. */
export function matches(n: Note, q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [n.title, n.body, ...n.items.map((i) => i.text), ...n.files.map((f) => f.name)].some((t) => t.toLowerCase().includes(s));
}

function Thumb({ file }: { file: NoteFile }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!file.mime.startsWith("image/") || !file.present) return;
    void invoke<string | null>("note_file_preview", { id: file.id }).then(setSrc).catch(() => {});
  }, [file.id, file.mime, file.present]);
  if (src) return <img className="note-thumb" src={src} alt={file.name} />;
  return (
    <span className="note-file-icon" aria-hidden>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
    </span>
  );
}

export function NotesPage() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Note | null>(null);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const timer = useRef(0);
  const openRef = useRef<Note | null>(null);
  openRef.current = open;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const load = useCallback(async () => {
    try {
      const list = await invoke<Note[]>("notes_list");
      setNotes(list);
      // N205: a note link from another AI asked for this note.
      const want = sessionStorage.getItem("omnex.openNote");
      if (want) {
        sessionStorage.removeItem("omnex.openNote");
        const n = list.find((x) => x.id === want);
        if (n && !dirtyRef.current) setOpen(n);
        if (n) return;
      }
      // Another device changed the open note and we have no unsaved edits: show theirs.
      const cur = openRef.current;
      if (cur && !dirtyRef.current) {
        const fresh = list.find((n) => n.id === cur.id);
        if (!fresh) setOpen(null);
        else if (fresh.updatedAt !== cur.updatedAt || fresh.files.length !== cur.files.length) setOpen(fresh);
      }
    } catch (e) {
      setMsg(errText(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const un = listen("omnex://notes-changed", () => void load());
    // 5.12: Refresh no longer remounts this page (unsaved edits survive), so reload here.
    const refreshed = () => void load();
    window.addEventListener(REFRESH_DONE, refreshed);
    window.addEventListener("omnex:open-note", refreshed);
    return () => {
      void un.then((f) => f());
      window.removeEventListener(REFRESH_DONE, refreshed);
      window.removeEventListener("omnex:open-note", refreshed);
    };
  }, [load]);

  const save = useCallback(async (n: Note) => {
    try {
      const s = await invoke<Note>("note_save", { note: { id: n.id || null, title: n.title, body: n.body, items: n.items, pinned: n.pinned } });
      setDirty(false);
      setOpen((cur) => (cur && (cur.id === s.id || !cur.id) ? { ...s, title: cur.title, body: cur.body, items: cur.items } : cur));
      return s;
    } catch (e) {
      setMsg(errText(e));
      return null;
    }
  }, []);

  // Autosave 600 ms after the last change.
  const edit = (patch: Partial<Note>) => {
    if (!open) return;
    const next = { ...open, ...patch };
    setOpen(next);
    setDirty(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(next).then(() => void load()), 600);
  };

  const create = async (checklist = false) => {
    const s = await save({ id: "", title: "", body: "", items: checklist ? [{ id: uid(), text: "", done: false }] : [], pinned: false, device: "", createdAt: 0, updatedAt: 0, files: [] });
    if (s) {
      setOpen(s);
      void load();
    }
  };

  // Pill Tabs (P2-D): the Library hub's "New note" button opens this page with a fresh note.
  const created = useRef(false);
  useEffect(() => {
    if (created.current || !sessionStorage.getItem("omnex.newNote")) return;
    created.current = true;
    sessionStorage.removeItem("omnex.newNote");
    void create();
  });

  // 5.12 (UI-07): read the latest note and dirty flag; the drop listener keeps an older closure.
  const flush = async () => {
    window.clearTimeout(timer.current);
    const cur = openRef.current;
    if (cur && dirtyRef.current) await save(cur);
  };

  const remove = async (n: Note) => {
    if (!(await askYes(`Delete "${n.title || "this note"}" on every device?`))) return;
    try {
      await invoke("note_delete", { id: n.id });
      setOpen(null);
      void load();
    } catch (e) {
      setMsg(errText(e));
    }
  };

  const attach = async (paths?: string[]) => {
    const open = openRef.current;
    if (!open) return;
    await flush();
    try {
      if (paths) await invoke("note_attach_paths", { noteId: open.id, paths });
      else await invoke("note_attach", { noteId: open.id });
      setDirty(false);
      await load();
      const fresh = (await invoke<Note[]>("notes_list")).find((n) => n.id === open.id);
      if (fresh) setOpen(fresh);
    } catch (e) {
      setMsg(errText(e));
    }
  };

  // Drop files on an open note to attach them.
  useEffect(() => {
    let un: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        if (!openRef.current) return;
        const p = e.payload;
        if (p.type === "over" || p.type === "enter") setDropping(true);
        else if (p.type === "leave") setDropping(false);
        else if (p.type === "drop") {
          setDropping(false);
          if (p.paths.length) void attach(p.paths);
        }
      })
      .then((f) => { un = f; })
      .catch(() => {});
    return () => un?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id]);

  const chatAbout = async (n: Note) => {
    await flush();
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
    requestOpenConversation(null);
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: noteAsPrompt(n) })), 200);
  };

  const shown = useMemo(() => notes.filter((n) => matches(n, q)), [notes, q]);
  const setItem = (id: string, patch: Partial<CheckItem>) => open && edit({ items: open.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });

  return (
    <div className="page notes-page">
      <div className="row notes-head">
        <h1 className="grow">Notes</h1>
        <input className="input notes-search" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
        <HubActions>
          <button className="btn btn-sm" onClick={() => void create(true)} title="A new checklist">＋ Checklist</button>
          <button className="btn btn-sm btn-primary" onClick={() => void create()} title="A new note (syncs to every device)">＋ Note</button>
        </HubActions>
      </div>
      <p className="muted small">Notes sync to every device you're signed in on, including the phone. Drop files on an open note to attach them.</p>
      {msg && <p className="notice" role="alert" onClick={() => setMsg(null)}>{msg}</p>}

      <div className="notes-layout">
        <div className="notes-grid" role="list">
          {shown.length === 0 && <div className="card notes-empty"><p className="muted">{notes.length ? "No notes match." : "No notes yet. Jot an idea here or on your phone and it shows up everywhere."}</p></div>}
          {shown.map((n) => (
            <button key={n.id} role="listitem" className={"card note-card" + (open?.id === n.id ? " on" : "") + (n.pinned ? " pinned" : "")} onClick={() => void flush().then(() => setOpen(n))}>
              <div className="row note-card-top">
                <strong className="grow note-title">{n.title || (n.body.split("\n")[0] || (n.items[0]?.text ?? "")).slice(0, 60) || "Untitled"}</strong>
                {n.pinned && <span className="note-pin" title="Pinned" aria-label="Pinned">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5" /><path d="M9 3h6l-1 6 3 4H7l3-4z" /></svg>
                </span>}
              </div>
              {n.body && <p className="note-snippet">{n.body.slice(0, 180)}</p>}
              {n.items.length > 0 && <p className="note-snippet muted small">☑ {n.items.filter((i) => i.done).length}/{n.items.length} done</p>}
              <span className="muted small">{ago(n.updatedAt)}{n.device ? ` · ${n.device}` : ""}{n.files.length ? ` · ${n.files.length} file${n.files.length === 1 ? "" : "s"}` : ""}</span>
            </button>
          ))}
        </div>

        {open && (
          <section className={"card note-editor" + (dropping ? " dropping" : "")} aria-label="Note">
            <div className="row">
              <input className="input note-title-input grow" placeholder="Title" value={open.title} onChange={(e) => edit({ title: e.target.value })} />
              <button className={"nc-btn" + (open.pinned ? " on" : "")} onClick={() => edit({ pinned: !open.pinned })} aria-pressed={open.pinned} title={open.pinned ? "Unpin" : "Pin to the top"}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5" /><path d="M9 3h6l-1 6 3 4H7l3-4z" /></svg>
              </button>
              <button className="nc-btn" onClick={() => void flush().then(() => setOpen(null))} title="Close" aria-label="Close note">✕</button>
            </div>
            <NoteEditor value={open.body} onChange={(body) => edit({ body })} />

            <div className="note-checklist">
              {open.items.map((i) => (
                <div key={i.id} className={"row note-check" + (i.done ? " done" : "")}>
                  <input type="checkbox" checked={i.done} onChange={(e) => setItem(i.id, { done: e.target.checked })} aria-label="Done" />
                  <input
                    className="input grow"
                    value={i.text}
                    placeholder="List item"
                    onChange={(e) => setItem(i.id, { text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const at = open.items.findIndex((x) => x.id === i.id);
                        const items = [...open.items];
                        items.splice(at + 1, 0, { id: uid(), text: "", done: false });
                        edit({ items });
                      }
                    }}
                  />
                  <button className="nc-btn" onClick={() => edit({ items: open.items.filter((x) => x.id !== i.id) })} title="Remove item" aria-label="Remove item">✕</button>
                </div>
              ))}
              <button className="link-btn small" onClick={() => edit({ items: [...open.items, { id: uid(), text: "", done: false }] })}>＋ Add a list item</button>
            </div>

            <div className="note-files">
              {open.files.map((f) => (
                <div key={f.id} className="note-file">
                  <button className="note-file-open" onClick={() => void invoke("note_file_open", { id: f.id }).catch((e) => setMsg(errText(e)))} title={f.present ? `Open ${f.name}` : "Still arriving from the other device"}>
                    <Thumb file={f} />
                    <span className="small">{f.name}{!f.present && " (arriving…)"}</span>
                  </button>
                  <button className="nc-btn" onClick={() => void invoke("note_file_remove", { id: f.id }).then(load).catch((e) => setMsg(errText(e)))} title="Remove file" aria-label={`Remove ${f.name}`}>✕</button>
                </div>
              ))}
            </div>

            <div className="row wrap note-actions">
              <button className="btn btn-sm" onClick={() => void attach()}>Attach files</button>
              <button className="btn btn-sm" onClick={() => void chatAbout(open)} title="Open a new chat with this note in the message box">Chat about this note</button>
              <span className="grow muted small">{dirty ? "Saving…" : `Saved ${ago(open.updatedAt)}${open.device ? ` on ${open.device}` : ""}`}</span>
              <button className="btn btn-sm btn-danger" onClick={() => void remove(open)}>Delete</button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
