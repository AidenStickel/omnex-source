import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import { clearModelCache, refreshProviders } from "../lib/providers";
import { LocalTuningButton } from "../components/LocalTuningButton";
import { LocalTools } from "../components/LocalTools";
import { GradedBenchmark } from "../components/GradedBenchmark";
import { useSettings } from "../lib/settings";
import { isPillTheme } from "../lib/themes";
import { HubActions } from "../components/pills/PillShell";
import { AiHome } from "../components/libai/AiHome";
import { LaIcon } from "../components/libai/ui";
import "../pills-libai.css";
// N197: the setup wizard loads only when opened.
const SetupWizard = lazy(() => import("../components/SetupWizard"));
// The portable brain: a small card; its panel loads only when opened.
const BrainCard = lazy(() => import("../components/brain/BrainCard"));
// One-press local AI setup: the panel (and the curated list behind it) loads only when the button is pressed.
const OnePressPanel = lazy(() => import("../components/onepress/OnePressPanel"));
const ONEPRESS_OPEN = "omnex:onepress-open";
const ONEPRESS_FLAG = "omnex.onepress.open";
type Model = { id: string; label: string; bytes: number; quantization: string; parameters: string; instances: string[]; gpuBytes: number | null; context: number | null; modelType: string };
type Hardware = { cpu: string; cores: number; totalRam: number; availableRam: number; architecture: string };
type Download = { id: string; provider: string; model: string; status: string; completed: number; total: number; detail: string };
type Bench = { seconds: number; tokens: number | null; tokensPerSecond: number | null; rateBasis: string };

type CtxChoice = { ctx: number; mb: number; fits: boolean | null };
type CtxInfo = { limit: number | null; chosen: number; using: number; choices: CtxChoice[]; freeMb: number | null; gpu: string | null; note: string | null };

const gib = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GiB`;
const k = (n: number) => `${Math.round(n / 1024)}K`;

/** N179: how much context Ollama models get, with a memory estimate against free graphics memory. */
function OllamaMemory({ models }: { models: Model[] }) {
  const [pick, setPick] = useState(models.find(m => m.instances.length)?.id ?? models[0]?.id ?? "");
  const [info, setInfo] = useState<CtxInfo | null>(null);
  const [err, setErr] = useState("");
  const model = models.find(m => m.id === pick) ?? models[0];
  const load = () => {
    if (!model) return;
    void invoke<CtxInfo>("ollama_ctx_info", { model: model.id, weightsBytes: model.bytes, loadedBytes: model.gpuBytes })
      .then(i => { setInfo(i); setErr(""); }).catch(e => setErr(errorText(e)));
  };
  useEffect(load, [model?.id, model?.bytes, model?.gpuBytes]);
  const save = (ctx: number) => void invoke<number>("ollama_ctx_set", { ctx }).then(load).catch(e => setErr(errorText(e)));
  const using = info?.choices.find(c => c.ctx === info.using);
  return <section className="card"><h2>Ollama memory</h2>
    <p className="muted small">How much of the chat an Ollama model can read at once. More context uses more graphics memory. Applies to every Ollama model, up to each model's own limit.</p>
    <div className="row wrap">
      <label>Model<select value={model?.id ?? ""} onChange={e => setPick(e.target.value)}>{models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      {info && <label>Context<select aria-label="Ollama context" value={info.chosen} onChange={e => save(Number(e.target.value))}>
        <option value={0}>Auto (from Speed)</option>
        {info.choices.filter(c => [8192, 16384, 32768, 65536].includes(c.ctx)).map(c => <option key={c.ctx} value={c.ctx}>{k(c.ctx)} · about {(c.mb / 1024).toFixed(1)} GB{c.fits === false ? " · too big" : ""}</option>)}
      </select></label>}
    </div>
    {info && <p className="small">{info.limit ? `This model's limit: ${k(info.limit)}.` : "This model doesn't state a limit."} It gets {k(info.using)}{using ? `, about ${(using.mb / 1024).toFixed(1)} GB` : ""}. {info.freeMb !== null ? `Free graphics memory: ${(info.freeMb / 1024).toFixed(1)} GB${info.gpu ? ` on ${info.gpu}` : ""}.` : "Free graphics memory is unknown."}</p>}
    {using?.fits === false && <div className="alert alert-warn" role="alert">This may not fit in free graphics memory. Part of the model would move to the CPU and answers get slow. Pick a smaller context or close other apps.</div>}
    {info?.note && <p className="muted small">{info.note}</p>}
    {err && <div className="alert alert-error" role="alert">{err}</div>}
    <p className="muted small">Estimates are rough: model weights, plus memory for the context and some working space.</p>
  </section>;
}
/** 5.5: OmniRoute is switched off for now (src-tauri/src/providers/mod.rs DISABLED). */
const OMNIROUTE_ENABLED = false;

