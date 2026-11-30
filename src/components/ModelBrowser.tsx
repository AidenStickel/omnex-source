import { useMemo, useState } from "react";
import { HuggingFaceStore } from "./HuggingFaceStore";
import { CATALOG_CHECKED, fits, searchCatalog } from "../lib/modelCatalog";

const LABELS = ["all", "tools", "thinking", "vision", "coding", "embedding"] as const;
const FIT_TEXT = { fits: "Fits your RAM", tight: "Tight fit", "too-big": "Likely too big", unknown: "" } as const;

/** 5.2: browse popular Ollama models; 5.7: live Hugging Face store (HuggingFaceStore). */
export function ModelBrowser(props: { provider: string; availableRam?: number; installed: string[]; busy: boolean; onDownload: (model: string) => Promise<void> }) {
  const [source, setSource] = useState<"popular" | "hub">(props.provider === "ollama" ? "popular" : "hub");
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState<string>("all");
  const popular = useMemo(() => searchCatalog(query, label), [query, label]);
  const ollama = props.provider === "ollama";
  const have = (name: string) => props.installed.some((m) => m === name || m === `${name}:latest` || (name.endsWith(":latest") && m === name.slice(0, -7)));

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
      {source === "popular" && (
        <form className="row" onSubmit={(e) => e.preventDefault()}>
          <input className="grow" aria-label="Search models" placeholder="Filter by name, maker, size or use" value={query} onChange={(e) => setQuery(e.target.value)} />
        </form>
      )}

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

      {source === "hub" && <HuggingFaceStore provider={props.provider} availableRam={props.availableRam} installed={props.installed} busy={props.busy} onDownload={props.onDownload} />}
    </section>
  );
}
