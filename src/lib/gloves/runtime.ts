// Smart gloves: running in the main window (loaded by camera/boot.ts after start-up, only doing anything with gloves
// on). Listens to `omnex://glove` (Rust sends only paired gloves, at most 60 times a second), keeps each glove's
// calibrated fingers with hysteresis, plugs into the camera through hook.ts, and sends buzzes back. No timers and
// no polling: with no glove connected nothing here runs. Public interface for other features: hands.ts.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../api";
import { setGloveProvider, type BuzzKind, type GloveFingers } from "./hook";
import { decodeCalib, DEFAULT_CALIB, type Calib } from "./calib";
import { CameraReader, fuse, FRESH_MS, GloveReader, type HandState } from "./fusion";
import { BUZZ, FRAME_EVENT, framesOf, KEYS, sideOfCamera, type GloveFrame, type Side } from "./protocol";

interface Live {
  frame: GloveFrame;
  at: number;
  reader: GloveReader;
  fingers: GloveFingers;
}

const live = new Map<string, Live>();
const calibs = new Map<string, Calib>();
const cams: Record<Side, CameraReader> = { L: new CameraReader(), R: new CameraReader() };
const lastBuzz = new Map<string, number>();
const subs = new Set<(frames: GloveFrame[]) => void>();
let prefs = { use: true, haptics: true, swap: false };
let started = false;
let loopMod: { liveView: () => { hands: unknown[] } } | null = null;
const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export const gloveCalib = (id: string) => calibs.get(id) ?? DEFAULT_CALIB;
export function setCalib(id: string, c: Calib) {
  calibs.set(id, c);
  live.get(id)?.reader.reset();
}
export function setPrefs(p: Partial<typeof prefs>) {
  prefs = { ...prefs, ...p };
}
export const glovePrefs = () => prefs;

/** Frames from Rust → each glove's fingers. Exported for the tests. */
export function ingest(frames: GloveFrame[], at = clock()) {
  for (const f of frames) {
    let l = live.get(f.id);
    if (!l) live.set(f.id, (l = { frame: f, at, reader: new GloveReader(), fingers: { curl: [0, 0, 0, 0, 0], pinch: [false, false, false, false], fist: false, open: false } }));
    l.frame = f;
    l.at = at;
    l.fingers = l.reader.update(f.fingers, f.touch, gloveCalib(f.id));
  }
  if (frames.length) subs.forEach((s) => s(frames));
}

/** The freshest glove on that hand (null when none sent a frame in the last 150 ms). */
export function gloveFor(hand: Side, now = clock()): Live | null {
  let best: Live | null = null;
  for (const l of live.values()) if (l.frame.hand === hand && now - l.at < FRESH_MS && (!best || l.at > best.at)) best = l;
  return best;
}

export const gloveConnected = (hand: Side, now = clock()) => gloveFor(hand, now) !== null;

/** The glove fingers for a camera hand's MediaPipe side (unknown side: the only fresh glove, if just one). */
export function fingersFor(side: string | undefined, now = clock()): GloveFingers | null {
  if (!prefs.use) return null;
  const s = sideOfCamera(side, prefs.swap);
  if (s) return gloveFor(s, now)?.fingers ?? null;
  const fresh = (["L", "R"] as const).map((h) => gloveFor(h, now)).filter((l): l is Live => !!l);
  return fresh.length === 1 ? fresh[0].fingers : null;
}

/** Buzzes a glove for a haptic event (at most one of each kind per hand every 60 ms; nothing with haptics off). */
export async function buzzHand(hand: Side | "both", kind: BuzzKind, now = clock()): Promise<number> {
  if (!prefs.haptics) return 0;
  const key = `${hand}:${kind}`;
  if (now - (lastBuzz.get(key) ?? -Infinity) < 60) return 0;
  lastBuzz.set(key, now);
  return invoke<number>("gloves_buzz", { target: hand, pattern: BUZZ[kind].pattern }).catch(() => 0);
}

type Pts = { x: number; y: number }[] & { side?: string };

/** The camera hand for that side (a hand without a side counts only when it's the only hand). */
export function cameraHandFor(hand: Side, hands: unknown[]): Pts | null {
  const list = (hands ?? []).filter((h): h is Pts => Array.isArray(h) && h.length >= 21);
  const match = list.find((h) => sideOfCamera(h.side, prefs.swap) === hand);
  if (match) return match;
  return list.length === 1 && !sideOfCamera(list[0].side, prefs.swap) ? list[0] : null;
}

/** One hand, fused: where it is (camera) and what its fingers do (glove when fresh, else camera). Pass the camera
 *  hands you already have; without them the vision loop's latest hands are used (if the camera is running). */
export function handState(hand: Side, cameraHands?: unknown[], now = clock()): HandState {
  const hands = cameraHands ?? loopMod?.liveView().hands ?? [];
  const pts = cameraHandFor(hand, hands);
  const camFingers = cams[hand].update(pts);
  const g = prefs.use ? gloveFor(hand, now) : null;
  return fuse(hand, g ? { fingers: g.fingers, at: g.at, quat: g.frame.quat, battery: g.frame.battery } : null, pts && camFingers ? { points: pts, fingers: camFingers } : null, now, prefs.use);
}

/** Raw frames as they arrive (the Settings card's live finger bars). */
export function onFrames(f: (frames: GloveFrame[]) => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

/** Reads this PC's glove settings and calibrations (also after the Settings card saves). */
export async function reloadGloveSettings(): Promise<Record<string, string>> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  prefs = { use: raw[KEYS.use] !== "0", haptics: raw[KEYS.haptics] !== "0", swap: raw[KEYS.swap] === "1" };
  for (const [k, v] of Object.entries(raw)) if (k.startsWith("device.gloves.calib.")) calibs.set(k.slice("device.gloves.calib.".length), decodeCalib(v));
  return raw;
}

/** Starts listening (once). With gloves switched off in Settings it stays idle. */
export async function startGloves(): Promise<void> {
  if (started) return;
  started = true;
  await reloadGloveSettings();
  void listen(FRAME_EVENT, (e) => ingest(framesOf(e.payload))).catch(() => {});
  setGloveProvider({
    fingers: (side) => fingersFor(side),
    buzz: (kind, side) => void buzzHand(sideOfCamera(side, prefs.swap) ?? "both", kind),
  });
  void import("../camera/loop").then((m) => (loopMod = m as unknown as typeof loopMod)).catch(() => {});
}
