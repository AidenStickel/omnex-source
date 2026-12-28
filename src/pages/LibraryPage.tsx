// 5.14: Installs → Library. Browse and download the whole Kiwix catalog (offline Wikipedia, Stack Exchange, ArchWiki,
// DevDocs, Gutenberg…), and search two community lists: public datasets and archive tools. Rust does the network work,
// the checksums and the file names (library.rs).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { PageHero, StoreCard, StoreTile } from "../components/Store";
import { errorText } from "../lib/api";
import { readerLine, type ReaderStatus } from "../lib/library";
import { learnLine, refreshLine, type Learning } from "../lib/learn";
import { Switch } from "../components/server/common";
import { askYes } from "../lib/ask";
import { CameraShelf } from "../components/camera/CameraFiles";
import "../pills-libai.css";

type Book = { id: string; title: string; summary: string; languages: string[]; name: string; flavour: string; category: string; articles: number; media: number; publisher: string; issued: string; bytes: number; meta4: string; file: string; icon: string; searchable: boolean };
type Catalog = { total: number; start: number; items: Book[] };
type Choice = { id: string; label: string; count: number | null };
type Job = { id: string; title: string; file: string; meta4: string; status: string; done: number; total: number; detail: string };
type Shelf = { folder: string; free: number | null; owned: { file: string; bytes: number }[]; jobs: Job[] };
type Link = { section: string; name: string; text: string; url: string; stale: boolean };
type Tab = "kiwix" | "learn" | "datasets" | "tools" | "mine";

const TABS: { id: Tab; label: string }[] = [
  { id: "kiwix", label: "Offline library" },
  { id: "learn", label: "Learn from the web" },
  { id: "datasets", label: "Datasets" },
  { id: "tools", label: "Archive tools" },
  { id: "mine", label: "On this PC" },
];
const FLAVOURS: Record<string, string> = { maxi: "With pictures", nopic: "Text only", mini: "Introductions only" };
const PICKS = [
  { label: "Wikipedia", q: "wikipedia", category: "wikipedia" },
  { label: "Coding help", q: "stack overflow", category: "" },
  { label: "Code docs", q: "", category: "devdocs" },
  { label: "Linux", q: "archlinux", category: "" },
  { label: "Electronics", q: "electrical engineering", category: "" },
  { label: "Raspberry Pi", q: "raspberry pi", category: "" },
  { label: "Repairs", q: "ifixit", category: "" },
  { label: "Books", q: "", category: "gutenberg" },
];
export const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const busyJob = (j: Job) => j.status === "downloading" || j.status === "checking";

const icons = new Map<string, Promise<string>>();
function Cover(props: { book: Book }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    if (props.book.icon) {
      if (!icons.has(props.book.icon)) icons.set(props.book.icon, invoke<string>("library_icon", { url: props.book.icon }).catch(() => ""));
      void icons.get(props.book.icon)!.then((s) => live && setSrc(s));
    }
    return () => {
      live = false;
    };
  }, [props.book.icon]);
  return src ? <img src={src} alt="" width={34} height={34} style={{ borderRadius: 8 }} /> : <StoreTile label={props.book.title[0] ?? "?"} />;
}

