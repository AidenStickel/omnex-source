// Camera settings (spec docs/superpowers/specs/2026-12-26-camera.md): raw `camera.*` keys in Omnex's settings
// store, like the companion's, so the start-up Settings type doesn't grow. Every "a setting" answer from the
// owner is here with its default. Pure (no DOM, no Tauri): tests/ui/camera.test.mjs.

/** When the camera may be on for a feature. "use" = only while I use it (a button, the Camera page, a voice
 *  command). "always" = whenever Omnex runs (minimized to the tray is fine; closed = camera off). */
export type When = "off" | "use" | "always";
/** Where a feature's pictures are processed. Local is the default (the all-local goal). */
export type Where = "local" | "ask" | "cloud";
export type Feature = "presence" | "gestures" | "expressions" | "showAsk" | "scan" | "record" | "calls" | "games";
export const FEATURES: Feature[] = ["presence", "gestures", "expressions", "showAsk", "scan", "record", "calls", "games"];
/** The original six features plus Part 2's expressions: each has a local / cloud choice that really works (gap 1).
 *  Camera games always run on this PC. */
export const WHERE_FEATURES: Feature[] = ["presence", "gestures", "expressions", "showAsk", "scan", "record", "calls"];
/** Which "camera may be on" choices each feature offers. Gap 4: "Whenever Omnex runs" also for Show & ask (noticing a
 *  held-up object) and Expressions; Scan, Record, Calls and Games stay Off / While I use it. */
export const WHEN_CHOICES: Record<Feature, When[]> = {
  presence: ["off", "use", "always"],
  gestures: ["off", "use", "always"],
  expressions: ["off", "use", "always"],
  showAsk: ["off", "use", "always"],
  scan: ["off", "use"],
  record: ["off", "use"],
  calls: ["off", "use"],
  games: ["off", "use"],
};
export type Detail = "short" | "full";
export type GpuFirst = "voice" | "camera";
export type Captions = "srt" | "burn" | "off";

/** Where the pictures come from: this PC's webcam, or the phone's camera over the private live link. */
export type CameraSource = "pc" | "phone";

export interface CameraSettings {
  /** This PC's webcam (default) or the phone as a wireless second camera (src/lib/camera/phoneCam.ts). */
  source: CameraSource;
  /** The picked webcam ("" = the first one). */
  deviceId: string;
  width: number;
  height: number;
  fps: number;
  when: Record<Feature, When>;
  where: Record<Feature, Where>;
  /** Greet when I sit down (presence: arrive only). */
  greet: boolean;
  /** Playful mirroring: waves back, tilts its screen when I tilt my head, smiles back (with expressions). */
  mirror: boolean;
  /** Notice me holding something up and offer to look at it. */
  noticeHeld: boolean;
  /** Show-and-ask answers: short + "Want details?" (default) or the full explanation. */
  detail: Detail;
  /** Gesture sensitivity 0..1. Low = few false triggers (clear, briefly held gestures). */
  sensitivity: number;
  /** When the graphics card is busy: voice first and the camera adapts (default), or camera first. */
  gpu: GpuFirst;
  /** Recordings and snapshots folder ("" = Videos/Omnex). */
  folder: string;
  /** CRT Bot can photo-bomb snapshots. */
  photobomb: boolean;
  /** Live captions on recordings: a .srt beside the clip (default), burned into the video, or none. */
  captions: Captions;
  recordScreen: boolean;
  recordMic: boolean;
  /** CRT Bot in the corner of recordings and the studio view. */
  botInCorner: boolean;
}

export const DEFAULT_CAMERA: CameraSettings = {
  source: "pc",
  deviceId: "",
  width: 1280,
  height: 720,
  fps: 30,
  // Off by default for anything that watches in the background; the button features run only while used.
  // Reading expressions is off by default (owner); games run only while you play.
  when: { presence: "off", gestures: "off", expressions: "off", showAsk: "use", scan: "use", record: "use", calls: "use", games: "use" },
  where: { presence: "local", gestures: "local", expressions: "local", showAsk: "local", scan: "local", record: "local", calls: "local", games: "local" },
  greet: true,
  mirror: true,
  noticeHeld: false,
  detail: "short",
  sensitivity: 0.3,
  gpu: "voice",
  folder: "",
  photobomb: false,
  captions: "srt",
  recordScreen: false,
  recordMic: true,
  botInCorner: false,
};

/** Main window: camera settings changed (the background loop and the page re-read them). */
export const CAMERA_SETTINGS_EVENT = "omnex://camera-settings";

const WHERES: Where[] = ["local", "ask", "cloud"];

