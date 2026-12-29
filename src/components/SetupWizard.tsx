// N197 Setup wizard: a new user gets a working home AI in one evening. Loaded only when opened
// (React.lazy), so it adds nothing to start-up. Rules: src/lib/setupWizard.ts. Rust: setup_wizard.rs.
import { useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import { clearModelCache, refreshProviders } from "../lib/providers";
import { CalibrateButton } from "./calibrate/CalibrateButton";
import {
  EXTRAS, STEPS, canDownload, choiceOf, downloadBytes, errorAdvice, gb, hardwareLines, licenseLine, nextStep, progressLine, speedLine,
  type Progress, type Scan, type StepId, type TestResult,
} from "../lib/setupWizard";

export default function SetupWizard({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<StepId>("computer");
  const [scan, setScan] = useState<Scan | null>(null);
  const [folder, setFolder] = useState<string | undefined>(undefined);
  const [chosen, setChosen] = useState("");
  const [running, setRunning] = useState<{ port: number; model: string } | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [downloadedOk, setDownloadedOk] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  const load = async (f?: string) => {
    setError("");
    const s = await invoke<Scan>("wizard_scan", { folder: f ?? null });
    setScan(s);
    setFolder(s.hardware.folder);
    setChosen(c => (c && s.recommendation.choices.some(x => x.id === c) ? c : s.recommendation.pick?.id ?? s.recommendation.choices[0]?.id ?? ""));
  };
  useEffect(() => {
    void load().catch(e => setError(errorText(e)));
    closeRef.current?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await f(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const choice = scan ? choiceOf(scan, chosen) : undefined;
  const pickFolder = () => run(async () => {
    const f = await invoke<string | null>("installs_pick_folder");
    if (f) await load(f);
  });
  const download = () => run(async () => {
    if (!choice) return;
    const ch = new Channel<Progress>();
    ch.onmessage = setProgress;
    setProgress({ stage: "start", pct: 0, line: "Starting…" });
    await invoke<string>("wizard_download", { model: choice.id, folder: folder ?? null, onProgress: ch });
    setDownloadedOk(true);
    await load(folder);
  });
  const startAndTest = () => run(async () => {
    setResult(null);
    if (running) {
      setResult(await invoke<TestResult>("wizard_test_running", { port: running.port, model: running.model }));
    } else if (choice) {
      const r = await invoke<{ port: number; test: TestResult }>("wizard_start", { model: choice.id, folder: folder ?? null });
      setResult(r.test);
      clearModelCache("llamacpp");
      void refreshProviders().catch(() => {});
    }
  });
  const open = (page: string) => { window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page })); onClose(); };
  const go = () => setStep(nextStep(step, { useRunning: !!running }));
  const index = STEPS.findIndex(s => s.id === step);
  const allowed = scan && choice ? canDownload(scan, choice) : null;
  const advice = errorAdvice(error);

  return <div className="modal-backdrop" onClick={() => !busy && onClose()}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="wizard-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 720 }}>
      <div className="row"><h2 id="wizard-title" className="grow">Set up your home AI</h2><button ref={closeRef} className="btn btn-sm" disabled={busy} onClick={onClose}>Close</button></div>
      <ol className="row small" aria-label="Steps" style={{ listStyle: "none", padding: 0, gap: 12, flexWrap: "wrap" }}>
        {STEPS.map((s, i) => <li key={s.id} aria-current={s.id === step ? "step" : undefined} className={s.id === step ? "" : "muted"}>{i + 1}. {s.title}{i < index ? " ✓" : ""}</li>)}
      </ol>
      {!scan && !error && <p className="muted" role="status">Reading this computer…</p>}

      {scan && step === "computer" && <section>
        <p>Omnex read this computer. Nothing leaves it.</p>
        <dl>{hardwareLines(scan.hardware).map(l => <div className="row" key={l.label}><dt className="grow muted">{l.label}</dt><dd>{l.value}</dd></div>)}</dl>
        <div className="row"><span className="grow small">Models go to <span className="mono">{scan.hardware.folder}</span></span><button className="btn btn-sm" disabled={busy} onClick={() => void pickFolder()}>Change folder</button></div>
        {scan.recommendation.notes.map(n => <p key={n} className="small">{n}</p>)}
      </section>}

      {scan && step === "model" && <section>
        {scan.running.filter(r => r.models.length).map(r => <label key={r.port} className="model-row row">
          <input type="radio" name="wizard-model" checked={running?.port === r.port} onChange={() => setRunning({ port: r.port, model: r.models[0] })} />
          <span className="grow"><strong>Use {r.label}, which is already running</strong><br /><span className="small muted">No download. Port {r.port}.</span></span>
          {running?.port === r.port && r.models.length > 1 && <select aria-label={`${r.label} model`} value={running.model} onChange={e => setRunning({ port: r.port, model: e.target.value })}>{r.models.map(m => <option key={m}>{m}</option>)}</select>}
        </label>)}
        {scan.recommendation.choices.map(c => <label key={c.id} className="model-row row">
          <input type="radio" name="wizard-model" checked={!running && chosen === c.id} onChange={() => { setRunning(null); setChosen(c.id); }} />
          <span className="grow">
            <strong>{c.name}</strong> {scan.recommendation.pick?.id === c.id && <span className="badge">Recommended</span>}
            <br /><span className="small">{gb(c.downloadBytes)} download · needs about {gb(c.memoryBytes)} of memory · {speedLine(c)}</span>
            <br /><span className="small muted">{licenseLine(c)}</span>
            {!c.fitsMemory && <><br /><span className="small">May be slow or not fit on this computer.</span></>}
            {!c.fitsDisk && <><br /><span className="small">Not enough free space in this folder.</span></>}
          </span>
        </label>)}
        {scan.recommendation.blocked && <div className="alert alert-warn" role="alert">{scan.recommendation.blocked}</div>}
        {scan.engineHint && !running && <div className="alert alert-warn">{scan.engineHint}</div>}
        <p className="muted small">Speeds are estimates from your memory. The engine is llama.cpp (MIT license).</p>
      </section>}

      {scan && step === "download" && choice && <section>
        <p>{downloadBytes(scan, choice) ? <>Omnex downloads <strong>{gb(downloadBytes(scan, choice))}</strong> from the official pages and checks every file's SHA-256 before using it.</> : <>{choice.name} is already here and checked.</>}</p>
        {scan.engineBytes > 0 && <p className="small">This includes llama.cpp, the engine that runs the model.</p>}
        {allowed && !allowed.ok && <div className="alert alert-warn" role="alert">{allowed.reason}</div>}
        {progress && <div aria-live="polite"><div className="install-bar" aria-hidden><i style={{ width: `${progress.pct ?? 10}%` }} /></div><span className="small mono wrap">{progressLine(progress)}</span></div>}
        {downloadedOk && <div className="alert alert-ok" role="status">Downloaded and checked.</div>}
      </section>}

      {step === "test" && <section>
        <p>{running ? "Omnex sends one short test message to the home AI that's running." : "Omnex starts the engine, connects it and sends one short test message. Loading takes up to a few minutes."}</p>
        {busy && <p className="muted" role="status">Starting and testing…</p>}
        {result && <div className="alert alert-ok" role="status">It works. The home AI said: “{result.reply}” ({result.seconds.toFixed(1)} s)</div>}
        {result && <p className="small">Pick it in AI Chat's model menu{running ? "" : " under llama.cpp"}. The engine stops when Omnex quits; turn on “Start with Omnex” on AI & Setup to start it every time.</p>}
      </section>}

      {step === "extras" && <section>
        <p>Your home AI is ready. Three extras, if you want them:</p>
        <div className="grid">{EXTRAS.map(x => <div className="card" key={x.id}><h3>{x.title}</h3><p className="small">{x.about}</p><button className="btn btn-sm" onClick={() => open(x.page)}>Open {x.title}</button></div>)}</div>
        <p className="small row" style={{ gap: 8 }}>Using voice control? Teach Omnex your voice, step by step: <CalibrateButton tool="voice" small /></p>
        <p className="small row" style={{ gap: 8 }}>Have a webcam? Teach CRT Bot your hands, face and moves: <CalibrateButton tool="camera" small /></p>
      </section>}

      {error && <div className="alert alert-error" role="alert">{error}{advice && <><br />{advice}</>}</div>}
      <div className="modal-actions">
        {index > 0 && step !== "extras" && <button className="btn" disabled={busy} onClick={() => { setError(""); setStep(step === "test" && running ? "model" : STEPS[index - 1].id); }}>Back</button>}
        {step === "computer" && <button className="btn btn-primary" disabled={!scan || busy} onClick={go}>Next</button>}
        {step === "model" && <button className="btn btn-primary" disabled={busy || (!running && !choice)} onClick={go}>Next</button>}
        {step === "download" && !downloadedOk && <button className="btn btn-primary" disabled={busy || !allowed?.ok} onClick={() => void download()}>{error ? "Try again" : downloadBytes(scan!, choice!) ? "Download" : "Check again"}</button>}
        {step === "download" && downloadedOk && <button className="btn btn-primary" onClick={go}>Next</button>}
        {step === "test" && !result && <button className="btn btn-primary" disabled={busy} onClick={() => void startAndTest()}>{error ? "Try again" : "Start and test"}</button>}
        {step === "test" && result && <button className="btn btn-primary" onClick={go}>Next</button>}
        {step === "extras" && <button className="btn btn-primary" onClick={onClose}>Finish</button>}
      </div>
    </div>
  </div>;
}
