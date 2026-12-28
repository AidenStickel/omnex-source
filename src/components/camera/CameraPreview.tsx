// Camera page, left column: the live preview (mirrored like a mirror), what the local models see (face boxes, hand
// points, the last gesture) while "Watch me" is on, and the webcam picker with size and frame rate. Part 4: the live
// debug overlay (a setting): each hand's skeleton (dashed while it's filled in), the fingertip trail, and the sign
// with its score.
import { useEffect, useRef, useState, type RefObject } from "react";
import { FPS_CHOICES, listCameras, pickCamera, RESOLUTIONS, sizeLine, type Cam } from "../../lib/camera/devices";
import { GESTURE_LABEL } from "../../lib/camera/gestures";
import type { Live } from "../../lib/camera/loop";
import { allowed, type CameraSettings } from "../../lib/camera/settings";
import { LiveTag, Panel, Row } from "./CamParts";
import { PhoneSource } from "./PhoneSource";
import { useTrack } from "./useTrack";
import { SIGN_LABEL } from "../../lib/camera/signs";

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

/** The debug overlay: skeletons, the fingertip trail and the sign (text drawn unmirrored on the mirrored canvas). */
function drawDebug(ctx: CanvasRenderingContext2D, w: number, h: number, l: Live) {
  l.hands.forEach((hand, i) => {
    const pred = (hand as { predicted?: boolean }).predicted;
    ctx.setLineDash(pred ? [6, 6] : []);
    ctx.strokeStyle = i === 0 ? "#40c4ff" : "#b388ff";
    ctx.lineWidth = Math.max(2, w / 360);
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(hand[a].x * w, hand[a].y * h);
      ctx.lineTo(hand[b].x * w, hand[b].y * h);
    }
    ctx.stroke();
  });
  ctx.setLineDash([]);
  if (l.trail.length > 1) {
    ctx.strokeStyle = "#ffa53c";
    ctx.lineWidth = Math.max(3, w / 240);
    ctx.beginPath();
    l.trail.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
    ctx.stroke();
  }
  const main = l.hand;
  if (main) {
    const text = `${l.sign ? SIGN_LABEL[l.sign] : "…"} ${Math.round(l.signConf * 100)}% · ${l.count ?? "–"} fingers · ${l.fps}/s${l.handModel === "gestures" ? " · sign model" : ""}`;
    const x = Math.min(...main.map((p) => p.x)) * w;
    const y = Math.max(0, Math.min(...main.map((p) => p.y)) * h - 10);
    ctx.save();
    // The canvas is mirrored like the video; flip the text back so it reads.
    ctx.translate(x, y);
    ctx.scale(-1, 1);
    ctx.font = `${Math.max(14, w / 50)}px sans-serif`;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    const tw = ctx.measureText(text).width;
    ctx.fillRect(-tw - 8, -Math.max(14, w / 50) - 4, tw + 12, Math.max(14, w / 50) + 10);
    ctx.fillStyle = "#fff";
    ctx.fillText(text, -tw - 2, 0);
    ctx.restore();
  }
}

