// Voice extras in the voice panel (loaded when the panel opens, never at start-up): the live view (mic level,
// the ladder step that answered and how sure it was), Repeat last command, Teach this, Mute replies for 1 hour,
// warnings when a service is down, and "You could also say …" tips.
import { useEffect, useMemo, useState } from "react";
import { ACTIONS } from "../../lib/voice/commands";
import { understand } from "../../lib/voice/smart";
import type { VoiceUi } from "../../lib/voice/controller";
import { lastTurn } from "../../lib/voice/v3/turnLog";
import { muteFor, mutedUntil, unmute } from "../../lib/voice/v3/quiet";
import { markTip, tipFor, type Shown, type Wording } from "../../lib/voice/v3/tips";
import { SOURCE_LABEL, sourceOf } from "../../lib/voice/v3/analytics";
import { HEALTH_CHANGED, lastHealth, warnings as healthWarnings } from "../../lib/voice/v3/health";
import { MIC_IN_USE_EVENT, micInUse } from "../../lib/voice/v3/mic";
import { micNote } from "../../lib/voice/v3/micPick";
import "./panelExtras.css";

export interface PanelCtl {
  handleTyped: (text: string) => Promise<void>;
  fixRun: (id: number, shouldBe: string) => void;
}

const TIPS_KEY = "omnex.voice.tips";
let known: Wording[] | null = null;
/** Every built-in example with the steps it runs (worked out once). */
function knownWordings(macros: VoiceUi["macros"]): Wording[] {
  known ??= ACTIONS.flatMap((a) => a.examples).map((phrase) => ({ phrase, steps: understand(phrase, {}, [], 0).steps })).filter((w) => w.steps.length);
  return [...known, ...macros.map((m) => ({ phrase: m.phrase, steps: understand(m.phrase, {}, macros, 0).steps }))];
}
const readShown = (): Shown => {
  try {
    return JSON.parse(localStorage.getItem(TIPS_KEY) || "{}") as Shown;
  } catch {
    return {};
  }
};

export default function PanelExtras(props: { ctl: PanelCtl; ui: VoiceUi; warnings?: string[] }) {
  const { ui, ctl } = props;
  const turn = lastTurn();
  const [teach, setTeach] = useState<string | null>(null);
  const [muted, setMuted] = useState(mutedUntil() > Date.now());
  const [tip, setTip] = useState<string | null>(null);
  const [warn, setWarn] = useState<string[]>(() => healthWarnings(lastHealth()));
  useEffect(() => {
    const re = () => setWarn(healthWarnings(lastHealth()));
    window.addEventListener(HEALTH_CHANGED, re);
    return () => window.removeEventListener(HEALTH_CHANGED, re);
  }, []);
  // Which microphone voice control hears through (owner, 2026-12-28: muting the Yeti didn't mute Omnex, because
  // it listened through the webcam's mic).
  const [mic, setMic] = useState(() => micNote(micInUse()));
  useEffect(() => {
    const re = () => setMic(micNote(micInUse()));
    window.addEventListener(MIC_IN_USE_EVENT, re);
    return () => window.removeEventListener(MIC_IN_USE_EVENT, re);
  }, []);
  const listening = ui.micOn && (ui.phase === "command" || ui.phase === "working");
  const mine = turn && turn.heard === ui.heard ? turn : null;

  // A tip after a command that ran (at most once per command per day).
  useEffect(() => {
    if (!mine?.ok) return setTip(null);
    const t = tipFor(mine.heard, mine.steps, knownWordings(ui.macros), readShown());
    setTip(t);
    if (t) localStorage.setItem(TIPS_KEY, JSON.stringify(markTip(readShown(), mine.steps)));
  }, [mine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = useMemo(() => (mine ? SOURCE_LABEL[sourceOf(mine.via)] : ""), [mine]);
  const send = () => {
    const text = (teach ?? "").trim();
    if (text && turn) ctl.fixRun(turn.id, text);
    setTeach(null);
  };

  return (
    <>
      {(listening || mine) && (
        <div className="vx-live small muted" aria-label="Live view">
          {listening && <span className="vx-meter" title="Microphone level" aria-label={`Microphone level ${Math.round(ui.level * 100)}%`}><span style={{ width: `${Math.round(ui.level * 100)}%` }} /></span>}
          {mine && <span>Answered by: <b>{step}</b></span>}
          {mine && <span>Sure: {mine.sure === null ? "–" : `${mine.sure}%`}</span>}
        </div>
      )}
      {[...(props.warnings ?? []), ...warn].map((w) => <p key={w} className="small vx-warn">{w}</p>)}
      {mic && ui.micOn && <p className={`small ${mic.warn ? "vx-warn" : "muted"}`} aria-label="Microphone in use">🎙 {mic.text}</p>}
      {tip && <p className="small muted">{tip}</p>}
      {teach !== null ? (
        <form className="vx-teach" onSubmit={(e) => (e.preventDefault(), send())}>
          <input className="input grow" autoFocus value={teach} onChange={(e) => setTeach(e.target.value)} placeholder={`What should “${turn?.heard ?? ""}” have done?`} aria-label="What the last command should have done" />
          <button className="btn btn-sm" type="submit" disabled={!teach.trim()}>Teach</button>
        </form>
      ) : (
        <div className="vx-btns">
          <button className="btn btn-sm" disabled={!turn} onClick={() => turn && void ctl.handleTyped(turn.heard)} title={turn ? `Say “${turn.heard}” again` : "No command yet"}>↻ Repeat last</button>
          <button className="btn btn-sm" disabled={!turn} onClick={() => setTeach("")}>Teach this</button>
          {muted ? (
            <button className="btn btn-sm" onClick={() => (unmute(), setMuted(false))}>🔈 Unmute replies</button>
          ) : (
            <button className="btn btn-sm" onClick={() => (muteFor(3_600_000), setMuted(true))} title="No spoken replies for 1 hour (text only)">🔇 Mute replies 1 h</button>
          )}
        </div>
      )}
    </>
  );
}
