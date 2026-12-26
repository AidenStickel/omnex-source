// Live Stage: the real sprite engine on a mini desktop. State chips preview each animation; "Auto" lets the
// behaviour brain pick (with "Show why"). Also the small animated character tiles of the picker.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Brain } from "../../lib/companion/brain";
import { character } from "../../lib/companion/characters";
import { CompanionEngine } from "../../lib/companion/engine";
import { draw } from "../../lib/companion/render";
import { ALL_STATES, ANIM_STATES, REACTIONS } from "../../lib/companion/state";
import { scaleFor, type CompanionSettings } from "../../lib/companion/settings";
import type { CharacterId, StateId } from "../../lib/companion/types";
import { playOr } from "../../lib/companion/playOr";
import { onReact } from "../../lib/camera/camEvents";
import { EMOTIONS, emoLabel, isEmotion } from "../../lib/companion/emotions";
import { moodNow, onMood } from "../../lib/companion/moodLive";

/** "mood:<emotion>:<idle|walk|talk>": a mood's look in the "Every animation" list. */
const MOOD_KINDS = [["idle", "idle"], ["walk", "moving"], ["talk", "talking"]] as const;

export const CHIPS: { id: string; label: string; state: StateId | null }[] = [
  { id: "auto", label: "Auto", state: null },
  { id: "idle", label: "Idle", state: "idle" },
  { id: "listening", label: "Listening", state: "listening" },
  { id: "thinking", label: "Thinking", state: "thinking" },
  { id: "talking", label: "Talking", state: "talking" },
  { id: "waving", label: "Waving", state: "waving" },
  { id: "pointing", label: "Pointing", state: "pointing" },
  { id: "sleeping", label: "Sleeping", state: "sleeping" },
  { id: "reactions", label: "Reactions", state: "happy" },
];

/** Keeps one state looping on an engine (one-shots restart; "reactions" walks through all six). */
function holdState(e: CompanionEngine, chip: string, now: number) {
  // "mood:<emotion>:<kind>": the mood's idle, walk or talk look at full strength.
  const [tag, emo, kind] = chip.split(":");
  const moodPick = tag === "mood" && isEmotion(emo) ? emo : null;
  e.inputs.emo = moodPick;
  e.inputs.emoK = moodPick ? 1 : 0;
  if (moodPick) {
    const st = MOOD_KINDS.find((k) => k[0] === kind)?.[1] ?? "idle";
    if (e.sm.cur !== st) {
      e.sm.base = st;
      e.sm.cur = st;
      e.sm.since = now;
    }
    return;
  }
  // "anim:<id>": any single animation picked in the "Every animation" list (to test them one by one).
  const one = chip.startsWith("anim:") ? (chip.slice(5) as StateId) : null;
  const c = CHIPS.find((x) => x.id === chip);
  if (!one && !c?.state) return;
  let want = one ?? (c?.state as StateId);
  if (chip === "reactions") want = REACTIONS[Math.floor(now / 2400) % REACTIONS.length];
  const len = e.sm.dur(want) || 3000;
  if (e.sm.cur !== want || (len && now - e.sm.since > len + 400)) {
    e.sm.base = want === "sleeping" ? "sleeping" : "idle";
    e.sm.cur = want;
    e.sm.since = now;
  }
}

