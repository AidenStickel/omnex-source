// Voice page → Health (voice extras, loaded when opened): service lights with Start buttons, one Fix-it button,
// the start-up self-check's result, and the voice data (export the brain, import one, storage use).
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../../lib/api";
import { askYes } from "../../../lib/ask";
import { checkHealth, fixAll, lastSelfCheck, realHealth, startOne, type Light } from "../../../lib/voice/v3/health";
import { isTraining } from "../../../lib/voice/v3/trainControl";
import { BRAIN_CHANGED } from "../../../lib/voice/v3/brainStore";
import { voiceController } from "../../VoiceControl";
import "./extras.css";

interface Part { key: string; label: string; bytes: number; files: number }
const size = (b: number) => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(1)} GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} bytes`);

export function HealthSheet() {
  const ctl = useMemo(() => voiceController(), []);
  const [lights, setLights] = useState<Light[] | null>(null);
  const [busy, setBusy] = useState("");
  const [parts, setParts] = useState<Part[] | null>(null);
  const [msg, setMsg] = useState("");
  const check = () => void checkHealth(realHealth).then(setLights).catch(() => setLights([]));
  const storage = () => void invoke<Part[]>("voice3_storage").then(setParts).catch(() => setParts([]));
  useEffect(() => {
    check();
    storage();
  }, []);
  const work = async (label: string, f: () => Promise<void>) => {
    setBusy(label);
    setMsg("");
    try {
      await f();
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy("");
  };
  const down = (lights ?? []).filter((l) => !l.up);
  const self = lastSelfCheck();
  const exportBrain = () => work("export", async () => {
    const path = await invoke<string>("voice3_export");
    if (path) setMsg(`Saved the voice brain to ${path}.`);
  });
  const importBrain = () => work("import", async () => {
    // A running practice would save the old brain's results over the imported one when it ends.
    const ap = await import("../../../lib/voice/v3/autopilot");
    if (isTraining() || ap.autopilotBusy()) return setMsg("Practice is running. Stop it (Memory → Stop practice), then import.");
    if (!(await askYes("Replace this PC's voice brain with one from a file? What it knows now is kept as before-import.json in the voice folder."))) return;
    const kinds = await invoke<string[]>("voice3_import");
    if (!kinds.length) return;
    await ctl.store.load();
    (await import("../../../lib/voice/v3/ladderDeps")).resetLadder();
    window.dispatchEvent(new Event(BRAIN_CHANGED));
    setMsg(`Imported: ${kinds.join(", ")}.`);
    storage();
  });

  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        <div className="card">
          <div className="row"><h4 className="grow">Services</h4>
            <button className="btn btn-sm" onClick={check} disabled={!!busy}>Check again</button>
            <button className="btn btn-sm btn-primary" disabled={!!busy || !down.length} onClick={() => void work("fix", async () => setLights(await fixAll(lights ?? [], realHealth)))}>{busy === "fix" ? "Starting…" : "Fix it"}</button>
          </div>
          {lights === null ? <p className="muted small">Checking…</p> : (
            <ul className="vx-lights small">
              {lights.map((l) => (
                <li key={l.key}>
                  <span className={`vx-light ${l.up ? "up" : "down"}`} aria-hidden />
                  <span className="grow">{l.name} <span className="muted">· {l.up ? "running" : "not running"}</span>{l.note ? <span className="vx-warn"> · {l.note}</span> : null}</span>
                  {!l.up && <button className="btn btn-sm" disabled={!!busy} onClick={() => void work(l.key, async () => setLights(await startOne(l.key)))}>{busy === l.key ? "Starting…" : "Start"}</button>}
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">Fix it starts everything that is down. The voice-copy API only matters when your main voice uses it.</p>
        </div>
        <div className="card">
          <h4>Start-up check</h4>
          <p className="small">{self ? `${self.text} (${new Date(self.at).toLocaleTimeString()})` : "Runs once, a little after Omnex starts with voice control on."}</p>
        </div>
      </div>
      <div className="vp-stack">
        <div className="card">
          <h4>Voice data</h4>
          {parts === null ? <p className="muted small">…</p> : (
            <table className="small vx-table">
              <tbody>{parts.map((p) => <tr key={p.key}><td>{p.label}</td><td>{size(p.bytes)}</td><td className="muted">{p.key === "recordings" ? `${p.files} files` : ""}</td></tr>)}</tbody>
            </table>
          )}
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => void exportBrain()}>Export the brain…</button>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => void importBrain()}>Import a brain…</button>
          </div>
          {msg && <p className="small">{msg}</p>}
          <p className="muted small">The brain is what voice control learned on this PC: corrections, meanings, the small model and practice wordings.</p>
        </div>
      </div>
    </div>
  );
}
