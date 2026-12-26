// Camera page, left column: the live preview (mirrored like a mirror), what the local models see (face boxes, hand
// points, the last gesture) while "Watch me" is on, and the webcam picker with size and frame rate.
import { useEffect, useRef, useState, type RefObject } from "react";
import { FPS_CHOICES, listCameras, pickCamera, RESOLUTIONS, sizeLine, type Cam } from "../../lib/camera/devices";
import { GESTURE_LABEL } from "../../lib/camera/gestures";
import type { Live } from "../../lib/camera/loop";
import { allowed, type CameraSettings } from "../../lib/camera/settings";
import { LiveTag, Panel, Row } from "./CamParts";

function drawLive(c: HTMLCanvasElement, v: HTMLVideoElement, l: Live) {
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
  if (l.hand) {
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
        if (over.current && v) drawLive(over.current, v, l);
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
    <Panel title="Live preview" right={size || "mirrored, like a mirror"}>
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
      </div>
      {watch && live && (
        <p className="cam-muted" role="status">
          {live.error ? live.error : `${live.present ? "You're there." : live.faces.length ? "I see a face…" : "No one in view."}${live.pose && live.pose !== "other" ? ` Hand: ${live.pose}.` : ""}${typeof live.smile === "number" ? ` Smile ${Math.round(live.smile * 100)}%.` : ""} Checking ${live.rate}× a second.`}
        </p>
      )}
      <Row label="Camera">
        <select className="cam-sel" value={pickCamera(cams, s.deviceId)} onChange={(e) => void pickDevice(e.target.value)} aria-label="Camera">
          {!cams.length && <option value="">No camera found yet</option>}
          {cams.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Size">
        <select className="cam-sel" value={`${s.width}x${s.height}`} onChange={(e) => void pickRes(e.target.value)} aria-label="Size">
          {RESOLUTIONS.map(([w, h]) => (
            <option key={w} value={`${w}x${h}`}>
              {w} × {h}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Frame rate">
        <select className="cam-sel" value={s.fps} onChange={(e) => void set("fps", Number(e.target.value)).then(() => import("../../lib/camera/stream").then((m) => m.reopen()))} aria-label="Frame rate">
          {FPS_CHOICES.map((f) => (
            <option key={f} value={f}>
              {f} fps
            </option>
          ))}
        </select>
      </Row>
    </Panel>
  );
}
