// Smart gloves: names shared by the runtime, the Settings card and the tests: events, settings keys, the shape of
// a frame from Rust (src-tauri/src/gloves, which already checked the packet) and the buzz for each haptic event.
// Pure. Wire format: docs/gloves/PROTOCOL.md. Tests: tests/ui/gloves.test.mjs.
import type { BuzzKind } from "./hook.ts";

export const FRAME_EVENT = "omnex://glove";
export const LIST_EVENT = "omnex://glove-list";
/** The voice command and the Settings card's Calibrate button meet here. */
export const CALIBRATE_EVENT = "omnex:gloves-calibrate";
export const CALIBRATE_KEY = "omnex.gloves.calibrateNow";
export const PORT = 9876;

/** device.* settings: this PC only, never synced. on / wifi / sim / paired belong to Rust (gloves_set, gloves_pair). */
export const KEYS = {
  on: "device.gloves.on",
  wifi: "device.gloves.wifi",
  sim: "device.gloves.sim",
  /** Use glove fingers for gestures, the finger mouse and hands on screen ("1" default). */
  use: "device.gloves.use",
  /** Buzz on grab, click and drop ("1" default). */
  haptics: "device.gloves.haptics",
  /** The camera's left / right labels are swapped ("0" default). */
  swap: "device.gloves.swap",
  /** One glove's calibration: device.gloves.calib.<id>. */
  calib: (id: string) => `device.gloves.calib.${id}`,
} as const;

export type Side = "L" | "R";

export interface GloveFrame {
  id: string;
  hand: Side;
  seq: number;
  fingers: number[];
  splay?: number[];
  quat?: number[];
  accel?: number[];
  battery?: number;
  buttons: number;
  touch: number;
  rssi?: number;
  rate: number;
}

export interface GloveInfo {
  id: string;
  hand: Side;
  name: string;
  fw: string;
  paired: boolean;
  sim: boolean;
  battery?: number | null;
  rate: number;
  ageMs?: number | null;
  addr: string;
  rssi?: number | null;
}

export interface GloveStatus {
  on: boolean;
  wifi: boolean;
  sim: boolean;
  listening: boolean;
  bind: string;
  port: number;
  error?: string | null;
  rejected: number;
  gloves: GloveInfo[];
  simBuzz?: string | null;
}

const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every(fin);

/** One frame from the event, checked again (a bad one is dropped, never half-used). */
export function checkFrame(x: unknown): GloveFrame | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== "string" || !/^[A-Za-z0-9_.:-]{1,32}$/.test(o.id)) return null;
  if (o.hand !== "L" && o.hand !== "R") return null;
  if (!nums(o.fingers, 5)) return null;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return {
    id: o.id,
    hand: o.hand,
    seq: fin(o.seq) ? o.seq : 0,
    fingers: (o.fingers as number[]).map(clamp),
    splay: nums(o.splay, 4) ? (o.splay as number[]).map(clamp) : undefined,
    quat: nums(o.quat, 4) ? (o.quat as number[]) : undefined,
    accel: nums(o.accel, 3) ? (o.accel as number[]) : undefined,
    battery: fin(o.battery) ? o.battery : undefined,
    buttons: fin(o.buttons) ? o.buttons & 255 : 0,
    touch: fin(o.touch) ? o.touch & 15 : 0,
    rssi: fin(o.rssi) ? o.rssi : undefined,
    rate: fin(o.rate) ? o.rate : 0,
  };
}

/** Every good frame in an `omnex://glove` payload. */
export function framesOf(payload: unknown): GloveFrame[] {
  const list = payload && typeof payload === "object" ? (payload as { frames?: unknown }).frames : null;
  return Array.isArray(list) ? list.slice(0, 16).map(checkFrame).filter((f): f is GloveFrame => !!f) : [];
}

/** What each haptic event sends (gloves_buzz): a named pattern the firmware plays. */
export const BUZZ: Record<BuzzKind, { pattern: string }> = {
  click: { pattern: "click" },
  grab: { pattern: "grab" },
  drop: { pattern: "drop" },
  ok: { pattern: "ok" },
  error: { pattern: "error" },
};

/** A camera hand's MediaPipe label as the glove side. The webcam picture isn't flipped, and MediaPipe labels as if
 *  it were, so its "Left" is your right hand; `swap` flips that for cameras that do flip. */
export function sideOfCamera(label: string | undefined, swap = false): Side | null {
  if (label !== "Left" && label !== "Right") return null;
  const mine: Side = label === "Left" ? "R" : "L";
  return swap ? (mine === "L" ? "R" : "L") : mine;
}

/** Signal in words for the Settings card. */
export function signalText(g: Pick<GloveInfo, "rate" | "ageMs" | "rssi">): string {
  if (g.ageMs == null) return "Not seen yet";
  if (g.ageMs > 2000) return `Last seen ${Math.round(g.ageMs / 1000)} s ago`;
  const rssi = g.rssi == null ? "" : g.rssi >= -60 ? " · strong Wi-Fi" : g.rssi >= -72 ? " · good Wi-Fi" : " · weak Wi-Fi";
  return `${Math.round(g.rate)} packets/s${rssi}`;
}