/** One button: Omnex reads the web about your topics and files the pages where your AI can search them. */
function LearnPanel() {
  const [st, setSt] = useState<Learning | null>(null);
  const [topics, setTopics] = useState("");
  const [error, setError] = useState("");
  const load = useCallback((first = false) => invoke<Learning>("learn_status").then((s) => { setSt(s); if (first) setTopics(s.topics); }).catch((e) => setError(errorText(e))), []);
  useEffect(() => void load(true), [load]);
  const running = st?.running ?? false;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 1500);
    return () => clearInterval(t);
  }, [running, load]);
  const act = async (f: () => Promise<unknown>) => {
    setError("");
    try {
      await f();
    } catch (e) {
      setError(errorText(e));
    }
    await load();
  };
  const press = () => act(() => (running ? invoke("learn_stop") : invoke("learn_start", { topicsText: topics })));
  const option = (o: { anyChat?: boolean; weekly?: boolean }) => act(() => invoke("learn_options", o));
  return (
    <div style={{ margin: "14px 0" }}>
      <p className="muted small">Omnex searches the web for each topic, reads the best pages in full and saves the text with its link. Ask about it in the project “Learned from the web”, and answers link the pages they used. Private details are removed, and banks, health and blocked sites are skipped.</p>
      <textarea className="input" rows={6} style={{ width: "100%" }} aria-label="Topics to learn" placeholder={"One topic per line, for example:\nTauri 2 commands and events\nPhaser 4 platformer basics"} value={topics} disabled={running} onChange={(e) => setTopics(e.target.value)} />
      <div className="row" style={{ gap: 12, marginTop: 10 }}>
        <button className={`btn ${running ? "" : "btn-primary"}`} onClick={() => void press()}>{running ? "Stop" : "Start learning"}</button>
        <span className="muted small" aria-live="polite">{learnLine(st)}</span>
        {!running && (st?.pages ?? 0) > 0 && <button className="btn" onClick={() => void act(() => invoke("learn_refresh"))}>Refresh now</button>}
      </div>
      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        <Switch on={!!st?.anyChat} disabled={!st} onChange={(v) => void option({ anyChat: v })} label="Let every chat use learned pages (a few parts per answer, with their links)" />
        <Switch on={!!st?.weekly} disabled={!st} onChange={(v) => void option({ weekly: v })} label="Refresh every week: read the topics again and remove pages whose sites say they are gone" />
        <span className="muted small">{refreshLine(st)}</span>
      </div>
      {(error || st?.note) && <p className="error small" role="alert">{error || st?.note}</p>}
    </div>
  );
}

/** 5.14 (N187): one button gives Claude Code and Codex the library reader (openzim-mcp, simple mode: one tool). */
function ReaderCard() {
  const [st, setSt] = useState<ReaderStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => invoke<ReaderStatus>("library_reader_status").then(setSt).catch((e) => setMsg(errorText(e))), []);
  useEffect(() => void load(), [load]);
  const setup = async () => {
    setBusy(true);
    setMsg(st?.installed ? "" : "Installing the library reader. This can take a few minutes the first time…");
    try {
      const notes = await invoke<string[]>("library_reader_setup");
      setMsg(notes.length ? notes.join(" ") : "Done. Claude Code and Codex can now search your library.");
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
    await load();
  };
  return (
    <StoreCard
      icon={<StoreTile label="🔎" />}
      title="Claude Code and Codex read your library"
      sub={st ? readerLine(st) : "Checking…"}
      tone={st?.installed && st.added ? "ok" : undefined}
      action={<button className={`btn btn-sm ${st?.installed && st.added ? "" : "btn-primary"}`} disabled={busy || !st} onClick={() => void setup()}>{busy ? "Setting up…" : st?.installed && st.added ? "Set up again" : "Set up"}</button>}
    >
      <p className="muted small">Adds the free openzim-mcp reader with one tool, zim_query. It goes in your library folder, about 100 MB with its own Python. In chats, use the 📚 button instead.</p>
      {msg && <p className="small" role="status">{msg}</p>}
    </StoreCard>
  );
}

