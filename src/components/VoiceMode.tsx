// 5.8 (N65): hands-free voice mode. Listens, notices when you stop talking, sends what you said (speech to
// text runs locally first, like push-to-talk), reads the answer aloud with this computer's voices and
// listens again. Tap to interrupt; Esc or End leaves voice mode.
import { useEffect, useRef, useState } from "react";
import { Recorder, transcribe } from "../lib/speech";
import { errorText } from "../lib/api";

type Phase = "listening" | "hearing" | "transcribing" | "thinking" | "speaking" | "paused";
const SPEECH_LEVEL = 0.025; // RMS above this counts as speech
const END_SILENCE_MS = 1300;

/** Markdown and code out, so the voice reads sentences, not symbols. */
export function speakable(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " (code is on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_>|#]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

export function VoiceMode(props: { busy: boolean; answer: { id: string; text: string } | null; onSend: (text: string) => void; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>("listening");
  const [heard, setHeard] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const rec = useRef<Recorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef(0);
  const spoken = useRef<string | null>(props.answer?.id ?? null);
  const sentAt = useRef(0);
  const alive = useRef(true);
  // 5.12 (CHAT-28): the level meter's AudioContext (closed with the mic, on every path), and whether the
  // chat got busy after we sent (so a blocked or failed send doesn't leave "Thinking…" forever).
  const audio = useRef<AudioContext | null>(null);
  const sawBusy = useRef(false);
  // The newest props for callbacks started by the mic timer (created on an earlier render).
  const latest = useRef(props);
  latest.current = props;
  const answerBefore = useRef<string | null>(null);

  const stopMic = () => {
    window.clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audio.current?.close().catch(() => {});
    audio.current = null;
  };

  const listen = async () => {
    if (!alive.current) return;
    stopMic();
    setPhase("listening");
    setErr(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s;
      const ctx = new AudioContext();
      audio.current = ctx;
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Float32Array(an.fftSize);
      const r = new Recorder();
      await r.start();
      rec.current = r;
      let speaking = false;
      let quietSince = 0;
      timer.current = window.setInterval(() => {
        an.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
        setLevel(Math.min(1, rms * 12));
        const now = performance.now();
        if (rms > SPEECH_LEVEL) {
          if (!speaking) { speaking = true; setPhase("hearing"); }
          quietSince = 0;
        } else if (speaking) {
          if (!quietSince) quietSince = now;
          else if (now - quietSince > END_SILENCE_MS) {
            void finish();
          }
        }
      }, 100);
    } catch {
      setErr("Omnex couldn't use the microphone. Allow microphone access for Omnex in Windows Settings → Privacy → Microphone.");
      setPhase("paused");
    }
  };

  const finish = async () => {
    const r = rec.current;
    rec.current = null;
    stopMic();
    if (!r) return;
    setPhase("transcribing");
    try {
      const wav = await r.stop();
      const text = (wav ? await transcribe(wav) : "").trim();
      if (!alive.current) return;
      if (!text) return void listen();
      setHeard(text);
      setPhase("thinking");
      sentAt.current = Date.now();
      sawBusy.current = false;
      answerBefore.current = latest.current.answer?.id ?? null;
      latest.current.onSend(text);
    } catch (e) {
      setErr(errorText(e));
      setPhase("paused");
    }
  };

  // A finished answer after we sent something: read it aloud, then listen again.
  useEffect(() => {
    const a = props.answer;
    if (props.busy || !a || phase !== "thinking" || spoken.current === a.id || !sentAt.current) return;
    spoken.current = a.id;
    const text = speakable(a.text);
    if (!text) return void listen();
    setPhase("speaking");
    const u = new SpeechSynthesisUtterance(text);
    u.onend = () => alive.current && void listen();
    u.onerror = () => alive.current && void listen();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }, [props.busy, props.answer?.id, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // 5.12 (CHAT-28): the send ended (or never started) without a new answer: say so and listen again.
  useEffect(() => {
    if (phase !== "thinking") return;
    if (props.busy) {
      sawBusy.current = true;
      return;
    }
    const a = props.answer;
    if (a && a.id !== answerBefore.current) return; // a new answer: the effect above reads it aloud
    const giveUp = () => {
      if (!alive.current) return;
      const u = new SpeechSynthesisUtterance("No answer this time. Check the chat window.");
      u.onend = () => alive.current && void listen();
      u.onerror = () => alive.current && void listen();
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      setPhase("speaking");
    };
    if (sawBusy.current) return giveUp();
    const t = window.setTimeout(giveUp, 4000); // the send never started (blocked before it began)
    return () => window.clearTimeout(t);
  }, [props.busy, props.answer?.id, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    alive.current = true;
    void listen();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    return () => {
      alive.current = false;
      window.removeEventListener("keydown", esc);
      window.speechSynthesis.cancel();
      stopMic();
      void rec.current?.stop().catch(() => "");
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const interrupt = () => {
    if (phase === "speaking") { window.speechSynthesis.cancel(); void listen(); }
    else if (phase === "hearing") { void finish(); }
    else if (phase === "paused" || phase === "thinking") { void listen(); }
  };
  const label: Record<Phase, string> = { listening: "Listening…", hearing: "Hearing you…", transcribing: "Writing down what you said…", thinking: "Thinking… (tap to talk again)", speaking: "Speaking (tap to interrupt)", paused: "Paused (tap to listen)" };

  return (
    <div className="voice-mode" role="dialog" aria-label="Voice mode">
      <button className={"vm-orb vm-" + phase} onClick={interrupt} aria-label={label[phase]} style={{ ["--lvl" as string]: String(phase === "hearing" || phase === "listening" ? level : 0) }} />
      <div className="vm-state">{label[phase]}</div>
      {heard && <div className="vm-heard small muted">You: {heard}</div>}
      {err && <div className="small tone-warn">{err}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-sm" onClick={props.onClose}>End voice mode</button>
      </div>
      <p className="small muted vm-foot">Speech to text runs on this PC first; answers are read with this computer's voices.</p>
    </div>
  );
}
