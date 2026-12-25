// Voice control 3, Phase 2: "Record my voice". About 20 minutes of prompted reading (command phrases and your
// names), saved as WAV + text on this computer (G:\OmnexWork\voice-data\owner by default) with a manifest the
// voice test and the hearing check read. Nothing is uploaded. Press Record, read the line, press Next.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { ACTIONS } from "../../lib/voice/commands";
import { CATALOG } from "../../lib/voice/catalog";
import { encodeWav, toBase64 } from "../../lib/speech";
import { downsample } from "../../lib/voice/audio";
import { TEST_PHRASES } from "../../lib/voice/v3/voiceTest";

interface VoiceData { dir: string; clips: number; seconds: number }

/** About 300 lines: the voice test first, then every built-in example, then sentences with names. */
export function readingList(names: string[] = []): string[] {
  const named = names.slice(0, 40).flatMap((n) => [`open ${n}`, `close ${n}`, `switch to ${n}`]);
  return [...new Set([...TEST_PHRASES, ...ACTIONS.flatMap((a) => a.examples), ...CATALOG.map((c) => c.example), ...named])].slice(0, 320);
}

export function VoiceRecord(props: { names: string[] }) {
  const lines = readingList(props.names);
  const [st, setSt] = useState<VoiceData | null>(null);
  const [i, setI] = useState(0);
  const [rec, setRec] = useState(false);
  const [err, setErr] = useState("");
  const buf = useRef<{ ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode; parts: Float32Array[] } | null>(null);

  useEffect(() => {
    void invoke<VoiceData>("voice3_data").then((s) => {
      setSt(s);
      setI(Math.min(s.clips, lines.length - 1));
    }).catch(() => {});
    return () => void stopMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopMic = () => {
    const b = buf.current;
    buf.current = null;
    if (!b) return null;
    b.node.onaudioprocess = null;
    b.node.disconnect();
    b.stream.getTracks().forEach((t) => t.stop());
    const rate = b.ctx.sampleRate;
    void b.ctx.close().catch(() => {});
    const total = b.parts.reduce((n, p) => n + p.length, 0);
    const all = new Float32Array(total);
    let at = 0;
    for (const p of b.parts) (all.set(p, at), (at += p.length));
    return { all, rate };
  };

  const start = async () => {
    setErr("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const node = ctx.createScriptProcessor(4096, 1, 1);
      const parts: Float32Array[] = [];
      node.onaudioprocess = (e) => parts.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
      buf.current = { ctx, stream, node, parts };
      setRec(true);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const next = async (keep: boolean) => {
    const r = stopMic();
    setRec(false);
    if (keep && r && r.all.length > r.rate * 0.4) {
      const wav = toBase64(encodeWav(downsample(r.all, r.rate, 16000), 16000));
      const name = `${String(i + 1).padStart(4, "0")}-${lines[i].replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}`;
      try {
        setSt(await invoke<VoiceData>("voice3_data", { name, wavBase64: wav, text: lines[i] }));
      } catch (e) {
        return setErr(errorText(e));
      }
    }
    const n = Math.min(lines.length - 1, i + 1);
    setI(n);
    if (keep && n !== i) void start();
  };

  const mins = st ? Math.round(st.seconds / 6) / 10 : 0;
  return (
    <div className="vc-record">
      <p className="muted small">
        {st ? `${st.clips} lines, ${mins} of about 20 minutes, in ${st.dir}.` : "…"} Your recordings stay on this computer. Omnex uses them to check how well it hears you (the voice test and the hearing check read the same list).
      </p>
      <p>
        <b>
          {i + 1}/{lines.length}: “{lines[i]}”
        </b>
      </p>
      <div className="row" style={{ gap: 8 }}>
        {rec ? (
          <>
            <button className="btn btn-sm btn-primary" onClick={() => void next(true)}>Next (keeps this one)</button>
            <button className="btn btn-sm" onClick={() => void next(false)}>Skip</button>
            <button className="btn btn-sm" onClick={() => (stopMic(), setRec(false))}>Pause</button>
          </>
        ) : (
          <button className="btn btn-sm btn-primary" onClick={() => void start()}>Record</button>
        )}
      </div>
      {err && <p className="small tone-warn">{err}</p>}
    </div>
  );
}