const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const bool = (v: string | undefined, d: boolean) => (v === "1" ? true : v === "0" ? false : d);
const pick = <T extends string>(v: string | undefined, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** The settings from the raw store (unknown or broken values fall back to the defaults). */
export function decodeCamera(raw: Record<string, string | undefined>): CameraSettings {
  const d = DEFAULT_CAMERA;
  const r = (k: string) => raw[cameraKey(k)];
  const when = {} as Record<Feature, When>;
  const where = {} as Record<Feature, Where>;
  for (const f of FEATURES) {
    when[f] = pick(r(`when.${f}`), WHEN_CHOICES[f], d.when[f]);
    where[f] = f === "games" ? "local" : pick(r(`where.${f}`), WHERES, d.where[f]);
  }
  // Before Part 2, expressions were a switch that read faces while "Sees you" ran.
  if (r("when.expressions") === undefined && r("expressions") === "1") when.expressions = when.presence === "always" ? "always" : "use";
  return {
    source: pick(r("source"), ["pc", "phone"] as const, d.source),
    deviceId: r("deviceId") ?? d.deviceId,
    width: num(r("width"), d.width, 160, 3840),
    height: num(r("height"), d.height, 120, 2160),
    fps: num(r("fps"), d.fps, 5, 60),
    when,
    where,
    greet: bool(r("greet"), d.greet),
    mirror: bool(r("mirror"), d.mirror),
    noticeHeld: bool(r("noticeHeld"), d.noticeHeld),
    detail: pick(r("detail"), ["short", "full"] as const, d.detail),
    sensitivity: num(r("sensitivity"), d.sensitivity, 0, 1),
    gpu: pick(r("gpu"), ["voice", "camera"] as const, d.gpu),
    folder: r("folder") ?? d.folder,
    photobomb: bool(r("photobomb"), d.photobomb),
    captions: pick(r("captions"), ["srt", "burn", "off"] as const, d.captions),
    recordScreen: bool(r("recordScreen"), d.recordScreen),
    recordMic: bool(r("recordMic"), d.recordMic),
    botInCorner: bool(r("botInCorner"), d.botInCorner),
  };
}

/** This computer's camera (and whether it uses the phone's) and folder never sync to the Mac or the phone ("device." keys stay on one computer), nor do
 *  the hands-free mouse's corner calibrations (they belong to where this camera sits). */
const DEVICE_KEYS = ["source", "deviceId", "folder", "mouse.calFinger", "mouse.calHead"];
export const cameraKey = (k: string) => (DEVICE_KEYS.includes(k) ? `device.camera.${k}` : `camera.${k}`);

/** Raw key/value pairs for a change ("when.presence" → "camera.when.presence", "folder" → "device.camera.folder"). */
export function encodeCamera(key: string, value: string | number | boolean): [string, string] {
  return [cameraKey(key), typeof value === "boolean" ? (value ? "1" : "0") : String(value)];
}

/** Can the camera turn on for this feature? `background` = nobody pressed anything (presence, gestures). */
export function allowed(s: CameraSettings, f: Feature, background: boolean): boolean {
  const w = s.when[f];
  return background ? w === "always" : w !== "off";
}

/** Features that keep the camera on in the background (whenever Omnex runs). */
export function backgroundFeatures(s: CameraSettings): Feature[] {
  return FEATURES.filter((f) => allowed(s, f, true));
}

/** May a picture for this feature go to a cloud AI? Local-only never; "ask" only when the owner asked for it. */
export function cloudOk(s: CameraSettings, f: Feature, askedForCloud: boolean): boolean {
  const w = s.where[f];
  return w === "cloud" || (w === "ask" && askedForCloud);
}

export const WHEN_LABEL: Record<When, string> = { off: "Off", use: "Only while I use it", always: "Whenever Omnex runs" };
export const WHERE_LABEL: Record<Where, string> = { local: "Local only", ask: "Local + cloud when I ask", cloud: "Cloud allowed" };
export const FEATURE_LABEL: Record<Feature, string> = {
  presence: "Sees you (presence, mirroring)",
  gestures: "Gestures",
  expressions: "Expressions and face moves",
  showAsk: "Show-and-ask",
  scan: "Scanning",
  record: "Recording and photos",
  calls: "Calls",
  games: "Camera games",
};

/** Gesture hold time from the sensitivity: 0 → 700 ms (few false triggers), 1 → 250 ms. */
export const holdMs = (sensitivity: number) => Math.round(700 - 450 * Math.max(0, Math.min(1, sensitivity)));

/** Detection rate (per second) for the background loop: slower when voice is busy and voice comes first. */
export function visionRate(s: CameraSettings, opts: { gestures: boolean; voiceBusy: boolean; pageOpen: boolean; busyGestures?: number }): number {
  // Calibration limits fix 3: while gestures are on, a swipe or wave still gets a few pictures in half a second.
  if (s.gpu === "voice" && opts.voiceBusy) return opts.gestures && opts.busyGestures ? Math.max(1, Math.min(10, Math.round(opts.busyGestures))) : 1;
  if (opts.gestures || opts.pageOpen) return 10;
  return 2;
}