function drawLive(c: HTMLCanvasElement, v: HTMLVideoElement, l: Live, debug = false) {
  const w = v.videoWidth || 640;
  const h = v.videoHeight || 360;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = Math.max(2, w / 320);
  ctx.strokeStyle = l.present ? "#4caf50" : "#ffb300";
  for (const f of l.faces) ctx.strokeRect(f.x * w, f.y * h, f.w * w, f.h * h);
  if (debug) drawDebug(ctx, w, h, l);
  else if (l.hand) {
    ctx.fillStyle = "#40c4ff";
    for (const p of l.hand) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, Math.max(3, w / 220), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function CameraPreview(props: {
  videoRef: RefObject<HTMLVideoElement | null>;
  s: CameraSettings;
  set: (k: string, v: string | number | boolean) => Promise<void>;
  on: boolean;
  users: string[];
  error: string;
  onToggle: (on: boolean) => void;
  caption?: string;
}) {
  const { s, set } = props;
  const [cams, setCams] = useState<Cam[]>([]);
  const [size, setSize] = useState("");
  const [watch, setWatch] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const tr = useTrack();
  const debugRef = useRef(false);
  debugRef.current = tr.t.debug;

  useEffect(() => {
    void listCameras(navigator.mediaDevices, false).then(setCams).catch(() => {});
  }, [props.on]);
  useEffect(() => {
    const v = props.videoRef.current;
    const t = (v?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    setSize(sizeLine(t?.getSettings() ?? null));
  }, [props.on, props.users.length, props.videoRef]);
  const canWatch = allowed(s, "presence", false) || allowed(s, "gestures", false);
  useEffect(() => {
    if (!watch || !canWatch) return;
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/loop").then(async (m) => {
      if (!alive) return;
      un = m.onLive((l) => {
        setLive(l);
        const v = props.videoRef.current;
        if (over.current && v) drawLive(over.current, v, l, debugRef.current);
      });
      await m.want("page", true);
    });
    return () => {
      alive = false;
      un?.();
      setLive(null);
      void import("../../lib/camera/loop").then((m) => m.want("page", false));
      over.current?.getContext("2d")?.clearRect(0, 0, over.current.width, over.current.height);
    };
  }, [watch, canWatch, props.videoRef]);

  const pickDevice = async (id: string) => {
    await set("deviceId", id);
    void import("../../lib/camera/stream").then((m) => m.reopen());
  };
  const pickRes = async (v: string) => {
    const [w, h] = v.split("x").map(Number);
    await set("width", w);
    await set("height", h);
    void import("../../lib/camera/stream").then((m) => m.reopen());
  };
  const g = live?.gesture && Date.now() - live.gesture.at < 2500 ? GESTURE_LABEL[live.gesture.g] : "";
  return (
    <Panel title="Live preview" right={size || "mirrored, like a mirror"} className="cam-prev">
      <div className="cam-stage">
        <span className="cam-tag">
          <LiveTag on={props.on} users={props.users} />
        </span>
        {g && <span className="cam-gesture">{g}</span>}
        <video ref={props.videoRef} muted playsInline autoPlay hidden={!props.on} aria-label="Camera preview" />
        <canvas ref={over} className="cam-over" aria-hidden />
        {!props.on && <div className="cam-empty">{props.error || "The camera is off. Nothing is recorded or sent anywhere."}</div>}
        {props.caption && <span className="cam-caption">{props.caption}</span>}
      </div>
      <div className="cam-row">
        <button className={"btn" + (props.on ? "" : " btn-primary")} onClick={() => props.onToggle(!props.on)}>
          {props.on ? "Camera off" : "Turn camera on"}
        </button>
        <label className="cam-check" title={canWatch ? "Shows what the local models see" : "Turn on “Sees you” or “Gestures” in Settings first"}>
          <input type="checkbox" checked={watch && canWatch} disabled={!canWatch || !props.on} onChange={(e) => setWatch(e.target.checked)} /> Watch me (presence and gestures)
        </label>
        <label className="cam-check" title="Hand skeleton, fingertip trail, the sign and its score">
          <input type="checkbox" checked={tr.t.debug} onChange={(e) => tr.set("debug", e.target.checked)} /> Debug overlay
        </label>
      </div>
      {watch && live && (
        <p className="cam-muted" role="status">
          {live.error ? live.error : `${live.present ? "You're there." : live.faces.length ? "I see a face…" : "No one in view."}${live.pose && live.pose !== "other" ? ` Hand: ${live.pose}.` : ""}${typeof live.smile === "number" ? ` Smile ${Math.round(live.smile * 100)}%.` : ""} Checking ${live.rate}× a second.`}
        </p>
      )}
      {/* Pill Tabs: the source, camera, size and frame rate fold under one line (open it to change them). */}
      <details className="cam-src">
        <summary>
          <b>Camera source and size</b>
          <span className="cam-muted">{s.source === "phone" ? "Phone camera" : "This PC's camera"} · {s.width} × {s.height} · {s.fps} fps</span>
        </summary>
      <PhoneSource s={s} set={set} on={props.on} />
      {s.source !== "phone" && <Row label="Camera">
        <select className="cam-sel" value={pickCamera(cams, s.deviceId)} onChange={(e) => void pickDevice(e.target.value)} aria-label="Camera">
          {!cams.length && <option value="">No camera found yet</option>}
          {cams.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Row>}
      {s.source !== "phone" && <Row label="Size">
        <select className="cam-sel" value={`${s.width}x${s.height}`} onChange={(e) => void pickRes(e.target.value)} aria-label="Size">
          {RESOLUTIONS.map(([w, h]) => (
            <option key={w} value={`${w}x${h}`}>
              {w} × {h}
            </option>
          ))}
        </select>
      </Row>}
      <Row label="Frame rate">
        <select className="cam-sel" value={s.fps} onChange={(e) => void set("fps", Number(e.target.value)).then(() => import("../../lib/camera/stream").then((m) => m.reopen()))} aria-label="Frame rate">
          {FPS_CHOICES.map((f) => (
            <option key={f} value={f}>
              {f} fps
            </option>
          ))}
        </select>
      </Row>
      </details>
    </Panel>
  );
}
