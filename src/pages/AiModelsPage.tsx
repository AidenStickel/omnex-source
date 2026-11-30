// 5.6.4: Installs → AI models. Browse models and download models in one place, in the Hugging Face
// store design: the live Hugging Face store, Popular for Ollama (store cards with a page per model)
// and On this PC. Running, tuning and benchmarks stay in AI & Setup → Local models.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import { clearModelCache, refreshProviders } from "../lib/providers";
import { CATALOG_CHECKED, fits, searchCatalog, type CatalogModel } from "../lib/modelCatalog";
import { HuggingFaceStore } from "../components/HuggingFaceStore";

type Model = { id: string; label: string; bytes: number; quantization: string; parameters: string; instances: string[]; modelType: string };
type Hardware = { availableRam: number; totalRam: number };
type Download = { id: string; provider: string; model: string; status: string; completed: number; total: number; detail: string };
type Source = "hub" | "ollama" | "pc";

const LABELS = ["all", "tools", "thinking", "vision", "coding", "embedding"] as const;
const FIT_TEXT = { fits: "Fits your PC", tight: "Tight fit", "too-big": "Too big", unknown: "" } as const;
const size = (gb: number | null) => (gb === null ? "size at download" : gb < 1 ? `${Math.round(gb * 1024)} MB` : `${gb} GB`);
const gib = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`;

/** Largest tag that fits, else the smallest. */
function bestTag(m: CatalogModel, ram?: number) {
  const ok = m.tags.filter((t) => fits(t.gb, ram) === "fits");
  return ok.length ? ok[ok.length - 1] : m.tags[0];
}

function Tile(props: { name: string; big?: boolean }) {
  const hue = [...props.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 3);
  return <div className={"hf-tile" + (props.big ? " big" : "")} style={{ background: `linear-gradient(135deg, hsl(${hue} 60% 66%), hsl(${(hue + 100) % 360} 50% 44%))` }}>{props.name[0]?.toUpperCase()}</div>;
}
function Fit(props: { gb: number | null; ram?: number }) {
  const f = fits(props.gb, props.ram);
  return f === "unknown" ? null : <span className={`fit fit-${f}`}>● {FIT_TEXT[f]}</span>;
}

export function AiModelsPage() {
  const [provider, setProvider] = useState<"ollama" | "lmstudio">("ollama");
  const [source, setSource] = useState<Source>("hub");
  const [models, setModels] = useState<Model[]>([]);
  const [hardware, setHardware] = useState<Hardware | null>(null);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState<string>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const ram = hardware?.availableRam;
  const ollama = provider === "ollama";

  const refresh = async () => {
    try {
      setModels(await invoke<Model[]>("local_models", { provider }));
    } catch {
      setModels([]);
    }
    clearModelCache(provider);
    void refreshProviders().catch(() => {});
  };
  useEffect(() => {
    void refresh();
    if (provider !== "ollama" && source === "ollama") setSource("hub");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);
  useEffect(() => {
    let active = true;
    let wasActive = false;
    const poll = async () => {
      const [h, d] = await Promise.allSettled([invoke<Hardware>("local_hardware"), invoke<Download[]>("local_downloads")]);
      if (!active) return;
      if (h.status === "fulfilled") setHardware(h.value);
      if (d.status === "fulfilled") {
        setDownloads(d.value);
        const running = d.value.some((x) => ["starting", "downloading"].includes(x.status));
        if (wasActive && !running) void refresh();
        wasActive = running;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => { active = false; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (f: () => Promise<void>) => { setBusy(true); setError(""); setNotice(""); try { await f(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  const download = (model: string) => run(async () => {
    await invoke("local_download_start", { provider, model });
    setDownloads(await invoke("local_downloads"));
    setNotice(`Downloading ${model} to ${ollama ? "Ollama" : "LM Studio"}. Progress shows at the top of this tab.`);
  });
  const have = (name: string) => models.some((m) => m.id === name || m.id === `${name}:latest` || (name.endsWith(":latest") && m.id === name.slice(0, -7)));
  const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
  const popular = useMemo(() => searchCatalog(query, label), [query, label]);
  const active = downloads.filter((d) => ["starting", "downloading", "failed"].includes(d.status));

  const head = (
    <div className="row hf-bar aim-head">
      <div className="seg" role="tablist" aria-label="Model source">
        <button role="tab" aria-selected={source === "hub"} className={source === "hub" ? "on" : ""} onClick={() => { setSource("hub"); setOpen(null); }}>🤗 Hugging Face</button>
        <button role="tab" aria-selected={source === "ollama"} className={source === "ollama" ? "on" : ""} disabled={!ollama} title={ollama ? "" : "Switch Download to: Ollama"} onClick={() => { setSource("ollama"); setOpen(null); }}>Popular for Ollama</button>
        <button role="tab" aria-selected={source === "pc"} className={source === "pc" ? "on" : ""} onClick={() => { setSource("pc"); setOpen(null); void refresh(); }}>On this PC · {models.length}</button>
      </div>
      <span className="grow" />
      <label className="row aim-runtime">Download to
        <select className="input" aria-label="Download to" value={provider} onChange={(e) => setProvider(e.target.value as "ollama" | "lmstudio")}>
          <option value="ollama">Ollama</option>
          <option value="lmstudio">LM Studio</option>
        </select>
      </label>
      {ram !== undefined && <span className="muted small">{gib(ram)} free memory</span>}
    </div>
  );

  const strip = active.length > 0 && (
    <section className="card aim-downloads">
      {active.slice(0, 4).map((d) => {
        const pct = d.total ? Math.round((d.completed / d.total) * 100) : null;
        return (
          <div className="row" key={d.id}>
            <strong className="aim-dl-name">{d.model}</strong>
            <div className="install-bar grow" aria-hidden><i style={{ width: `${pct ?? 5}%` }} /></div>
            <span className={`small ${d.status === "failed" ? "warn-text" : "muted"}`} title={d.detail}>{d.status === "failed" ? `Failed${d.detail ? `: ${d.detail.slice(0, 80)}` : ""}` : `${d.status}${pct !== null ? ` · ${pct}%` : ""}`}</span>
            {d.provider === "ollama" && ["starting", "downloading"].includes(d.status) && <button className="btn btn-sm" onClick={() => void invoke("local_download_cancel", { id: d.id }).catch(() => {})}>Cancel</button>}
          </div>
        );
      })}
    </section>
  );

  const messages = <>{error && <div className="alert alert-error" role="alert">{error}</div>}{notice && <p role="status" className="small">{notice}</p>}</>;

  // ---- Popular for Ollama: model page ----
  const shown = open ? popular.concat(searchCatalog("", "all")).find((m) => m.name === open) : undefined;
  if (source === "ollama" && shown) {
    const rec = bestTag(shown, ram);
    return (
      <div className="page installs-page integration-page hf-store aim-store">
        {head}{strip}{messages}
        <button className="link-btn" onClick={() => setOpen(null)}>← Back to Popular for Ollama</button>
        <section className="hf-hero hf-feature">
          <div className="grow">
            <span className="chip static">Ollama library</span>
            <div className="row ins-head"><Tile name={shown.name} big /><div><h2 className="hf-title big">{shown.name}</h2><span className="muted">by {shown.family}</span></div></div>
            <p className="muted ins-about">{shown.description}</p>
            <div className="row chip-row">{shown.labels.map((l) => <span className="chip static" key={l}>{l}</span>)}</div>
            <div className="row ins-actions">
              {(() => { const name = rec.tag === "latest" ? shown.name : `${shown.name}:${rec.tag}`; return have(name) ? <span className="badge">✓ {name} installed</span> : <button className="btn btn-primary" disabled={busy} onClick={() => void download(name)}>↓ Download recommended ({rec.tag} · {size(rec.gb)})</button>; })()}
            </div>
          </div>
          <div className="hf-stats">
            {[[String(shown.tags.length), "sizes"], [rec.tag, "recommended"], [size(rec.gb), "download"], [ram ? gib(ram) : "—", "free memory"]].map(([a, b]) => <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>)}
          </div>
        </section>
        <section className="card">
          <h3>Choose a size</h3>
          <div className="hf-sizes">
            {shown.tags.map((t) => {
              const name = t.tag === "latest" ? shown.name : `${shown.name}:${t.tag}`;
              return (
                <div className={`hf-size row ${t.tag === rec.tag ? "rec" : ""}`} key={t.tag}>
                  <span className="mono hf-q">{t.tag}</span><span className="muted hf-gb">{size(t.gb)}</span><Fit gb={t.gb} ram={ram} />
                  {t.tag === rec.tag && <span className="chip static">Recommended</span>}
                  <span className="grow" />
                  {have(name) ? <span className="badge">Installed</span> : <button className={`btn btn-sm ${t.tag === rec.tag ? "btn-primary" : ""}`} disabled={busy} onClick={() => void download(name)}>↓ Download</button>}
                </div>
              );
            })}
          </div>
          <p className="muted small">Sizes are download sizes from the Ollama library (checked {CATALOG_CHECKED}). Fit compares the size plus about 20% working memory with your free RAM.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="page installs-page integration-page aim-store">
      {head}{strip}{messages}

      {source === "hub" && <HuggingFaceStore provider={provider} availableRam={ram} installed={models.map((m) => m.id)} busy={busy} onDownload={download} />}

      {source === "ollama" && (
        <div className="hf-store">
          <form className="row hf-bar" onSubmit={(e) => e.preventDefault()}>
            <input className="input grow" aria-label="Search popular Ollama models" placeholder="Search popular models by name, maker, size or use" value={query} onChange={(e) => setQuery(e.target.value)} />
            {LABELS.map((l) => <button type="button" key={l} className={`chip ${label === l ? "on" : ""}`} onClick={() => setLabel(l)}>{l === "all" ? "All" : l[0].toUpperCase() + l.slice(1)}</button>)}
          </form>
          {!query && label === "all" && popular[0] && (() => {
            const top = popular.find((m) => fits(bestTag(m, ram).gb, ram) === "fits" && m.labels.includes("tools")) ?? popular[0];
            const rec = bestTag(top, ram);
            return (
              <section className="hf-hero hf-feature">
                <div className="grow">
                  <span className="chip static">★ Recommended for your PC</span>
                  <div className="row ins-head"><Tile name={top.name} big /><div><h2 className="hf-title big">{top.name}:{rec.tag}</h2><span className="muted">by {top.family} · Ollama library</span></div></div>
                  <p className="muted ins-about">{top.description}</p>
                  <div className="row ins-actions">
                    <button className="btn btn-primary" disabled={busy || have(`${top.name}:${rec.tag}`)} onClick={() => void download(`${top.name}:${rec.tag}`)}>{have(`${top.name}:${rec.tag}`) ? "✓ Installed" : `↓ Download ${size(rec.gb)}`}</button>
                    <button className="btn" onClick={() => setOpen(top.name)}>All sizes</button>
                    <Fit gb={rec.gb} ram={ram} />
                  </div>
                </div>
                <div className="hf-stats">
                  {[[rec.tag, "size"], [size(rec.gb), "download"], [String(top.tags.length), "sizes"], [top.labels[0] ?? "chat", "good for"]].map(([a, b]) => <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>)}
                </div>
              </section>
            );
          })()}
          <p className="muted small">{popular.length} models · from the Ollama library, checked {CATALOG_CHECKED}.</p>
          <div className="hf-grid">
            {popular.map((m) => {
              const rec = bestTag(m, ram);
              const name = rec.tag === "latest" ? m.name : `${m.name}:${rec.tag}`;
              return (
                <article className="hf-card" key={m.name}>
                  <button className="hf-card-main" onClick={() => setOpen(m.name)} title={m.description}>
                    <Tile name={m.name} />
                    <span className="hf-card-text"><strong>{m.name}</strong><span className="muted small">{m.family} · {m.tags.map((t) => t.tag).slice(0, 4).join(" · ")}</span></span>
                  </button>
                  <div className="row">
                    <Fit gb={rec.gb} ram={ram} /><span className="muted small">{rec.tag}</span>
                    <span className="grow" />
                    {have(name) ? <span className="ins-st tone-ok">✓ Installed</span> : <button className="btn btn-sm" disabled={busy} onClick={() => void download(name)}>Pull</button>}
                  </div>
                </article>
              );
            })}
          </div>
          {!popular.length && <p className="muted">No popular model matches. Try the Hugging Face store for more.</p>}
        </div>
      )}

      {source === "pc" && (
        <div className="hf-store">
          <div className="row"><span className="muted small grow">{ollama ? "Ollama" : "LM Studio"} · {models.length} models · {gib(models.reduce((n, m) => n + m.bytes, 0))}</span><button className="btn btn-sm" onClick={() => go("models")}>Benchmarks & tuning in Local models →</button></div>
          {models.length ? (
            <div className="hf-grid">
              {models.map((m) => (
                <article className="hf-card" key={m.id}>
                  <div className="hf-card-main"><Tile name={m.label || m.id} /><span className="hf-card-text"><strong>{m.label || m.id}</strong><span className="muted small">{m.bytes ? gib(m.bytes) : ""}{m.parameters ? ` · ${m.parameters}` : ""}{m.quantization ? ` · ${m.quantization}` : ""}</span></span></div>
                  <div className="row">
                    <span className={`ins-st tone-${m.instances.length ? "ok" : "muted"} grow`}>{m.instances.length ? "● Loaded" : "On disk"}</span>
                    {m.instances.length
                      ? <button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { for (const id of m.instances) await invoke("local_model_action", { provider, model: id, action: "unload" }); await refresh(); })}>Unload</button>
                      : <button className="btn btn-sm" disabled={busy || m.modelType === "embedding"} onClick={() => void run(async () => { await invoke("local_model_action", { provider, model: m.id, action: "load" }); await refresh(); })}>Load</button>}
                    <button className="btn btn-sm" onClick={() => go("chat")}>Chat</button>
                  </div>
                </article>
              ))}
            </div>
          ) : <p className="muted">No models on this computer yet, or {ollama ? "Ollama" : "LM Studio"} isn't running. Download one from the Hugging Face store or Popular for Ollama.</p>}
        </div>
      )}
    </div>
  );
}
