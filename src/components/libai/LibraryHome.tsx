// Library hub (Pill Tabs phase 2, P2-D; example: docs/overhaul-looks/preview/r2-cs-a.js "library"): one big search
// with filter pills over projects, notes, documents, PDFs and the offline Library, "Continue" cards for what was
// open last, and a soft table. A row opens its page (a note or document opens itself there).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { NAVIGATE, onProjectsChanged, type Project } from "../../lib/api";
import { continueCards, KIND_LABEL, LIB_FILTERS, libFilter, libItems, readRecentPdfs, whenLabel, type LibFilter, type LibItem, type LibSources } from "../../lib/libHome";
import { LaIcon, Meter } from "./ui";

const SHORT = 6;
const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

export function openLibItem(i: LibItem, onProject: (id: string) => void) {
  if (i.kind === "project") return onProject(i.id);
  if (i.kind === "note") sessionStorage.setItem("omnex.openNote", i.id);
  if (i.kind === "doc") sessionStorage.setItem("omnex.openDoc", i.id);
  go(i.kind === "note" ? "notes" : i.kind === "doc" ? "documents" : i.kind === "pdf" ? "pdf" : "library");
}

export function LibraryHome(props: { projects: Project[]; onProject: (id: string) => void }) {
  const [src, setSrc] = useState<LibSources>({});
  const [filter, setFilter] = useState<LibFilter>("all");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const box = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    void Promise.allSettled([invoke<LibSources["notes"]>("notes_list"), invoke<LibSources["docs"]>("doc_list"), invoke<LibSources["shelf"]>("library_shelf")]).then(([n, d, s]) => {
      const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" && r.value ? r.value : undefined);
      setSrc({ notes: ok(n) ?? [], docs: ok(d) ?? [], shelf: ok(s) ?? null, pdfs: readRecentPdfs() });
    });
  }, []);
  useEffect(() => {
    load();
    const un = onProjectsChanged(load);
    // Ctrl+F searches the whole Library while this hub is open.
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !e.shiftKey) {
        e.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      void un.then((f) => f());
    };
  }, [load]);

  const items = useMemo(() => libItems({ ...src, projects: props.projects }), [src, props.projects]);
  const rows = useMemo(() => libFilter(items, filter, q), [items, filter, q]);
  const cards = useMemo(() => continueCards(items), [items]);
  const browsing = !q.trim() && filter === "all";
  const shown = browsing && !all ? rows.slice(0, SHORT) : rows;
  const open = (i: LibItem) => openLibItem(i, props.onProject);

  return (
    <div className="la-lib">
      <div className="la-top">
        <label className="la-srch">
          <LaIcon n="search" />
          <input ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects, notes, documents and the offline Library" aria-label="Search the Library" />
          <kbd>Ctrl F</kbd>
        </label>
        <div className="la-fl" role="radiogroup" aria-label="Show">
          {LIB_FILTERS.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={filter === id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
      </div>
      {browsing && cards.length > 0 && (
        <div className="la-cont">
          {cards.map((c) => (
            <button key={c.kind + c.id} className="px-soft la-cc" onClick={() => open(c)} title={`Open ${c.name}`}>
              <small>Continue</small>
              <b><LaIcon n={c.kind} s={18} />{c.name}</b>
              <small>{c.sub}</small>
              {c.text && <p>{c.text}</p>}
              {c.pct !== null && <Meter pct={c.pct} label={`${c.pct}% read`} />}
            </button>
          ))}
        </div>
      )}
      <div className="px-soft la-tbl" role="table" aria-label="Library">
        <div className="la-tr la-th" role="row"><span role="columnheader">Name</span><span role="columnheader">Type</span><span role="columnheader">Where</span><span role="columnheader">Edited</span></div>
        {shown.map((i) => (
          <button key={i.kind + i.id} className="la-tr" role="row" onClick={() => open(i)}>
            <LaIcon n={i.kind} s={15} />
            <b>{i.name}</b>
            <span>{KIND_LABEL[i.kind]}</span>
            <span>{i.where}</span>
            <small>{whenLabel(i.at)}</small>
          </button>
        ))}
        {!rows.length && <p className="px-empty-t">{items.length ? "Nothing matches. Try other words or another filter." : "Nothing here yet. Notes, documents, PDFs you open and offline books show up here."}</p>}
        {browsing && rows.length > SHORT && <button className="btn btn-ghost btn-sm la-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
      </div>
    </div>
  );
}
