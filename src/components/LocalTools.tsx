// 5.9: local AI tools on the Local AI Center page. Live CPU/GPU monitor with a heat warning, benchmarks,
// the best model per task (one click makes it a Smart Router rule), and weekly local model updates.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../lib/api";
import { ModelPicker } from "./ModelPicker";

// N177: one reader for every brand (gpu.rs).
interface Gpu { name: string; brand: string; load: number | null; usedMb: number | null; totalMb: number | null; heatC: number | null; powerW: number | null }
interface Hw { cpu: number; memUsed: number; memTotal: number; cpuTempC: number | null; gpus: Gpu[]; gpuNote: string | null }
interface Bench { task: string; ms: number; tokensPerSec: number | null; ok: boolean; preview: string }
interface Pick { task: string; label: string; providerId: string; model: string; why: string }

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;
const tone = (v: number, warn: number, bad: number) => (v >= bad ? "bad" : v >= warn ? "warn" : "ok");

function Meter(props: { label: string; value: number; text: string; warn?: number; bad?: number }) {
  return (
    <div className="dw-line">
      <div className="row small"><span className="grow">{props.label}</span><b>{props.text}</b></div>
      <div className="plan-meter"><i className={tone(props.value, props.warn ?? 75, props.bad ?? 90)} style={{ width: `${Math.min(100, Math.max(0, props.value))}%` }} /></div>
    </div>
  );
}

