// Argus, the hologram, animated on the Companion page and in its chat (the same model and drawing as the
// desktop companion, lib/companion/holo). With no voice here, listening and speaking use made-up levels.
// HoloPreview is the Live Stage when Argus is the character: state buttons, its size, readable on any wallpaper.
import { useEffect, useRef, useState } from "react";
import { paintHolo } from "../../lib/companion/holo/draw";
import { clampHoloSize, holoCanvasPx, HOLO_NAME, HOLO_SIZE } from "../../lib/companion/holo/id";
import { HoloModel, type HoloMood, type HoloState } from "../../lib/companion/holo/model";

export type HoloShow = HoloState | "sleep";

/** A made-up voice: syllables about 4 a second, louder now and then. */
const fakeVoice = (t: number) => Math.max(0, 0.2 + 0.5 * Math.abs(Math.sin(t * Math.PI * 4.1)) * (0.6 + 0.4 * Math.sin(t * 1.3)) - (Math.sin(t * 0.9) > 0.92 ? 0.6 : 0));

/** `cssPx`: shown smaller than its real size (a tile, the chat column, a stage that is too short). */
export function HoloCanvas(props: { size: number; show: HoloShow; mood?: HoloMood; label?: string; className?: string; cssPx?: number }) {
  const c = useRef<HTMLCanvasElement>(null);
  const want = useRef(props);
  want.current = props;
  useEffect(() => {
    const m = new HoloModel();
    let raf = 0;
    let last = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const p = want.current;
      const show = p.show;
      const t = m.t;
      m.step(dt, now, {
        state: show === "sleep" ? "idle" : show,
        awake: show !== "sleep",
        mic: show === "listen" ? 0.15 + 0.35 * Math.abs(Math.sin(t * 5.3)) * Math.abs(Math.sin(t * 1.7)) : 0,
        voice: show === "speak" ? fakeVoice(t) : 0,
        bands: null,
        mood: p.mood ?? "neutral",
        dragging: false,
      });
      const el = c.current;
      const ctx = el?.getContext("2d");
      if (!el || !ctx) return;
      const side = holoCanvasPx(p.size);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.round(side * dpr);
      if (el.width !== px) (el.width = px), (el.height = px);
      paintHolo(ctx, m, { w: side, h: side, size: clampHoloSize(p.size), dpr });
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);
  const side = props.cssPx ?? holoCanvasPx(props.size);
  return <canvas ref={c} className={props.className} style={{ width: side, height: side }} aria-label={props.label ?? HOLO_NAME} />;
}

/** The character picker's tile for Argus. */
export function HoloTile(props: { on: boolean; onPick: () => void }) {
  return (
    <button className={"cp-pick" + (props.on ? " on" : "")} onClick={props.onPick} aria-pressed={props.on}>
      <HoloCanvas size={HOLO_SIZE.min} show="idle" cssPx={72} />
      <span>{HOLO_NAME}</span>
    </button>
  );
}

const SHOWS: [HoloShow, string][] = [["idle", "Idle"], ["listen", "Listening"], ["think", "Thinking"], ["speak", "Speaking"], ["error", "Error"], ["sleep", "Sleep"]];
const MOODS: [HoloMood, string][] = [["calm", "Calm"], ["neutral", "Neutral"], ["excited", "Excited"], ["sorry", "Apologetic"]];

/** The Live Stage for Argus: try each state and tone, set its size. */
export function HoloPreview(props: { size: number; onSize: (n: number) => void }) {
  const [show, setShow] = useState<HoloShow>("idle");
  const [mood, setMood] = useState<HoloMood>("neutral");
  const [light, setLight] = useState(false);
  const [stageH, setStageH] = useState(260);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageH(el.clientHeight || 260));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // It fits the stage: a 400 px ring is shown smaller here (the desktop one is the real size).
  const fit = Math.min(holoCanvasPx(props.size), stageH * 0.95);
  return (
    <>
      <div className="cp-stage" ref={stage} style={{ display: "grid", placeItems: "center", background: light ? "#e9edf1" : "#000" }}>
        <span className="lbl">{`${HOLO_NAME} · ${SHOWS.find((s) => s[0] === show)?.[1].toLowerCase()}`}</span>
        <HoloCanvas size={props.size} show={show} mood={mood} label={`${HOLO_NAME} preview`} cssPx={fit} />
      </div>
      <div className="cp-row">
        <div className="cp-chips" role="group" aria-label="Preview a state">
          {SHOWS.map(([id, label]) => (
            <button key={id} className={"cp-chip" + (show === id ? " on" : "")} onClick={() => setShow(id)}>
              {label}
            </button>
          ))}
          <select className="cp-chip" value={mood} onChange={(e) => setMood(e.target.value as HoloMood)} aria-label="Voice tone">
            {MOODS.map(([id, label]) => (
              <option key={id} value={id}>{`Tone: ${label}`}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="cp-row">
        <label className="cp-slider">
          Size <input type="range" min={HOLO_SIZE.min} max={HOLO_SIZE.max} step={10} value={props.size} onChange={(e) => props.onSize(Number(e.target.value))} aria-label="Argus size" /> <span>{props.size} px</span>
        </label>
        <label className="cp-check sm">
          <input type="checkbox" checked={light} onChange={(e) => setLight(e.target.checked)} /> Light wallpaper
        </label>
      </div>
    </>
  );
}