export function LocalModelsPage() {
  const { settings } = useSettings();
  const pills = isPillTheme(settings.theme);
  const [gateway, setGateway] = useState<{ installed: boolean; managed: boolean } | null>(null);
  const [gatewayHealth, setGatewayHealth] = useState("Checking gateway…");
  const [provider, setProvider] = useState("ollama");
  const [models, setModels] = useState<Model[]>([]);
  const [hardware, setHardware] = useState<Hardware | null>(null);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [modelName, setModelName] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bench, setBench] = useState<Record<string, Bench>>({});
  const [server, setServer] = useState<{ managed: boolean; installed: boolean } | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profiles, setProfiles] = useState<{ name: string; speed: string; usage: string }[]>([]);
  const [params, setParams] = useState("7");
  const [bits, setBits] = useState("4");
  const generation = useRef(0);
  const [wizard, setWizard] = useState(false);
  const [onePress, setOnePress] = useState<{ from: string } | null>(null);
  // "Set up my local AI" by voice (or a notice) opens the panel here.
  useEffect(() => {
    const open = (from: string) => setOnePress({ from });
    const flag = sessionStorage.getItem(ONEPRESS_FLAG);
    if (flag) {
      sessionStorage.removeItem(ONEPRESS_FLAG);
      try { open(String(JSON.parse(flag).from || "button")); } catch { open("button"); }
    }
    const on = (e: Event) => { sessionStorage.removeItem(ONEPRESS_FLAG); open(String((e as CustomEvent).detail?.from || "button")); };
    window.addEventListener(ONEPRESS_OPEN, on);
    return () => window.removeEventListener(ONEPRESS_OPEN, on);
  }, []);
  const refresh = async () => {
    const g = generation.current;
    const result = await invoke<Model[]>("local_models", { provider });
    if (g === generation.current) setModels(result);
    clearModelCache(provider); void refreshProviders().catch(() => {});
  };
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(""); setNotice(""); try { await f(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  useEffect(() => {
    generation.current++; setModels([]); setError(""); setServer(null);
    void refresh().catch(e => setError(errorText(e)));
    void invoke<{ managed: boolean; installed: boolean }>("local_server_status", { provider }).then(setServer).catch(() => {});
    return () => { generation.current++; };
  }, [provider]);
  useEffect(() => {
    let active = true;
    const poll = async () => {
      const [h, d] = await Promise.allSettled([invoke<Hardware>("local_hardware"), invoke<Download[]>("local_downloads")]);
      if (!active) return;
      if (h.status === "fulfilled") setHardware(h.value);
      if (d.status === "fulfilled") setDownloads(d.value);
    };
    void poll(); const timer = window.setInterval(() => void poll(), 3000);
    void invoke<typeof profiles>("local_profiles").then(setProfiles).catch(e => setError(errorText(e)));
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const refreshGateway = async () => {
    setGateway(await invoke("local_server_status", { provider: "omniroute" }));
    const providers = await invoke<{ id: string; detail: string }[]>("provider_status_list");
    setGatewayHealth(providers.find(p => p.id === "omniroute")?.detail ?? "Provider unavailable");
  };
  useEffect(() => { if (OMNIROUTE_ENABLED) void refreshGateway().catch(e => setGatewayHealth(errorText(e))); }, []);
  const [filter, setFilter] = useState("");
  const shown = models.filter(m => !filter.trim() || [m.label, m.id, m.parameters, m.quantization, m.modelType].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  const estimate = Math.max(0, Number(params) || 0) * 1e9 * Number(bits) / 8 * 1.2;
  const toBench = () => document.getElementById("la-bench")?.scrollIntoView({ behavior: "smooth", block: "start" });
  return <div className="page integration-page">
    {/* Pill Tabs (P2-D): the AI hub opens with the example's one-press hero, Your models and Who answers; the page's buttons sit on the title row. */}
    {pills ? <HubActions>
      <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "aimodels" }))}><LaIcon n="dl" s={14} /> Get models</button>
      {/* The example's third button, "Add connection", is left out: Advanced shows 9 tabs, and Connections is one of them. */}
      {settings.advancedMode && <button className="btn" onClick={toBench}>Benchmark</button>}
    </HubActions> : <><div className="row"><h1 className="grow">Local AI Center</h1><LocalTuningButton /></div>
    <p className="muted">Manage downloaded models, monitor memory and compare performance on this computer.</p></>}
    {/* One press: the best model for every local AI feature on this PC, installed, wired up and tested. */}
    {pills ? <AiHome models={models} hardware={hardware} onOnePress={(from) => setOnePress({ from })} onTune={toBench} />
      : <section className="card row"><div className="grow"><h2>Best models for this PC</h2><p className="muted small">One press reads this PC, finds the best, smartest and fastest local models for every feature, explains how each fits, and sets them all up when you say yes.</p></div><button className="btn btn-primary" onClick={() => setOnePress({ from: "button" })}>Find the best models</button></section>}
    {onePress && <Suspense fallback={<p role="status" className="muted small">Loading…</p>}><OnePressPanel key={onePress.from} from={onePress.from} onClose={() => setOnePress(null)} /></Suspense>}
    {/* N197: a new user gets a working home AI in one evening. */}
    <section className="card row"><div className="grow"><h2>New to home AI?</h2><p className="muted small">The setup wizard reads this computer, picks one model, downloads and checks it, starts it and sends a test message.</p></div><button className="btn btn-primary" onClick={() => setWizard(true)}>Set up home AI</button></section>
    {wizard && <Suspense fallback={null}><SetupWizard onClose={() => setWizard(false)} /></Suspense>}
    {/* 5.9: live monitor, heat warning, benchmarks, best model per task, weekly updates. */}
    <LocalTools />
    {/* N178: graded benchmark, two models compared from one click. */}
    <div id="la-bench"><GradedBenchmark /></div>
    <Suspense fallback={null}><BrainCard /></Suspense>
    {OMNIROUTE_ENABLED && <section className="card"><div className="row"><h2 className="grow">OmniRoute gateway</h2><button className="btn" disabled={busy} onClick={() => void run(refreshGateway)}>Check gateway</button><button className="btn" disabled={busy || !gateway?.installed} onClick={() => void run(async () => { try { await invoke("local_server_control", { provider: "omniroute", action: gateway?.managed ? "stop" : "start" }); } finally { await refreshGateway(); } })}>{gateway?.managed ? "Stop managed gateway" : "Start gateway"}</button></div>
      <p role="status">{gatewayHealth}</p><p className="muted">Routes requests through your configured upstream providers. Cloud and offline restrictions still apply, even when the gateway runs on this computer.</p>
      <p className="small muted">Configure its endpoint and optional API key in Connections. Omnex starts an installed server on localhost and stops only its own process. Manage upstream accounts and routing in the OmniRoute dashboard.</p>
      {gateway && !gateway.installed && <p className="small">Install Node.js and OmniRoute separately using <code>npm install -g omniroute</code>, then restart Omnex. No gateway software is downloaded automatically.</p>}
    </section>}
    {hardware && <div className="grid"><div className="card"><h3>Computer</h3><strong>{hardware.cpu}</strong><p className="muted">{hardware.cores} logical cores · {hardware.architecture}</p></div><div className="card"><h3>System RAM</h3><strong>{gib(hardware.availableRam)} available / {gib(hardware.totalRam)} total</strong><progress aria-label="System RAM used" max={hardware.totalRam} value={hardware.totalRam - hardware.availableRam} /><p className="muted small">Live system reading. Other applications share this memory.</p></div><div className="card"><h3>GPU memory</h3><strong>{models.some(m => m.gpuBytes !== null) ? `${gib(models.reduce((n,m) => n + (m.gpuBytes ?? 0), 0))} allocated to Ollama models` : "Not reported by this runtime"}</strong><p className="muted small">Model allocation is not total GPU capacity or utilization. LM Studio does not report VRAM through this API. Integrated GPUs may share system RAM.</p></div></div>}
    <div className="card"><div className="row"><label className="grow">Runtime<select value={provider} disabled={busy} onChange={e => setProvider(e.target.value)}><option value="ollama">Ollama</option><option value="lmstudio">LM Studio</option></select></label><button className="btn" disabled={busy} onClick={() => void run(refresh)}>Refresh models</button><button className="btn" disabled={busy || !server?.installed} onClick={() => void run(async () => { await invoke("local_server_control", { provider, action: server?.managed ? "stop" : "start" }); setServer(await invoke("local_server_status", { provider })); if (!server?.managed) await refresh(); else setModels([]); })}>{server?.managed ? "Stop managed server" : "Start server"}</button></div>
      <p className="muted small">Uses your localhost endpoint from Connections. Server controls need the installed Ollama or lms CLI. Omnex stops only a server it started; stop an externally running server in its own app.</p>
      {provider === "lmstudio" && <details><summary>LM Studio API authentication</summary><form className="row" onSubmit={e => { e.preventDefault(); void run(async () => { await invoke("local_runtime_token", { secret: token }); setToken(""); setNotice("Runtime token saved in the OS credential store."); await refresh(); }); }}><input aria-label="LM Studio API token" type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} /><button className="btn" disabled={busy || !token}>Save token</button><button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await invoke("local_runtime_token", { secret: "" }); setNotice("Runtime token removed."); })}>Clear token</button></form></details>}
    </div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}{notice && <p role="status">{notice}</p>}{busy && <p role="status">Working… Model loading or benchmarking can take up to three minutes.</p>}
    {provider === "ollama" && models.length > 0 && <OllamaMemory models={models} />}
    <section className="card"><div className="row"><h2 className="grow">Downloaded models</h2>{models.length > 0 && <span className="muted small">{shown.length} of {models.length}</span>}</div>
      {models.length > 0 && <input aria-label="Search downloaded models" placeholder="Search downloaded models by name, size or quantization" value={filter} onChange={e => setFilter(e.target.value)} />}
      {!models.length && <p className="muted">No models listed. Start the runtime, then refresh; errors above explain connection or version requirements.</p>}
      {models.length > 0 && !shown.length && <p className="muted">No downloaded model matches "{filter}".</p>}
      {shown.map(m => <article className="model-row" key={m.id}><div className="row"><strong className="grow">{m.label}</strong><span className="badge">{m.instances.length ? `${m.instances.length} loaded` : "On disk"}</span></div><p className="mono small wrap">{m.id}</p><p className="muted">{m.bytes ? gib(m.bytes) : "Size unknown"} · {m.parameters} · {m.quantization} · {m.modelType}{m.context ? ` · Context ${m.context.toLocaleString()}` : ""}</p>
        {hardware && m.bytes > 0 && <p className="small">{m.bytes * 1.2 < hardware.availableRam ? "Estimated weights fit available RAM; context and runtime overhead still need additional memory." : "Weights plus estimated overhead may exceed available RAM. Try a smaller model, lower quantization, or close other apps."}</p>}
        {m.gpuBytes !== null && <p className="small">Runtime-reported GPU allocation: {gib(m.gpuBytes)}</p>}
        <div className="row"><button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { await invoke("local_model_action", { provider, model: m.id, action: "load" }); await refresh(); })}>Load</button>
          {m.instances.map(id => <button key={id} className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { await invoke("local_model_action", { provider, model: id, action: "unload" }); await refresh(); })}>Unload{m.instances.length > 1 ? ` ${id}` : ""}</button>)}
          <button className="btn btn-sm" disabled={busy || m.modelType !== "llm"} onClick={() => void run(async () => { const result = await invoke<Bench>("local_model_action", { provider, model: m.id, action: "benchmark" }); setBench(prev => ({ ...prev, [`${provider}:${m.id}`]: result })); await refresh(); })}>Run benchmark</button></div>
        {bench[`${provider}:${m.id}`] && <p role="status">{bench[`${provider}:${m.id}`].seconds.toFixed(2)} s total · {bench[`${provider}:${m.id}`].tokens ?? "Unknown"} output tokens · {bench[`${provider}:${m.id}`].tokensPerSecond?.toFixed(1) ?? "Unknown"} tokens/s ({bench[`${provider}:${m.id}`].rateBasis}). Fixed 128-token test; results depend on warm/cold loading.</p>}
      </article>)}
    </section>
    <section className="card row"><div className="grow"><h2>Browse and download models</h2><p className="muted small">Popular for Ollama and the live Hugging Face store moved to Installs → AI models.</p></div><button className="btn btn-primary" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "aimodels" }))}>Open AI models →</button></section>
    <section className="card"><h2>Download by name</h2><form className="row" onSubmit={e => { e.preventDefault(); void run(async () => { await invoke("local_download_start", { provider, model: modelName.trim() }); setModelName(""); setDownloads(await invoke("local_downloads")); }); }}><input className="grow" aria-label="Model identifier" value={modelName} onChange={e => setModelName(e.target.value)} placeholder={provider === "ollama" ? "Ollama model name, e.g. qwen3:4b" : "LM Studio catalog ID or Hugging Face model URL"} /><button className="btn btn-primary" disabled={busy || !modelName.trim()}>Download</button></form><p className="muted small">Downloads require internet and free disk space. Ollama progress is per layer. LM Studio downloads can be cancelled in LM Studio. Refresh models after completion.</p>
      {downloads.map(d => <div className="model-row" key={d.id}><div className="row"><strong className="grow wrap">{d.provider} · {d.model}</strong><span>{d.status}</span>{d.provider === "ollama" && ["starting", "downloading"].includes(d.status) && <button className="btn btn-sm" onClick={() => void run(async () => { await invoke("local_download_cancel", { id: d.id }); setDownloads(await invoke("local_downloads")); })}>Cancel</button>}</div><progress aria-label={`Download ${d.model}`} max={d.total || 1} value={d.total ? Math.min(d.completed,d.total) : undefined} /><p className="small muted">{d.detail}{d.total > 0 ? ` · ${gib(d.completed)} / ${gib(d.total)}` : ""}</p></div>)}
    </section>
    <div className="grid"><section className="card"><h2>Quantization & memory estimate</h2><label>Parameters (billions)<input type="number" min="0.1" max="1000" step="0.1" value={params} onChange={e => setParams(e.target.value)} /></label><label>Bits per weight<select value={bits} onChange={e => setBits(e.target.value)}>{[2,3,4,5,6,8,16].map(n => <option key={n} value={n}>{n} bit</option>)}</select></label><p><strong>About {gib(estimate)}</strong> for weights with 20% estimated overhead.</p><p className="muted small">This is a rough estimate, not a compatibility guarantee. KV cache, context length, architecture and runtime add memory. Lower quantization saves memory but can reduce quality. Q4–Q5 is a useful comparison point; benchmark on your hardware.</p></section>
      <section className="card"><h2>Performance profiles</h2><p className="muted">Save the current speed and resource settings. Apply a profile before loading a model or starting a chat.</p><LocalTuningButton /><form className="row" onSubmit={e => { e.preventDefault(); void run(async () => { await invoke("local_profile_save", { name: profileName }); setProfiles(await invoke("local_profiles")); setProfileName(""); }); }}><input aria-label="Profile name" value={profileName} maxLength={60} placeholder="Coding, quick questions…" onChange={e => setProfileName(e.target.value)} /><button className="btn" disabled={busy || !profileName.trim()}>Save current</button></form>{profiles.map(p => <div className="row" key={p.name}><span className="grow">{p.name} · {p.speed} / {p.usage}</span><button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { await invoke("local_tuning_set", { speed: p.speed, usage: p.usage }); window.dispatchEvent(new Event("omnex:tuning-changed")); setNotice(`Applied ${p.name}. Reload a loaded LM Studio model to change its context length.`); })}>Apply</button><button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { await invoke("local_profile_remove", { name: p.name }); setProfiles(await invoke("local_profiles")); })}>Remove</button></div>)}</section></div>
  </div>;
}
