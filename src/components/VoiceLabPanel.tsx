// Installs → Voice lab on this PC: which voice servers answer, Start (the server's own script) and Stop
// (only servers Omnex started). The rules live in src-tauri/src/installs/voicelab.rs.
import { useEffect, useState } from "react";
import { errorText } from "../lib/api";
import { labSummary, serverLine, voiceLab, type LabStatus } from "../lib/voiceLab";

export function VoiceLabPanel() {
  const [lab, setLab] = useState<LabStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (key: string | null, f: () => Promise<LabStatus>) => {
    setBusy(key ?? "check");
    setError(null);
    try {
      setLab(await f());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => {
    void run(null, voiceLab.status);
  }, []);

  return (
    <section className="hf-card">
      <div className="row">
        <h3 className="ins-label grow">Voice servers {lab && <span className="muted small">· {labSummary(lab.servers)}</span>}</h3>
        <button className="btn btn-sm" onClick={() => void run(null, voiceLab.status)} disabled={!!busy}>{busy === "check" ? "Checking…" : "↻ Check again"}</button>
      </div>
      {lab && !lab.dir && <p className="muted small">Omnex didn't find a voice lab folder (OmnexWork\voicelab on one of your drives).</p>}
      {lab?.dir && <p className="muted small mono wrap">{lab.dir}</p>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {lab?.servers.map((s) => {
        const st = serverLine(s);
        return (
          <div className="row" key={s.key}>
            <span className="grow">{s.name} <span className="muted small mono">:{s.port}</span></span>
            <span className={`ins-st tone-${st.tone}`}>{st.text}</span>
            {s.canStart && <button className="btn btn-sm" onClick={() => void run(s.key, () => voiceLab.start(s.key))} disabled={!!busy}>{busy === s.key ? "Starting…" : "Start"}</button>}
            {s.canStop && <button className="btn btn-sm" onClick={() => void run(s.key, () => voiceLab.stop(s.key))} disabled={!!busy}>{busy === s.key ? "Stopping…" : "Stop"}</button>}
          </div>
        );
      })}
      <p className="muted small">Start runs the server's own script from the voice lab folder. Omnex stops only servers it started.</p>
    </section>
  );
}