export function StagePreview(props: { s: CompanionSettings; chip: string; onChip: (c: string) => void; onSize: (n: number) => void; onWhy: (on: boolean) => void }) {
  const { s } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [why, setWhy] = useState("");
  const [pos, setPos] = useState({ x: 0.3, y: 0.78 });
  const [stageH, setStageH] = useState(260);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageH(el.clientHeight || 260));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const chipRef = useRef(props.chip);
  chipRef.current = props.chip;
  const engine = useRef<CompanionEngine | null>(null);
  const brain = useRef(new Brain({ liveliness: s.liveliness, reactions: true, groups: { events: true, context: true, time: true, play: true } }));

  useEffect(() => {
    const e = new CompanionEngine(s.character, s.fps);
    engine.current = e;
    let raf = 0;
    let lastThink = 0;
    let lastChip = "";
    const t0 = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const chip = chipRef.current;
      const wasChip = lastChip;
      lastChip = chip;
      e.inputs.level = 0.3 + 0.5 * Math.abs(Math.sin((now - t0) / 150));
      e.inputs.aim = { x: 0.8, y: -0.5 };
      if (chip === "auto") {
        if (wasChip !== "auto") {
          const m = moodNow();
          e.inputs.emo = m.emo && isEmotion(m.emo) ? m.emo : null;
          e.inputs.emoK = m.k;
        }
        if (now - lastThink > 300) {
          const d = brain.current.tick({ now: Date.now(), hour: new Date().getHours(), voice: "idle", idleSecs: 0, typing: false, fullscreen: false, media: "none", app: "omnex", quietHours: false, roam: "stay", sleepAfter: 0 }, (now - (lastThink || now)) / 1000);
          lastThink = now;
          e.sm.setBase(d.base, now);
          if (d.play) e.play(d.play, now);
          brain.current.noteShown(e.sm.cur, Date.now());
          setWhy(brain.current.line());
        }
      } else holdState(e, chip, now);
      if (e.frame(now) && canvas.current) draw(canvas.current, e.buf, scaleFor(s.size));
    };
    loop();
    // Camera Part 2: the stage shows the same expression reactions as the desktop companion (in Auto).
    const unReact = onReact((r) => chipRef.current === "auto" && playOr(e, r.anim, r.fallback));
    // Emotions: in Auto the stage wears the desktop companion's mood.
    const unMood = onMood((m) => {
      if (chipRef.current !== "auto") return;
      e.inputs.emo = m.emo && isEmotion(m.emo) ? m.emo : null;
      e.inputs.emoK = m.k;
    });
    return () => (cancelAnimationFrame(raf), unReact(), unMood());
  }, [s.character, s.fps, s.size]);

  useEffect(() => {
    brain.current.opts = { ...brain.current.opts, liveliness: s.liveliness };
  }, [s.liveliness]);

  // Drag it anywhere on the stage.
  const drag = (ev: ReactPointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    (ev.target as Element).setPointerCapture(ev.pointerId);
    const move = (m: PointerEvent) => setPos({ x: Math.min(0.9, Math.max(0.1, (m.clientX - box.left) / box.width)), y: Math.min(0.95, Math.max(0.3, (m.clientY - box.top) / box.height)) });
    const up = () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // The preview fits the stage: at big sizes (up to 256 px) it scales down so its head is never cut off.
  const px = Math.min(48 * scaleFor(s.size), Math.max(96, stageH * 0.78));
  const topPx = Math.max(4, Math.min(stageH - px * 0.92, pos.y * stageH - (px * 43) / 48));
  const label = `${character(s.character).name} · ${props.chip.startsWith("anim:") ? props.chip.slice(5) : props.chip.startsWith("mood:") ? props.chip.slice(5).replace(":", " ") : (CHIPS.find((c) => c.id === props.chip)?.label.toLowerCase() ?? "")}`;
  return (
    <>
      <div className="cp-stage" ref={stage}>
        <span className="w" style={{ left: "6%", top: "10%", width: "40%", height: "36%" }} />
        <span className="w" style={{ left: "54%", top: "18%", width: "40%", height: "44%" }} />
        <span className="tb" />
        <span className="lbl">{label}</span>
        <canvas ref={canvas} className="cp-char" style={{ width: px, height: px, left: `calc(${pos.x * 100}% - ${px / 2}px)`, top: topPx }} onPointerDown={drag} aria-label="Companion preview" />
        {s.showWhy && props.chip === "auto" && <span className="cp-why">{why}</span>}
      </div>
      <div className="cp-row">
        <div className="cp-chips" role="group" aria-label="Preview an animation">
          {CHIPS.map((c) => (
            <button key={c.id} className={"cp-chip" + (props.chip === c.id ? " on" : "")} onClick={() => props.onChip(c.id)}>
              {c.label}
            </button>
          ))}
          <select className="cp-chip" value={props.chip.startsWith("anim:") || props.chip.startsWith("mood:") ? props.chip : ""} onChange={(e) => e.target.value && props.onChip(e.target.value)} aria-label="Every animation">
            <option value="">Every animation…</option>
            <optgroup label="Main">
              {ALL_STATES.map((id) => (
                <option key={id} value={`anim:${id}`}>{id}</option>
              ))}
            </optgroup>
            <optgroup label={`Extra (${character(s.character).name === "CRT Bot" ? "CRT Bot's own" : "shown as the closest move"})`}>
              {ANIM_STATES.map((id) => (
                <option key={id} value={`anim:${id}`}>{id}</option>
              ))}
            </optgroup>
            <optgroup label="Moods (idle, walk, talk)">
              {EMOTIONS.flatMap((m) => MOOD_KINDS.map(([k]) => (
                <option key={`${m}:${k}`} value={`mood:${m}:${k}`}>{`${emoLabel(m)} ${k}`}</option>
              )))}
            </optgroup>
          </select>
        </div>
      </div>
      <div className="cp-row">
        <label className="cp-slider">
          Size <input type="range" min={48} max={256} step={8} value={s.size} onChange={(e) => props.onSize(Number(e.target.value))} aria-label="Size" /> <span>{s.size} px</span>
        </label>
        <label className="cp-check sm">
          <input type="checkbox" checked={s.showWhy} onChange={(e) => props.onWhy(e.target.checked)} /> Show why
        </label>
      </div>
    </>
  );
}

/** A small animated idle tile for the character picker. */
export function CharTile(props: { id: CharacterId; on: boolean; onPick: () => void; name: string }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const e = new CompanionEngine(props.id, 12);
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (e.frame(performance.now()) && c.current) draw(c.current, e.buf, 2);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [props.id]);
  return (
    <button className={"cp-pick" + (props.on ? " on" : "")} onClick={props.onPick} aria-pressed={props.on}>
      <canvas ref={c} style={{ width: 72, height: 72 }} />
      <span>{props.name}</span>
    </button>
  );
}
