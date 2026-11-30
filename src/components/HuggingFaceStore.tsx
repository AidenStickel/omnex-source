import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { fits } from "../lib/modelCatalog";
import { MiniMarkdown } from "../lib/miniMarkdown";

// 5.7: live Hugging Face browser in an app-store layout (owner's pick, look C).
// Data comes from the public Hugging Face API through hf_browse / hf_model; the real
// huggingface.co site opens in its own docked window (hf_open_window) and reports which
// model it is showing, so this page can follow along.

export type HfItem = {
  id: string; author: string; downloads: number; likes: number; updated: string | null; task: string | null;
  library: string | null; license: string | null; gated: boolean; trending: number; gguf: boolean; ollama: string; lmstudio: string;
};
type HfDetail = {
  id: string; author: string | null; task: string | null; library: string | null; license: string | null; gated: boolean;
  downloads: number; likes: number; updated: string | null; created: string | null; baseModel: string | string[] | null;
  parameters: number | null; contextLength: number | null; architecture: string | null; tags: string[];
  quants: { quant: string; bytes: number }[]; files: { name: string; bytes: number }[]; storage: number | null;
  ollama: string; lmstudio: string; readme: string;
};
type Filters = { query: string; task: string; sort: string; gguf: boolean };

const SORTS = [["trendingScore", "Trending"], ["downloads", "Most downloaded"], ["likes", "Most liked"], ["lastModified", "Recently updated"]] as const;
const TASKS = [
  ["", "All tasks"], ["text-generation", "Chat & text"], ["image-text-to-text", "Vision"], ["feature-extraction", "Embeddings"],
  ["automatic-speech-recognition", "Speech to text"], ["text-to-speech", "Text to speech"], ["text-to-image", "Image generation"],
  ["translation", "Translation"], ["summarization", "Summarization"],
] as const;
const TASK_LABEL: Record<string, string> = Object.fromEntries(TASKS.filter(([k]) => k)) as Record<string, string>;
const FIT_TEXT = { fits: "Fits your PC", tight: "Tight fit", "too-big": "Too big", unknown: "" } as const;
const ROWS: { title: string; filters: Filters; pick?: (m: HfItem, ram?: number) => boolean }[] = [
  { title: "Runs great on your PC", filters: { query: "", task: "text-generation", sort: "trendingScore", gguf: true }, pick: (m, ram) => fits(estimateGb(m.id), ram) === "fits" },
  { title: "Coding", filters: { query: "coder", task: "", sort: "trendingScore", gguf: true } },
  { title: "Vision", filters: { query: "", task: "image-text-to-text", sort: "trendingScore", gguf: true } },
  { title: "Embeddings for your documents", filters: { query: "", task: "feature-extraction", sort: "downloads", gguf: true } },
];

export const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const gb = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);
const ago = (iso: string | null) => {
  if (!iso) return "";
  const d = Math.max(0, (Date.now() - Date.parse(iso)) / 864e5);
  return d < 1 ? "today" : d < 2 ? "yesterday" : d < 30 ? `${Math.floor(d)} days ago` : d < 60 ? "1 month ago" : d < 365 ? `${Math.floor(d / 30)} months ago` : d < 730 ? "1 year ago" : `${Math.floor(d / 365)} years ago`;
};
const short = (id: string) => id.split("/")[1] ?? id;
const COMMON = ["Q3_K_M", "Q4_K_M", "Q5_K_M", "Q6_K", "Q8_0", "F16", "BF16"];

/** Rough size of a Q4_K_M download from the parameter count in the name (e.g. "8B" → about 5 GB). */
export function estimateGb(id: string): number | null {
  const m = /(?:^|[-_.])(\d+(?:\.\d+)?)[bB](?=$|[-_.])/.exec(short(id));
  return m ? Math.round(Number(m[1]) * 0.6 * 10) / 10 : null;
}

/** Recommended size: Q4_K_M when it fits, else the largest that fits, else the smallest. */
export function recommend(quants: { quant: string; bytes: number }[], ram?: number): string | null {
  if (!quants.length) return null;
  const ok = quants.filter((q) => fits(q.bytes / 1024 ** 3, ram) === "fits");
  if (ok.some((q) => q.quant === "Q4_K_M")) return "Q4_K_M";
  return (ok.length ? ok[ok.length - 1] : quants[0]).quant;
}

