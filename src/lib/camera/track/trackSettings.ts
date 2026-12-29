// Camera Part 4 settings (spec "Part 4: smarter tracking and the auto-improver"): the Tracking section of Camera
// settings and the Games panel. Raw `camera.track.*` keys like settings.ts. Every "a setting" answer from the owner
// is here with its default. Pure: tests/ui/cameraLearn.test.mjs.
import { cameraKey } from "../settings.ts";
import type { PenMode } from "./penGate.ts";

/** When the auto-improver retunes: never, after each game, at night when the PC is idle, or both (default). */
export type Retune = "off" | "game" | "nightly" | "both";
/** What it keeps: the small hand-point data only (default), or the frames for the AI helper for 7 days too. */
export type Keep = "points" | "frames7";

export interface TrackSettings {
  /** Hand checks per second in hand games and drawing: 0 = auto (as fast as this PC manages, up to 30). */
  rate: number;
  /** Air pen down: index finger up (default) or a pinch. */
  pen: PenMode;
  /** Smoothing (One-Euro): lower = steadier, a little more lag. */
  minCutoff: number;
  /** Responsiveness (One-Euro beta): higher = less lag in fast moves. */
  beta: number;
  /** A lost hand is filled in this long (ms). */
  gapMs: number;
  /** A drawing is done after the pen stays up this long (ms). */
  doneMs: number;
  /** Signs are voted over this long (ms). */
  voteMs: number;
  /** Use MediaPipe's hand-sign model in hand games (an 8.4 MB download, once). */
  signModel: boolean;
  /** The live debug overlay on the Camera preview: hand skeleton, fingertip trail, the sign and its score. */
  debug: boolean;
  /** The auto-improver. */
  learn: boolean;
  fromGames: boolean;
  fromCalib: boolean;
  fromSigns: boolean;
  fromFace: boolean;
  retune: Retune;
  /** A local AI labels hard cases (cloud only where that feature allows it). */
  aiHelp: boolean;
  keep: Keep;
  /** Advanced calibration: points only (default) or points plus cropped hand and face pictures kept on this PC. */
  calFrames: CalFrames;
}

export type CalFrames = "points" | "crops";

export const DEFAULT_TRACK_SETTINGS: TrackSettings = {
  rate: 0,
  pen: "point",
  minCutoff: 1.2,
  beta: 0.6,
  gapMs: 150,
  doneMs: 1000,
  voteMs: 300,
  signModel: true,
  debug: false,
  learn: true,
  fromGames: true,
  fromCalib: true,
  fromSigns: true,
  fromFace: true,
  retune: "both",
  aiHelp: true,
  keep: "points",
  calFrames: "points",
};

const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const bool = (v: string | undefined, d: boolean) => (v === "1" ? true : v === "0" ? false : d);
const pick = <T extends string>(v: string | undefined, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** The key a tracking setting is saved under ("rate" → "camera.track.rate"). */
export const trackKey = (k: keyof TrackSettings) => `track.${k}`;

export function decodeTrack(raw: Record<string, string | undefined>): TrackSettings {
  const d = DEFAULT_TRACK_SETTINGS;
  const r = (k: keyof TrackSettings) => raw[cameraKey(trackKey(k))];
  return {
    rate: Math.round(num(r("rate"), d.rate, 0, 30)),
    pen: pick(r("pen"), ["point", "pinch"] as const, d.pen),
    minCutoff: num(r("minCutoff"), d.minCutoff, 0.1, 8),
    beta: num(r("beta"), d.beta, 0, 5),
    gapMs: Math.round(num(r("gapMs"), d.gapMs, 0, 400)),
    doneMs: Math.round(num(r("doneMs"), d.doneMs, 400, 2500)),
    voteMs: Math.round(num(r("voteMs"), d.voteMs, 120, 800)),
    signModel: bool(r("signModel"), d.signModel),
    debug: bool(r("debug"), d.debug),
    learn: bool(r("learn"), d.learn),
    fromGames: bool(r("fromGames"), d.fromGames),
    fromCalib: bool(r("fromCalib"), d.fromCalib),
    fromSigns: bool(r("fromSigns"), d.fromSigns),
    fromFace: bool(r("fromFace"), d.fromFace),
    retune: pick(r("retune"), ["off", "game", "nightly", "both"] as const, d.retune),
    aiHelp: bool(r("aiHelp"), d.aiHelp),
    keep: pick(r("keep"), ["points", "frames7"] as const, d.keep),
    calFrames: pick(r("calFrames"), ["points", "crops"] as const, d.calFrames),
  };
}

export const RETUNE_LABEL: Record<Retune, string> = { off: "Off", game: "After each game", nightly: "Nightly when idle", both: "Both" };
export const KEEP_LABEL: Record<Keep, string> = { points: "Hand points only", frames7: "Points + frames for 7 days" };
export const CALFRAMES_LABEL: Record<CalFrames, string> = { points: "Points only", crops: "Points + hand and face pictures" };

/** The hand-check rate for hand games and drawing. Auto follows how long a check takes here (up to 30 a second);
 *  while you talk and voice comes first, at most 10. */
export function handRate(t: Pick<TrackSettings, "rate">, tickMs: number, talking: boolean, cap = 30): number {
  // `cap`: the most checks a second worth doing (the camera's real frame rate, at most 60: more checks than frames
  // only look at the same picture twice). Without one, 30.
  const top = Math.max(1, Math.min(60, Math.round(cap) || 30));
  const auto = tickMs > 0 ? Math.floor(1000 / (tickMs * 1.25)) : top;
  const r = t.rate > 0 ? t.rate : Math.max(Math.min(8, top), Math.min(top, auto));
  return talking ? Math.min(r, 10) : r;
}

/** Nightly when idle: a day since the last retune, something new learned, and either night (midnight to 6) or
 *  nobody touched the PC for `idleMin` minutes. */
export function nightlyDue(now: number, lastRetune: number, lastInput: number, newSince: number, hour: number, idleMin = 20): boolean {
  if (newSince <= 0 || now - lastRetune < 20 * 3600_000) return false;
  return (hour >= 0 && hour < 6) || now - lastInput >= idleMin * 60_000;
}

/** May the auto-improver retune now? `when` = "game" (a game just ended) or "nightly". */
export const retuneAllowed = (t: Pick<TrackSettings, "learn" | "retune">, when: "game" | "nightly") => t.learn && (t.retune === "both" || t.retune === when);
