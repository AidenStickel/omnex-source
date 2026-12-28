// Gesture doctor, live: what the camera sees and why a gesture didn't fire. A small mirrored view of the hand's
// skeleton and its path over the last seconds, the best guesses now (the rules' progress toward each gesture and your
// model's confidence), the last try (fired, or the reason it didn't), and a Missed? button that saves the last
// seconds as an example of the gesture you meant ("that was a swipe left" by voice does the same).
import { useEffect, useRef, useState } from "react";
import { GESTURE_LABEL, GESTURES, type Gesture } from "../../../lib/camera/gestures";
import type { Live } from "../../../lib/camera/loop";

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

/** Draws the main hand, the fingertip trail and the palm's path (mirrored like the preview). */
function draw(c: HTMLCanvasElement, l: Live, path: { x: number; y: number }[]) {
  const ctx = c.getContext("2d");
  if (!ctx) return;
  const w = c.width;
  const h = c.height;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  if (path.length > 1) {
    ctx.strokeStyle = "rgba(255,165,60,0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    path.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
    ctx.stroke();
  }
  if (l.trail.length > 1) {
    ctx.strokeStyle = "#ffa53c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    l.trail.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
    ctx.stroke();
  }
  const hand = l.hand;
  if (hand) {
    ctx.strokeStyle = "#40c4ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(hand[a].x * w, hand[a].y * h);
      ctx.lineTo(hand[b].x * w, hand[b].y * h);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function DoctorLive(props: { on: boolean; onCameraOn: () => void; onMissed: (g: Gesture) => void; result: string }) {
  const [live, setLive] = useState<Live | null>(null);
  const [pick, setPick] = useState<Gesture>("swipeLeft");
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const path = useRef<{ x: number; y: number; t: number }[]>([]);
  useEffect(() => {
    if (!props.on) return;
    let alive = true;
    let un: (() => void) | null = null;
    void import("../../../lib/camera/loop").then((loop) => {
      if (!alive) return;
      void loop.want("doctor", true);
      const off = loop.onLive((l) => {
        const now = Date.now();
        if (l.hand) {
          const ids = [0, 5, 9, 13, 17];
          path.current.push({ x: ids.reduce((a, i) => a + l.hand![i].x, 0) / 5, y: ids.reduce((a, i) => a + l.hand![i].y, 0) / 5, t: now });
        }
        path.current = path.current.filter((p) => now - p.t < 2500);
        if (canvas.current) draw(canvas.current, l, path.current);
        setLive(l);
      });
      un = () => {
        off();
        void loop.want("doctor", false);
      };
    });
    return () => {
      alive = false;
      un?.();
    };
  }, [props.on]);
  if (!props.on)
    return (
      <div className="cam-row">
        <span className="cam-muted">The live view needs the camera.</span>
        <button className="btn" onClick={props.onCameraOn}>Turn camera on</button>
      </div>
    );
  const d = live?.doctor ?? null;
  return (
    <div className="doc-live">
      <canvas ref={canvas} className="doc-canvas" width={320} height={180} aria-label="What the camera sees" />
      <div className="doc-side">
        <b>Best guesses now</b>
        <ul className="doc-guesses" aria-label="Best guesses">
          {!live?.hand && <li className="cam-muted">No hand found: keep your hand in view.</li>}
          {live?.hand && !d?.guesses.length && <li className="cam-muted">Hand seen, no gesture yet.</li>}
          {d?.guesses.map((g) => (
            <li key={`${g.g}-${g.src}`}>
              <span>{GESTURE_LABEL[g.g]}</span>
              <span className="doc-bar" aria-hidden><i style={{ width: `${Math.round(g.p * 100)}%` }} /></span>
              <span className="k">{Math.round(g.p * 100)}% {g.src === "you" ? "your model" : "rules"}</span>
            </li>
          ))}
        </ul>
        <p className="doc-last" role="status">{d?.last ? `Last try: ${d.last}` : "Do a gesture: the last try and why it did or didn't fire show here."}</p>
        {d?.after && <p className="doc-last">{d.after}</p>}
        <span className="cam-muted">{live ? `${live.fps} checks a second${d?.model ? " · your model is voting" : ""}` : ""}</span>
      </div>
      <div className="cam-row doc-missed">
        <select className="cam-sel" value={pick} onChange={(e) => setPick(e.target.value as Gesture)} aria-label="The gesture you meant">
          {GESTURES.map((g) => (
            <option key={g} value={g}>{GESTURE_LABEL[g]}</option>
          ))}
        </select>
        <button className="btn" onClick={() => props.onMissed(pick)} title="Saves the last few seconds as an example of this gesture">Missed?</button>
        <span className="cam-muted grow">{props.result || "Or say “that was a swipe left”."}</span>
      </div>
    </div>
  );
}