function Tile(props: { id: string }) {
  const hue = [...props.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return <div className="hf-tile" style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 62%), hsl(${(hue + 120) % 360} 60% 45%))` }}>{short(props.id)[0]?.toUpperCase()}</div>;
}

function FitTag(props: { gb: number | null; ram?: number; about?: boolean }) {
  const f = fits(props.gb, props.ram);
  return f === "unknown" ? null : <span className={`fit fit-${f}`}>● {props.about && f === "fits" ? "Should fit your PC" : FIT_TEXT[f]}</span>;
}

export function HuggingFaceStore(props: { provider: string; availableRam?: number; installed: string[]; busy: boolean; onDownload: (model: string) => Promise<void> }) {
  const ollama = props.provider === "ollama";
  const [filters, setFilters] = useState<Filters>({ query: "", task: "", sort: "trendingScore", gguf: true });
  const [results, setResults] = useState<HfItem[] | null>(null);
  const [home, setHome] = useState<{ hero: HfItem | null; rows: HfItem[][] } | null>(null);
  const [detail, setDetail] = useState<HfDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState<string | null>(null);
  const [allSizes, setAllSizes] = useState(false);
  const searching = !!filters.query.trim() || filters.task !== "" || filters.sort !== "trendingScore" || !filters.gguf;
  const have = (name: string) => props.installed.some((m) => m === name || m.startsWith(`${name}:`) || m === `${name}:latest`);

  async function run<T>(f: () => Promise<T>): Promise<T | undefined> {
    setLoading(true);
    setError(null);
    try {
      return await f();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setLoading(false);
    }
  }
  const browse = (f: Filters) => invoke<HfItem[]>("hf_browse", { query: f.query, task: f.task, sort: f.sort, ggufOnly: f.gguf });

  // Home: the #1 trending model plus themed rows, loaded live when the tab opens.
  useEffect(() => {
    void run(async () => {
      const [top, ...rows] = await Promise.all([browse({ query: "", task: "", sort: "trendingScore", gguf: true }), ...ROWS.map((r) => browse(r.filters))]);
      setHome({ hero: top[0] ?? null, rows: rows.map((list, i) => list.filter((m) => !ROWS[i].pick || ROWS[i].pick!(m, props.availableRam)).slice(0, 8)) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow the docked huggingface.co window.
  useEffect(() => {
    let off: (() => void) | undefined;
    listen<{ url: string; model: string | null }>("omnex://hf-nav", (e) => setFollowing(e.payload.model)).then((u) => (off = u)).catch(() => {});
    return () => off?.();
  }, []);

  async function search(f: Filters) {
    setFilters(f);
    setDetail(null);
    await run(async () => setResults(await browse(f)));
  }
  const open = (id: string) => run(async () => { setAllSizes(false); setDetail(await invoke<HfDetail>("hf_model", { id })); });
  const openSite = (url?: string) => void invoke("hf_open_window", { url: url ?? null }).catch((x) => setError(errorText(x)));
  const onLink = (url: string) => (/^https:\/\/(huggingface\.co|hf\.co)\//.test(url) ? openSite(url) : setError(`Links outside Hugging Face open from the model's page: ${url}`));

  const bar = (
    <form className="row hf-bar" onSubmit={(e) => { e.preventDefault(); void search(filters); }}>
      <input className="grow" aria-label="Search Hugging Face" placeholder="Search Hugging Face, e.g. qwen3 coder" value={filters.query} onChange={(e) => setFilters({ ...filters, query: e.target.value })} />
      <select aria-label="Sort" value={filters.sort} onChange={(e) => void search({ ...filters, sort: e.target.value })}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <select aria-label="Task" value={filters.task} onChange={(e) => void search({ ...filters, task: e.target.value })}>{TASKS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <label className={`chip ${filters.gguf ? "on" : ""}`} title="Only models in GGUF format, which Ollama and LM Studio can run">
        <input type="checkbox" hidden checked={filters.gguf} onChange={(e) => void search({ ...filters, gguf: e.target.checked })} />{filters.gguf ? "✓ " : ""}Runs in {ollama ? "Ollama" : "LM Studio"}
      </label>
      <button className="btn" disabled={loading}>Search</button>
      <button type="button" className="btn" onClick={() => openSite()}>Open huggingface.co ↗</button>
    </form>
  );

  const card = (m: HfItem, ram?: number) => (
    <article className="hf-card" key={m.id}>
      <button className="hf-card-main" onClick={() => void open(m.id)}>
        <Tile id={m.id} />
        <span className="hf-card-text"><strong>{short(m.id)}</strong><span className="muted small">{m.author} · ↓ {compact(m.downloads)} · ♥ {compact(m.likes)}</span></span>
      </button>
      <div className="row">
        {m.gguf ? <FitTag gb={estimateGb(m.id)} ram={ram} about /> : <span className="muted small">{m.task ? TASK_LABEL[m.task] ?? m.task : "Model"}</span>}
        {m.gated && <span className="muted small" title="Needs approval on Hugging Face">🔒</span>}
        <span className="grow" />
        <button className="btn btn-sm" onClick={() => void open(m.id)}>Get</button>
      </div>
    </article>
  );

  const followBanner = following && following !== detail?.id && (
    <div className="hf-follow row"><span className="chip on">● Live</span><span className="grow">Viewing <strong>{following}</strong> in the Hugging Face window</span>
      <button className="btn btn-sm" onClick={() => void open(following)}>Show sizes & download</button><button className="btn btn-sm" aria-label="Dismiss" onClick={() => setFollowing(null)}>✕</button></div>
  );

  if (detail) {
    const d = detail;
    const rec = recommend(d.quants, props.availableRam);
    const common = d.quants.filter((q) => COMMON.includes(q.quant) || q.quant === rec);
    const shown = allSizes || common.length < 2 ? d.quants : common;
    const facts = [
      d.architecture && d.parameters ? `${d.architecture} · ${compact(d.parameters)} params` : d.parameters ? `${compact(d.parameters)} params` : d.architecture,
      d.contextLength ? `${compact(d.contextLength)} context` : null, d.license, d.task ? TASK_LABEL[d.task] ?? d.task : null, d.library,
      d.baseModel ? `Based on ${Array.isArray(d.baseModel) ? d.baseModel[0] : d.baseModel}` : null, d.updated ? `Updated ${ago(d.updated)}` : null,
    ].filter(Boolean) as string[];
    return (
      <div className="hf-store">
        {bar}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {followBanner}
        <button className="link-btn" onClick={() => setDetail(null)}>← Back to {results && searching ? "results" : "Hugging Face"}</button>
        <section className="hf-hero">
          <div className="grow">
            <div className="row"><Tile id={d.id} /><div><h2 className="hf-title">{short(d.id)}</h2><span className="muted">by {d.author ?? d.id.split("/")[0]}</span></div></div>
            <div className="row chip-row hf-facts">{facts.map((f) => <span className="chip static" key={f}>{f}</span>)}{d.tags.slice(0, 6).map((t) => <span className="chip static muted" key={t}>{t}</span>)}</div>
            {d.gated && <p className="small warn-text">🔒 This model needs approval on Hugging Face before it can be downloaded. Open it on Hugging Face to request access.</p>}
            <div className="row"><button className="btn" onClick={() => openSite(`https://huggingface.co/${d.id}`)}>Open on Hugging Face ↗</button></div>
          </div>
          <div className="hf-stats">
            {[[`↓ ${compact(d.downloads)}`, "downloads"], [`♥ ${compact(d.likes)}`, "likes"], [d.parameters ? compact(d.parameters) : "—", "parameters"], [d.contextLength ? compact(d.contextLength) : "—", "context"]].map(([a, b]) => (
              <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>
            ))}
          </div>
        </section>
        <section className="card">
          <h3>{d.quants.length ? `Choose a size${props.availableRam ? ` · your PC has ${gb(props.availableRam)} free RAM` : ""}` : "Files"}</h3>
          {d.quants.length > 0 ? (
            <>
              <div className="hf-sizes">
                {shown.map((q) => {
                  const name = `${d.ollama}:${q.quant}`;
                  return (
                    <div className={`hf-size row ${q.quant === rec ? "rec" : ""}`} key={q.quant}>
                      <span className="mono hf-q">{q.quant}</span><span className="muted hf-gb">{gb(q.bytes)}</span><FitTag gb={q.bytes / 1024 ** 3} ram={props.availableRam} />
                      {q.quant === rec && <span className="chip static">Recommended</span>}
                      <span className="grow" />
                      {ollama ? (have(name) ? <span className="badge">Installed</span> : <button className={`btn btn-sm ${q.quant === rec ? "btn-primary" : ""}`} disabled={props.busy || d.gated} onClick={() => void props.onDownload(name)}>↓ Download</button>) : null}
                    </div>
                  );
                })}
              </div>
              {shown.length < d.quants.length && <button className="link-btn" onClick={() => setAllSizes(true)}>Show all {d.quants.length} sizes (smaller and experimental ones)</button>}
              {ollama ? <p className="muted small">Downloads go to Ollama as <code>{d.ollama}:SIZE</code>. Fit compares the file size plus about 20% working memory with your free RAM.</p>
                : <div className="row"><p className="muted small grow">LM Studio picks the best size for your PC itself.</p>{have(d.lmstudio) ? <span className="badge">Installed</span> : <button className="btn btn-primary" disabled={props.busy || d.gated} onClick={() => void props.onDownload(d.lmstudio)}>↓ Download in LM Studio</button>}</div>}
            </>
          ) : (
            <>
              <p className="small">This model is not in GGUF format, so Ollama and LM Studio can't run it directly. Many popular models have a GGUF version made by the community.</p>
              <div className="row"><button className="btn" onClick={() => void search({ query: short(d.id).slice(0, 60).replace(/[^\w .-]/g, " ") + " GGUF", task: "", sort: "downloads", gguf: true })}>Find a GGUF version</button></div>
              {d.files.length > 0 && <ul className="small hf-files">{d.files.slice(0, 12).map((f) => <li key={f.name}><span className="mono">{f.name}</span> <span className="muted">{gb(f.bytes)}</span></li>)}</ul>}
            </>
          )}
        </section>
        <section className="card hf-readme">
          <h3>Model card</h3>
          {d.readme ? <MiniMarkdown text={d.readme} onLink={onLink} /> : <p className="muted">This model has no model card, or it needs sign-in to read. Open it on Hugging Face for more.</p>}
          <p className="muted small">Text from the model's Hugging Face page. Images, charts and comments are on Hugging Face.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="hf-store">
      {bar}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {followBanner}
      {searching && results ? (
        <>
          <div className="row"><span className="muted small grow">{results.length} models · live from Hugging Face</span><button className="link-btn" onClick={() => { setFilters({ query: "", task: "", sort: "trendingScore", gguf: true }); setResults(null); }}>← Back to featured</button></div>
          <div className="hf-grid">{results.map((m) => card(m, props.availableRam))}</div>
          {!results.length && <p className="muted">Nothing matches. Try a shorter search or turn off "Runs in {ollama ? "Ollama" : "LM Studio"}".</p>}
        </>
      ) : !home ? (
        <p className="muted">{loading ? "Loading what's trending on Hugging Face…" : "Hugging Face could not be reached."}</p>
      ) : (
        <>
          {home.hero && (
            <section className="hf-hero hf-feature">
              <div className="grow">
                <span className="chip static">🔥 #1 trending this week</span>
                <h2 className="hf-title big">{short(home.hero.id)}</h2>
                <p className="muted">by {home.hero.author}{home.hero.task ? ` · ${TASK_LABEL[home.hero.task] ?? home.hero.task}` : ""}{home.hero.license ? ` · ${home.hero.license}` : ""} · updated {ago(home.hero.updated)}</p>
                <div className="row"><button className="btn btn-primary" onClick={() => void open(home.hero!.id)}>See sizes & download</button><button className="btn" onClick={() => openSite(`https://huggingface.co/${home.hero!.id}`)}>Open on Hugging Face ↗</button><FitTag gb={estimateGb(home.hero.id)} ram={props.availableRam} about /></div>
              </div>
              <div className="hf-stats">
                {[[`↓ ${compact(home.hero.downloads)}`, "downloads"], [`♥ ${compact(home.hero.likes)}`, "likes"], [estimateGb(home.hero.id) ? `~${estimateGb(home.hero.id)} GB` : "—", "typical download"], [home.hero.gguf ? "GGUF" : "—", "format"]].map(([a, b]) => (
                  <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>
                ))}
              </div>
            </section>
          )}
          {ROWS.map((r, i) => home.rows[i]?.length ? (
            <section key={r.title} className="hf-row">
              <div className="row"><h3 className="grow">{r.title}</h3><button className="link-btn" onClick={() => void search(r.filters)}>See all →</button></div>
              <div className="hf-grid">{home.rows[i].slice(0, 4).map((m) => card(m, props.availableRam))}</div>
            </section>
          ) : null)}
          <p className="muted small">Live from the public Hugging Face model list. Only your search words and filters are sent. "Should fit" is estimated from the model's size in its name; open a model for exact file sizes. Check each model's license before using it.</p>
        </>
      )}
    </div>
  );
}

