// "Learn my voice" (owner's answer 4, only my voice): the owner reads a few short lines; each is turned into a
// voiceprint vector on this computer (sherpa-onnx speaker model, Rust argus_voiceprint) and the average is saved
// as this computer's voiceprint (device.argus.voiceprint, never synced). Nothing is uploaded or kept as audio.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { encodeWav, toBase64 } from "../../lib/speech";
import { downsample } from "../../lib/voice/audio";
import { micConstraints } from "../../lib/voice/v3/switches";
import { COMPANION_SETTINGS_EVENT } from "../../lib/companion/settings";
import { enroll, ENROLL_LINES, ENROLL_MIN } from "../../lib/argus/talk/voiceprint";
import { VOICEPRINT_KEY } from "../../lib/argus/talk/settings";

const REC_MS = 4500;

/** Records one line: mono float samples at the context's rate. */
async function record(ms: number): Promise<{ samples: Float32Array; rate: number }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
  const ctx = new AudioContext();
  try {
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const parts: Float32Array[] = [];
    node.onaudioprocess = (e) => parts.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    src.connect(node);
    node.connect(ctx.destination);
    await new Promise((r) => window.setTimeout(r, ms));
    node.disconnect();
    src.disconnect();
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) out.set(p, at), (at += p.length);
    return { samples: out, rate: ctx.sampleRate };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  }
}

export function EnrollVoice(props: { onDone: (saved: boolean) => void }) {
  const [ready, setReady] = useState<{ ready: boolean; problem: string | null } | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const got = useRef<number[][]>([]);

  useEffect(() => {
    void invoke<{ ready: boolean; problem: string | null }>("argus_voiceprint_status").then(setReady).catch((e) => setReady({ ready: false, problem: errorText(e) }));
  }, []);

  const take = async () => {
    setBusy(true);
    setMsg("Recording… read the line now.");
    try {
      const r = await record(REC_MS);
      const wav = toBase64(encodeWav(downsample(r.samples, r.rate, 16000), 16000));
      const v = await invoke<number[]>("argus_voiceprint", { wavBase64: wav });
      got.current.push(v);
      const next = step + 1;
      if (next < ENROLL_LINES.length) {
        setStep(next);
        setMsg(`Got it (${got.current.length} of ${ENROLL_LINES.length}).`);
        return;
      }
      const res = enroll(got.current);
      if (!res.print) {
        got.current = [];
        setStep(0);
        setMsg(`That didn't work: ${res.why}`);
        return;
      }
      await api.settingsSet(VOICEPRINT_KEY, JSON.stringify(res.print));
      await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
      setMsg("Saved. Argus knows your voice now.");
      props.onDone(true);
    } catch (e) {
      setMsg(`Recording failed: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  if (!ready) return <p className="muted small">Checking voice recognition…</p>;
  if (!ready.ready) return <p className="muted small">{ready.problem}</p>;
  return (
    <div className="argus-enroll">
      <p className="small">Read each line in your normal voice ({ENROLL_LINES.length} lines, at least {ENROLL_MIN} needed). Audio stays on this computer.</p>
      <blockquote className="argus-line">“{ENROLL_LINES[step]}”</blockquote>
      <div className="row gap">
        <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void take()}>{busy ? "Listening…" : `Record line ${step + 1}`}</button>
        {got.current.length >= ENROLL_MIN && !busy && (
          <button className="btn btn-sm" onClick={() => { const r = enroll(got.current); if (r.print) void api.settingsSet(VOICEPRINT_KEY, JSON.stringify(r.print)).then(() => emit(COMPANION_SETTINGS_EVENT, {})).then(() => props.onDone(true)); else setMsg(r.why); }}>Save with {got.current.length}</button>
        )}
        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => props.onDone(false)}>Cancel</button>
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}
