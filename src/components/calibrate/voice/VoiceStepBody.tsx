// Voice & command calibration: the live part of each step card. A level meter while the mic is open, then by
// kind: measure the room or your voice, pick a microphone, hear one try of the wake word / a sentence / a
// command / a test command (what was heard shows; a miss can be tried again), and the voice reply picks.
// Commands that were misunderstood ask "Did you mean …?" on the spot: Yes teaches it (applied on Stop), No skips.
import { useEffect, useRef, useState } from "react";
import { NAVIGATE } from "../../../lib/api";
import { TALK_STEPS } from "../../../lib/companion/talk";
import { describeStep } from "../../../lib/voice/commands";
import type { Capture } from "../../../lib/voice/calib/capture";
import { nameMisses, sameSteps } from "../../../lib/voice/calib/voiceApply";
import { VOICE_PREFS_CHANGED } from "../../../lib/voice/engines";
import { VOICE_LIBRARY_OPEN, VOICE_LIBRARY_OPEN_KEY } from "../../../lib/voice/library";
import { listAudioDevices, type AudioDevice } from "../../../lib/voice/v3/devices";
import { audioSetup } from "../../../lib/voice/v3/switches";
import { scoreItem } from "../../../lib/voice/v3/voiceTest";
import { strictWake } from "../../../lib/voice/v3/wake";
import { api } from "../../../lib/api";
import { voiceController } from "../../VoiceControl";
import type { StepBodyProps } from "../types";
import { liveDecide, targetOf } from "./voiceTool";

export interface VoiceEnv { cap: Capture; sensitivity: (profile: string) => number }

const HEAR = new Set(["wake", "read", "command", "test"]);
const thin = (xs: number[], n = 40) => (xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.floor((i * xs.length) / n)])).map((x) => Math.round(x * 10000) / 10000);
const p90 = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))] : 0);
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);

function Meter({ cap }: { cap: Capture }) {
  const [l, setL] = useState(0);
  useEffect(() => cap.onLevel((x) => setL(x)), [cap]);
  return <div className="cal-meter" aria-label="Microphone level"><i style={{ width: `${Math.min(100, Math.sqrt(l) * 220)}%` }} /></div>;
}

