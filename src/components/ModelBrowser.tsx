import { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { CATALOG_CHECKED, fits, searchCatalog } from "../lib/modelCatalog";

type HubModel = { id: string; downloads: number; likes: number; updated: string | null; task: string | null; ollama: string; lmstudio: string };
const LABELS = ["all", "tools", "thinking", "vision", "coding", "embedding"] as const;
const FIT_TEXT = { fits: "Fits your RAM", tight: "Tight fit", "too-big": "Likely too big", unknown: "" } as const;
const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n));

/** 5.2: browse popular Ollama models and search Hugging Face GGUF models, then download in one click. */
export function ModelBrowser(props: { provider: string; availableRam?: number; installed: string[]; busy: boolean; onDownload: (model: string) => Promise<void> }) {
  const [source, setSource] = useState<"popular" | "hub">(props.provider === "ollama" ? "popular" : "hub");
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState<string>("all");
  const [hub, setHub] = useState<HubModel[] | null>(null);
  const [hubBusy, setHubBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popular = useMemo(() => searchCatalog(query, label), [query, label]);
  const ollama = props.provider === "ollama";
  const have = (name: string) => props.installed.some((m) => m === name || m === `${name}:latest` || (name.endsWith(":latest") && m === name.slice(0, -7)));

  async function searchHub(e?: React.FormEvent) {
    e?.preventDefault();
    setHubBusy(true);
    setError(null);
    try {
      setHub(await invoke<HubModel[]>("local_catalog_search", { query }));
    } catch (x) {
      setError(errorText(x));
    } finally {
      setHubBusy(false);
    }
  }

  return (
    <section className="card model-browser">
      <div className="row">
        <h2 className="grow">Browse models</h2>
        <div className="seg" role="tablist" aria-label="Model source">
          <button role="tab" aria-selected={source === "popular"} className={source === "popular" ? "on" : ""} disabled={!ollama} onClick={() => setSource("popular")}>Popular for Ollama</button>
          <button role="tab" aria-selected={source === "hub"} className={source === "hub" ? "on" : ""} onClick={() => setSource("hub")}>Search Hugging Face</button>
        </div>
      </div>
      {!ollama && <p className="muted small">LM Studio downloads Hugging Face models. Switch the runtime above to Ollama to see the popular Ollama list.</p>}
      <form className="row" onSubmit={source === "hub" ? searchHub : (e) => e.preventDefault()}>
        <input className="grow" aria-label="Search models" placeholder={source === "hub" ? "Search Hugging Face, e.g. qwen3 coder" : "Filter by name, maker, size or use"} value={query} onChange={(e) => setQuery(e.target.value)} />
        {source === "hub" && <button className="btn" disabled={hubBusy || !query.trim()}>{hubBusy ? "Searching…" : "Search"}</button>}
      </form>
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {source === "popular" && ollama && (
        <>
          <div className="row chip-row">
            {LABELS.map((l) => (
              <button key={l} className={`chip ${label === l ? "on" : ""}`} onClick={() => setLabel(l)}>{l === "all" ? "All" : l[0].toUpperCase() + l.slice(1)}</button>
            ))}
          </div>
          <p className="muted small">{popular.length} models · from the Ollama library, checked {CATALOG_CHECKED}. Sizes are download sizes; "fits" compares them with your free RAM.</p>
          <div className="browse-grid">
            {popular.map((m) => (
              <article className="browse-card" key={m.name}>
                <div className="row"><strong className="grow">{m.name}</strong><span className="muted small">{m.family}</span></div>
                <p className="small">{m.description}</p>
                <div className="row chip-row">{m.labels.map((l) => <span className="chip static" key={l}>{l}</span>)}</div>
                <div className="tag-list">
                  {m.tags.map((t) => {
                    const name = t.tag === "latest" ? m.name : `${m.name}:${t.tag}`;
                    const f = fits(t.gb, props.availableRam);
                    return (
                      <div className="tag-row" key={t.tag}>
                        <span className="mono grow">{t.tag}</span>
                        <span className="muted small">{t.gb === null ? "size shown at download" : t.gb < 1 ? `${Math.round(t.gb * 1024)} MB` : `${t.gb} GB`}</span>
                        {f !== "unknown" && <span className={`fit fit-${f}`}>{FIT_TEXT[f]}</span>}
                        {have(name) ? <span className="badge">Installed</span> : <button className="btn btn-sm" disabled={props.busy} onClick={() => void props.onDownload(name)}>Download</button>}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
          {!popular.length && <p className="muted">No popular model matches. Try Search Hugging Face for more.</p>}
        </>
      )}

      {source === "hub" && (
        <>
          <p className="muted small">Searches the public Hugging Face list for GGUF models (the format Ollama and LM Studio run), most downloaded first. Nothing is sent except your search words. Check each model's license and size on its page before using it.</p>
          {hub && !hub.length && <p className="muted">No GGUF models found. Try a shorter search.</p>}
          {hub?.map((m) => (
            <div className="model-row" key={m.id}>
              <div className="row">
                <strong className="grow wrap">{m.id}</strong>
                <span className="muted small">↓ {compact(m.downloads)} · ♥ {compact(m.likes)}{m.updated ? ` · ${m.updated.slice(0, 10)}` : ""}</span>
                {have(ollama ? m.ollama : m.lmstudio) ? <span className="badge">Installed</span> : <button className="btn btn-sm" disabled={props.busy} onClick={() => void props.onDownload(ollama ? m.ollama : m.lmstudio)}>Download</button>}
              </div>
              <p className="mono small muted wrap">{ollama ? `ollama pull ${m.ollama}` : m.lmstudio}{m.task ? ` · ${m.task}` : ""}</p>
            </div>
          ))}
          {ollama && hub && hub.length > 0 && <p className="muted small">Ollama picks a default quantization (usually Q4_K_M). To choose another, type <code>hf.co/owner/repo:Q8_0</code> in Download by name.</p>}
        </>
      )}
    </section>
  );
}