export function LocalTools() {
  const [hw, setHw] = useState<Hw | null>(null);
  const [prefs, setPrefs] = useState<Record<string, string>>({});
  const [benchModel, setBenchModel] = useState("ollama::");
  const [bench, setBench] = useState<Bench[] | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const load = () => void invoke<Hw>("hw_now").then(setHw).catch(() => {});
    load();
    const t = window.setInterval(load, 3000);
    api.settingsAll().then(setPrefs).catch(() => {});
    invoke<Pick[]>("best_models").then(setPicks).catch(() => {});
    return () => window.clearInterval(t);
  }, []);
  const setPref = (k: string, v: string) => { setPrefs((p) => ({ ...p, [k]: v })); void api.settingsSet(k, v); };
  const runBench = () => {
    const [p, m] = benchModel.split("::");
    if (!p || !m) return;
    setBusy(true); setBench(null); setMsg(null);
    invoke<Bench[]>("model_benchmark", { providerId: p, model: m })
      .then((r) => { setBench(r); return invoke<Pick[]>("best_models").then(setPicks); })
      .catch((e) => setMsg(errorText(e)))
      .finally(() => setBusy(false));
  };
  const gpuLimit = Number(prefs["hw.gpuLimit"] ?? 85);
  const cpuLimit = Number(prefs["hw.cpuLimit"] ?? 95);
  return (
    <div className="local-tools">
      <div className="card">
        <h3>This computer, live</h3>
        {!hw ? <p className="muted small">Reading…</p> : (
          <div className="hw-grid">
            <div>
              <Meter label="CPU" value={hw.cpu} text={`${Math.round(hw.cpu)}%`} />
              <Meter label="Memory" value={(hw.memUsed / Math.max(1, hw.memTotal)) * 100} text={`${gb(hw.memUsed)} of ${gb(hw.memTotal)}`} />
              {hw.cpuTempC !== null && <Meter label="CPU temperature" value={hw.cpuTempC} text={`${Math.round(hw.cpuTempC)} °C`} warn={cpuLimit - 10} bad={cpuLimit} />}
            </div>
            <div>
              {hw.gpus.map((g) => (
                <div key={g.name}>
                  <div className="small"><b>{g.name}</b></div>
                  {g.load !== null && <Meter label="GPU load" value={g.load} text={`${Math.round(g.load)}%`} />}
                  {g.usedMb !== null && g.totalMb !== null && <Meter label="GPU memory" value={(g.usedMb / Math.max(1, g.totalMb)) * 100} text={`${(g.usedMb / 1024).toFixed(1)} of ${(g.totalMb / 1024).toFixed(1)} GB`} />}
                  {g.usedMb !== null && g.totalMb === null && <div className="row small dw-line"><span className="grow">GPU memory in use</span><b>{(g.usedMb / 1024).toFixed(1)} GB</b></div>}
                  {g.heatC !== null && <Meter label="GPU temperature" value={g.heatC} text={`${Math.round(g.heatC)} °C`} warn={gpuLimit - 10} bad={gpuLimit} />}
                  {g.powerW !== null && <div className="row small dw-line"><span className="grow">GPU power</span><b>{Math.round(g.powerW)} W</b></div>}
                </div>
              ))}
              {hw.gpuNote && <p className="muted small">{hw.gpuNote}</p>}
            </div>
          </div>
        )}
        <div className="row wrap small">
          <label className="row"><input type="checkbox" checked={prefs["hw.heatWarn"] !== "0"} onChange={(e) => setPref("hw.heatWarn", e.target.checked ? "1" : "0")} /> Warn me when it runs hot</label>
          <label className="row">GPU limit <input className="input narrow" type="number" min={60} max={100} value={gpuLimit} onChange={(e) => setPref("hw.gpuLimit", e.target.value)} /> °C</label>
          <label className="row">CPU limit <input className="input narrow" type="number" min={60} max={110} value={cpuLimit} onChange={(e) => setPref("hw.cpuLimit", e.target.value)} /> °C</label>
        </div>
      </div>

      <div className="card">
        <h3>Benchmark a model</h3>
        <p className="muted small">Runs the same three short tasks (a quick answer, an email, a small function) and times them on this PC. Results also feed AI status and the best-model picks.</p>
        <div className="row wrap">
          <ModelPicker value={benchModel} onChange={setBenchModel} />
          <button className="btn btn-primary btn-sm" disabled={busy || !benchModel.split("::")[1]} onClick={runBench}>{busy ? "Running…" : "Run benchmark"}</button>
        </div>
        {bench && (
          <table className="table">
            <thead><tr><th>Task</th><th>Time</th><th>Speed</th><th>Answer starts</th></tr></thead>
            <tbody>{bench.map((b) => <tr key={b.task}><td>{b.task}</td><td className="mono">{(b.ms / 1000).toFixed(1)} s</td><td className="mono">{b.tokensPerSec !== null ? `${b.tokensPerSec} tok/s` : "failed"}</td><td className="small muted">{b.preview.slice(0, 90)}</td></tr>)}</tbody>
          </table>
        )}
        {msg && <p className="small tone-warn">{msg}</p>}
      </div>

      <div className="card">
        <h3>Best model for each task</h3>
        <p className="muted small">From your own last 60 days: thumbs up and down, answers that worked, and measured speed. “Use” adds a Smart Router rule so that kind of message goes there when Auto is on.</p>
        {picks.length === 0 ? <p className="muted small">Not enough answers yet. Chat a little, vote on answers, or run a benchmark.</p> : (
          <table className="table">
            <tbody>{picks.map((p) => (
              <tr key={p.task}>
                <td><b>{p.label}</b></td>
                <td className="mono">{p.model}</td>
                <td className="muted small">{p.why}</td>
                <td><button className="btn btn-sm" onClick={() => void invoke("best_model_use", { task: p.task, providerId: p.providerId, model: p.model }).then(() => setMsg(`Smart Router now sends ${p.label.toLowerCase()} to ${p.model}.`)).catch((e) => setMsg(errorText(e)))}>Use</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3>Keep local models up to date</h3>
        <div className="row wrap">
          <label className="row small"><input type="checkbox" checked={prefs["local.autoUpdate"] === "1"} onChange={(e) => setPref("local.autoUpdate", e.target.checked ? "1" : "0")} /> Once a week, download newer versions of my Ollama models (only what changed)</label>
          <button className="btn btn-sm" onClick={() => void invoke<number>("local_update_now").then((n) => setMsg(`Checking ${n} models for updates; see Downloads.`)).catch((e) => setMsg(errorText(e)))}>Update now</button>
        </div>
      </div>
    </div>
  );
}