export function VoiceStepBody(props: StepBodyProps & { env: VoiceEnv }) {
  const { step, env } = props;
  const d = step.data ?? {};
  const [phase, setPhase] = useState<"wait" | "listen" | "think" | "done">("wait");
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState("");
  const [tries, setTries] = useState(0);
  const [ask, setAsk] = useState<{ heard: string; got: string } | null>(null);
  const [mics, setMics] = useState<AudioDevice[] | null>(null);
  const [err, setErr] = useState("");
  // Auto-next after "Nice!"; cancelled when the step changes first (Next, Skip, Back pressed meanwhile).
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (f: () => void, ms = 900) => void timers.current.push(window.setTimeout(f, ms));

  // Hearing and measuring start once CRT Bot has said the instruction (and again on "Try again").
  useEffect(() => {
    if (!props.ready) return;
    const sig = { cancelled: false };
    const go = async () => {
      setErr("");
      try {
        if (step.kind === "quiet" || step.kind === "talk") {
          setPhase("listen");
          const levels = await env.cap.measure(step.kind === "quiet" ? 5000 : 6000);
          if (sig.cancelled) return;
          const ok = step.kind === "quiet" ? median(levels) < 0.05 : p90(levels) > 0.02;
          setNote(step.kind === "quiet" ? (ok ? "The room is quiet enough." : "It's noisy here; a quieter spot helps.") : ok ? "I can hear you well." : "That was very quiet. Move closer or speak up.");
          props.onSample({ levels: thin(levels) }, ok);
          setPhase("done");
          if (ok) later(props.onNext);
          return;
        }
        if (step.kind === "micpick") {
          await env.cap.open();
          setMics((await listAudioDevices()).mics);
          return;
        }
        if (!HEAR.has(step.kind)) return;
        setPhase("listen");
        const h = await env.cap.hear(step.kind === "wake" ? "wake" : "command", 9000, sig);
        if (sig.cancelled) return;
        setHeard(h.text || "(nothing heard)");
        setPhase("done");
        judge(h.text, h.alt, h.ms);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
        setPhase("done");
      }
    };
    void go();
    return () => void (sig.cancelled = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.ready, tries]);

  const judge = (text: string, alt: string | null, ms: number) => {
    if (step.kind === "wake") {
      const phrase = String(d.phrase ?? "");
      const sens = env.sensitivity(props.profile);
      const woke = !!text && (strictWake(text, phrase, sens).matched || (!!alt && strictWake(alt, phrase, sens).matched));
      const ok = d.wanted ? woke : !woke;
      props.onSample({ text, alt, phrase, wanted: d.wanted !== false }, ok);
      if (ok) later(props.onNext);
    } else if (step.kind === "read") {
      const words = Array.isArray(d.words) ? d.words.map(String) : [];
      const miss = text ? nameMisses(String(d.text), text, words) : words.map((w) => ({ word: w, heardAs: "" }));
      setNote(miss.length ? `I'll learn: ${miss.map((m) => m.word).join(", ")}` : "");
      props.onSample({ text: String(d.text), words, heard: text, alt }, !!text && !miss.length);
      if (text && !miss.length) later(props.onNext);
    } else if (step.kind === "command") {
      const goal = String(d.goal);
      const target = targetOf(goal);
      if (!target.length) {
        setNote("This one needs the companion's commands: turn the companion on once, then try again.");
        props.onSample({ goal, heard: text, learn: false });
        return;
      }
      if (!text) return;
      const dec = liveDecide(text);
      const got = dec.kind === "run" ? dec.steps : null;
      if (sameSteps(got, target)) {
        props.onSample({ goal, heard: text, learn: false }, true);
        later(props.onNext);
      } else setAsk({ heard: text, got: got ? got.map(describeStep).join(", then ") : "nothing I know" });
    } else if (step.kind === "test") {
      const said = String(d.said);
      const item = scoreItem(said, text, liveDecide(text), ms);
      props.onSample({ said, heard: text, ms }, item.right);
      later(props.onNext, 700);
    }
  };

  const answer = (learn: boolean) => {
    if (!ask) return;
    props.onSample({ goal: String(d.goal), heard: ask.heard, learn }, false);
    setNote(learn ? `Fixed: next time “${ask.heard}” does this.` : "Okay, I won't learn that one.");
    setAsk(null);
    later(props.onNext, 1100);
  };
  const again = () => (setAsk(null), setNote(""), setHeard(""), setTries((t) => t + 1));
  const preview = async (key: string, value: string, line: string) => {
    await api.settingsSet(key, value).catch(() => {});
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
    window.setTimeout(() => void voiceController().speak(line), 300);
  };

  const listening = phase === "listen";
  return (
    <div className="cal-body">
      {(HEAR.has(step.kind) || step.kind === "quiet" || step.kind === "talk" || step.kind === "micpick") && <Meter cap={env.cap} />}
      {listening && <p className="small muted" role="status">{step.kind === "quiet" ? "Measuring the room…" : "Listening…"}</p>}
      {heard && <p className="cal-heard">I heard: “{heard}”</p>}
      {ask && (
        <div className="cal-ask">
          <p>I understood: {ask.got}. Did you mean “{step.title.replace(/, in your own words$/, "")}”?</p>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-sm btn-primary" onClick={() => answer(true)}>Yes, learn it</button>
            <button className="btn btn-sm" onClick={() => answer(false)}>No, skip it</button>
          </div>
        </div>
      )}
      {note && <p className="small">{note}</p>}
      {phase === "done" && !ask && HEAR.has(step.kind) && <button className="btn btn-sm" onClick={again}>Try again</button>}
      {step.kind === "micpick" && (
        <div className="cal-picks">
          {mics === null ? <span className="muted small">Finding microphones…</span> : mics.length <= 1 ? <span className="small">Only one microphone here, so that's the one.</span> : mics.map((m) => (
            <button key={m.id} className={`btn btn-sm ${audioSetup().micId === m.id ? "btn-primary" : ""}`} onClick={() => (props.onSample({ micId: m.id, label: m.label }, true), later(props.onNext, 300))}>{m.label || "Microphone"}</button>
          ))}
        </div>
      )}
      {step.kind === "speed" && (
        <div className="cal-picks">
          {[0.85, 1, 1.15, 1.3].map((v) => <button key={v} className="btn btn-sm" onClick={() => (props.onSample({ speed: v }, true), void preview("device.voice.naturalSpeed", String(v), "This is how fast I'll talk."))}>{v === 1 ? "Normal" : `${v}×`} ▶</button>)}
        </div>
      )}
      {step.kind === "talk-level" && (
        <div className="cal-picks">
          {TALK_STEPS.map((t, i) => <button key={t.label} className="btn btn-sm" title={t.hint} onClick={() => (props.onSample({ talk: i }, true), later(props.onNext, 400))}>{t.label}</button>)}
        </div>
      )}
      {step.kind === "voice" && (
        <div className="cal-picks">
          <button className="btn btn-sm" onClick={() => void voiceController().speak("Hi! This is my voice.")}>▶ Hear my voice</button>
          <button className="btn btn-sm" onClick={() => { sessionStorage.setItem(VOICE_LIBRARY_OPEN_KEY, "1"); window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "voicecontrol" })); window.setTimeout(() => window.dispatchEvent(new Event(VOICE_LIBRARY_OPEN)), 400); }}>Open the voice library</button>
          <button className="btn btn-sm btn-primary" onClick={() => (props.onSample({ ok: true }, true), later(props.onNext, 300))}>Keep this voice</button>
        </div>
      )}
      {err && <p className="small tone-warn">{err.includes("hearing") || err.includes("speech") ? err : `Couldn't hear: ${err}. Is fast hearing running (Voice → Health)?`}</p>}
    </div>
  );
}
