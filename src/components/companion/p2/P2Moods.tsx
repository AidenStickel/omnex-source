// Companion page P2: the Moods card (spec "Emotions and more animations": the mood system is a setting, moods build
// and fade by default or reactions only) and the mood line of the "Right now" card. The values are Tune
// everything's Moods group (tune/moods.ts); every knob is there too. The live mood comes from the companion window
// (moodLive.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import { EMO_GROUPS, emoLabel, type EmotionId } from "../../../lib/companion/emotions";
import { onMood } from "../../../lib/companion/moodLive";
import type { MoodPayload } from "../../../lib/companion/events";
import { cleanValue, onTune, tune, tuneDef, tuneValues, type TuneKey, type TuneValues } from "../../../lib/companion/tune";
import { previewTune, saveTune, startTuneLive } from "../../../lib/companion/tuneLive";
import { Check, Row } from "../HomeParts";

/** One tunable read and written from the page (shown at once, saved a moment later). */
function useTuneKey<T>(key: TuneKey): [T, (v: T) => void] {
  const [, bump] = useState(0);
  const timer = useRef(0);
  useEffect(() => {
    startTuneLive();
    const un = onTune(() => bump((n) => n + 1));
    return () => (un(), window.clearTimeout(timer.current));
  }, []);
  const set = useCallback((v: T) => {
    const next = { ...tuneValues() } as Record<string, unknown>;
    const d = tuneDef(key);
    const c = d ? cleanValue(d, v) : undefined;
    if (c === undefined) delete next[key];
    else next[key] = c;
    previewTune(next as TuneValues);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveTune(next as TuneValues), 300);
  }, [key]);
  return [tune(key) as unknown as T, set];
}

function Mode() {
  const [mode, setMode] = useTuneKey<string>("mood.mode");
  return (
    <Row label="Moods">
      <select className="input p2-sel" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Mood system">
        <option value="fade">Build and fade</option>
        <option value="react">Reactions only</option>
      </select>
    </Row>
  );
}

function Slider(props: { k: TuneKey; label: string; fmt: (v: number) => string }) {
  const [v, set] = useTuneKey<number>(props.k);
  const d = tuneDef(props.k);
  if (!d || d.type !== "slider") return null;
  return (
    <Row label={props.label} sub={props.fmt(v)}>
      <input type="range" className="p2-range" min={d.min} max={d.max} step={d.step} value={v} onChange={(e) => set(Number(e.target.value))} aria-label={props.label} />
    </Row>
  );
}

const secs = (v: number) => (v >= 120 ? `${Math.round(v / 60)} min` : `${v} s`);

/** The card face: the setting, how strong, how long. */
export function MoodsShort(props: { onTune: () => void }) {
  return (
    <>
      <Mode />
      <Slider k="mood.strength" label="Strength" fmt={(v) => `${v.toFixed(2)}×`} />
      <Slider k="mood.fadeSecs" label="Fades in" fmt={(v) => `about ${secs(v)}`} />
      <Row label="29 moods" sub="Every knob"><button className="btn btn-sm" onClick={props.onTune}>Tune moods</button></Row>
    </>
  );
}

function EmoCheck(props: { e: EmotionId }) {
  const [on, set] = useTuneKey<boolean>(`mood.on.${props.e}` as TuneKey);
  return <Check on={on} label={emoLabel(props.e)} onChange={set} />;
}

/** "All settings": the setting, strength and timing, and each emotion on or off. */
export function MoodsFull() {
  return (
    <>
      <Mode />
      <Slider k="mood.strength" label="Strength" fmt={(v) => `${v.toFixed(2)}×`} />
      <Slider k="mood.fadeSecs" label="Fades in" fmt={(v) => `about ${secs(v)}`} />
      <Slider k="mood.cmdSecs" label="Asked-for mood lasts" fmt={secs} />
      <Slider k="mood.reactOdds" label="Reaction on a new mood" fmt={(v) => `${Math.round(v * 100)}%`} />
      {(Object.keys(EMO_GROUPS) as (keyof typeof EMO_GROUPS)[]).map((g) => (
        <div key={g}>
          <h4>{g[0].toUpperCase() + g.slice(1)}</h4>
          {EMO_GROUPS[g].map((e) => <EmoCheck key={e} e={e} />)}
        </div>
      ))}
      <p className="muted small">Say “be sad”, “act angry” or “show me bored” to try one; “snap out of it” ends it. Weights for every trigger are in Tune everything, Moods.</p>
    </>
  );
}

/** His mood now, for the "Right now" card. */
export function useMoodNow(): MoodPayload | null {
  const [m, setM] = useState<MoodPayload | null>(null);
  useEffect(() => onMood(setM), []);
  return m;
}

/** "Mood · sad" with how strong and why. */
export function moodRow(m: MoodPayload | null): [string, string, string] {
  if (!m || !m.emo) return ["mut", m?.mode === "react" ? "Moods: reactions only" : "No mood right now", "calm"];
  const k = m.k >= 0.7 ? "strong" : m.k >= 0.45 ? "medium" : "mild";
  return [m.k >= 0.45 ? "acc" : "ok", `Mood · ${emoLabel(m.emo as EmotionId)}`, m.why ? `${k} · ${m.why}` : k];
}