export function LibraryPage() {
  const [tab, setTab] = useState<Tab>("kiwix");
  const [query, setQuery] = useState("");
  const [lang, setLang] = useState("eng");
  const [category, setCategory] = useState("");
  const [filters, setFilters] = useState<{ categories: Choice[]; languages: Choice[] }>({ categories: [], languages: [] });
  const [page, setPage] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [lists, setLists] = useState<Record<string, Link[]>>({});
  const [section, setSection] = useState("");
  const asked = useRef(0);

  const refresh = useCallback(() => invoke<Shelf>("library_shelf").then(setShelf).catch((e) => setError(errorText(e))), []);
  useEffect(() => {
    void refresh();
    invoke<{ categories: Choice[]; languages: Choice[] }>("library_filters").then(setFilters).catch(() => {});
  }, [refresh]);

  const active = shelf?.jobs.some(busyJob) ?? false;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void refresh(), 1000);
    return () => clearInterval(t);
  }, [active, refresh]);

  const browse = useCallback(async (start: number) => {
    const me = ++asked.current;
    setLoading(true);
    setError("");
    try {
      const p = await invoke<Catalog>("library_browse", { query, lang, category, start });
      if (me === asked.current) setPage((old) => (start && old ? { ...p, items: [...old.items, ...p.items] } : p));
    } catch (e) {
      if (me === asked.current) setError(errorText(e));
    }
    if (me === asked.current) setLoading(false);
  }, [query, lang, category]);
  useEffect(() => {
    if (tab !== "kiwix") return;
    const t = setTimeout(() => void browse(0), 350);
    return () => clearTimeout(t);
  }, [tab, browse]);

  useEffect(() => {
    if ((tab !== "datasets" && tab !== "tools") || lists[tab]) return;
    setError("");
    invoke<Link[]>("library_list", { list: tab }).then((l) => setLists((x) => ({ ...x, [tab]: l }))).catch((e) => setError(errorText(e)));
  }, [tab, lists]);

  const run = async (f: () => Promise<unknown>) => {
    setError("");
    try {
      await f();
    } catch (e) {
      setError(errorText(e));
    }
    await refresh();
  };
  const download = (b: Pick<Book, "title" | "file" | "meta4">) =>
    run(() => invoke("library_download", { book: { id: "", summary: "", languages: [], name: "", flavour: "", category: "", articles: 0, media: 0, publisher: "", issued: "", bytes: 0, icon: "", searchable: false, ...b } }));
  const remove = (file: string, title: string) => void askYes(`Delete ${title} from this PC? You can download it again later.`).then((ok) => { if (ok) void run(() => invoke("library_delete", { file })); });

  const jobOf = (file: string) => shelf?.jobs.find((j) => j.file === file && j.status !== "done");
  const has = (file: string) => shelf?.owned.some((o) => o.file === file) ?? false;
  const action = (b: Pick<Book, "title" | "file" | "meta4">) => {
    const j = jobOf(b.file);
    if (has(b.file)) return <span className="muted small">✓ On this PC</span>;
    if (j && busyJob(j)) return <button className="btn btn-sm" onClick={() => void run(() => invoke("library_pause", { id: j.id }))}>Pause</button>;
    return <button className="btn btn-sm btn-primary" onClick={() => void download(b)}>{j ? "Resume" : "Download"}</button>;
  };
  const progress = (j?: Job) => (j ? { meter: j.total ? (j.done / j.total) * 100 : 0, status: j.status === "checking" ? "Checking the file…" : j.detail || `${size(j.done)} of ${size(j.total)}` } : {});

  const links = lists[tab] ?? [];
  const sections = useMemo(() => [...new Set(links.map((l) => l.section))], [links]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = links.filter((l) => (!section || l.section === section) && words.every((w) => `${l.name} ${l.text} ${l.section}`.toLowerCase().includes(w)));

  return (
    <div className="page library-page">
      <PageHero
        icon={<StoreTile label="📚" size={44} />}
        title="Library"
        sub="Offline knowledge for you and your home AI"
        text="Download encyclopedias, code docs, repair guides and books once, then use them with no internet."
        stats={[[shelf?.owned.length ?? 0, "on this PC"], [size(shelf?.owned.reduce((s, o) => s + o.bytes, 0) ?? 0), "used"], [shelf?.free != null ? size(shelf.free) : "–", "free on the drive"]]}
      />
      <div className="seg" role="tablist" aria-label="Library sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => { setTab(t.id); setQuery(""); setSection(""); setError(""); }}>{t.label}</button>
        ))}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}

      {tab === "learn" && <LearnPanel />}

      {tab !== "mine" && tab !== "learn" && (
        <div className="row" style={{ flexWrap: "wrap", gap: 8, margin: "12px 0" }}>
          <input className="input grow" type="search" placeholder={tab === "kiwix" ? "Search Wikipedia, Stack Overflow, Arduino, first aid…" : "Search this list"} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the library" />
          {tab === "kiwix" ? (
            <>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
                <option value="">All categories</option>
                {filters.categories.map((c) => <option key={c.id} value={c.id}>{c.label.replace(/_/g, " ")}</option>)}
              </select>
              <select className="select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
                <option value="">All languages</option>
                {!filters.languages.some((l) => l.id === "eng") && <option value="eng">English</option>}
                {filters.languages.map((l) => <option key={l.id} value={l.id}>{l.label}{l.count ? ` (${l.count})` : ""}</option>)}
              </select>
            </>
          ) : (
            <select className="select" value={section} onChange={(e) => setSection(e.target.value)} aria-label="Topic">
              <option value="">All topics</option>
              {sections.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
        </div>
      )}

      {tab === "kiwix" && (
        <>
          <div className="row" style={{ flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
            {PICKS.map((p) => <button key={p.label} className="chip" onClick={() => { setQuery(p.q); setCategory(p.category); }}>{p.label}</button>)}
          </div>
          {page && <p className="muted small" aria-live="polite">{page.total.toLocaleString()} found</p>}
          <div className="st-grid">
            {page?.items.map((b) => {
              const p = progress(jobOf(b.file));
              return (
                <StoreCard key={b.id} icon={<Cover book={b} />} title={b.title} sub={`${size(b.bytes)} · ${FLAVOURS[b.flavour] ?? "Full copy"} · ${b.issued.slice(0, 7)}`} meter={p.meter} status={p.status ?? `${b.articles.toLocaleString()} pages`} action={action(b)}>
                  <p className="muted small">{b.summary}</p>
                </StoreCard>
              );
            })}
          </div>
          {page && page.items.length === 0 && !loading && <p className="muted">Nothing matches. Try fewer words or another language.</p>}
          {loading && <p className="muted">Loading…</p>}
          {page && !loading && page.start + 24 < page.total && <button className="btn" onClick={() => void browse(page.start + 24)}>Show more</button>}
          <p className="muted small">From the <button className="link-btn small" onClick={() => void openUrl("https://library.kiwix.org")}>Kiwix library</button>, a non-profit. Every file is checked before you can use it.</p>
        </>
      )}

      {(tab === "datasets" || tab === "tools") && (
        <>
          <p className="muted small">
            {tab === "datasets" ? "Public data for research, charts and AI projects. Each one has its own license, so read it before you use the data." : "Programs for saving websites, files and backups. Check that you may copy a site before you save it."} Links open in your browser.
          </p>
          {links.length > 0 && <p className="muted small" aria-live="polite">{found.length.toLocaleString()} found</p>}
          <div className="st-grid">
            {found.slice(0, 120).map((l) => (
              <StoreCard key={l.url + l.name} icon={<StoreTile label={l.name[0] ?? "?"} />} title={l.name} sub={l.section} status={l.stale ? "The link may be broken" : undefined} tone={l.stale ? "warn" : undefined} action={<button className="btn btn-sm" onClick={() => void openUrl(l.url)}>Open</button>}>
                <p className="muted small">{l.text}</p>
              </StoreCard>
            ))}
          </div>
          {found.length > 120 && <p className="muted small">Showing the first 120. Search or pick a topic to see the rest.</p>}
          {!links.length && !error && <p className="muted">Loading…</p>}
        </>
      )}

      {tab === "mine" && shelf && (
        <>
          <div className="row" style={{ margin: "12px 0", gap: 8 }}>
            <span className="muted small grow mono">{shelf.folder}</span>
            <button className="btn btn-sm" onClick={() => void run(() => invoke("library_folder_pick"))}>Change folder</button>
          </div>
          <div className="st-grid">
            {shelf.owned.length > 0 && <ReaderCard />}
            {shelf.jobs.filter((j) => j.status !== "done").map((j) => {
              const p = progress(j);
              return <StoreCard key={j.id} icon={<StoreTile label="↓" />} title={j.title} meter={p.meter} status={p.status} tone={j.status === "failed" ? "bad" : undefined} action={<span className="row" style={{ gap: 6 }}>{action(j)}{!busyJob(j) && <button className="btn btn-sm btn-ghost" onClick={() => remove(j.file, j.title)}>Delete</button>}</span>} />;
            })}
            {shelf.owned.map((o) => <StoreCard key={o.file} icon={<StoreTile label="📖" />} title={o.file.replace(/\.zim$/, "").replace(/_/g, " ")} sub={size(o.bytes)} action={<button className="btn btn-sm btn-ghost" onClick={() => remove(o.file, o.file)}>Delete</button>} />)}
          </div>
          {!shelf.owned.length && !shelf.jobs.length && <p className="muted">Nothing here yet. Start with ArchWiki or Simple English Wikipedia. They are small and useful.</p>}
          <CameraShelf />
        </>
      )}
    </div>
  );
}
