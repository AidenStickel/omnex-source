// Camera Part 4: the auto-improver in the window. Keeps the learned tracking profile (profile.ts) in localStorage on
// this PC (never synced, like the game scores), builds the hand reader and the drawing templates from it, records new
// examples from the sources the settings allow (confirmed game answers and corrections, calibration, everyday signs
// that clearly worked, expression and pose corrections), retunes after each game and / or nightly when the PC is idle
// (the setting), and keeps the numbers the Tracking health panel shows. All local and deterministic: no AI tokens.
import { tune } from "../../companion/tune";
import { Brain, DEFAULT_BRAIN, setBrain, type BrainParams } from "./brain";
import { DEFAULT_KNN } from "./knn";
import { type PenParams } from "./penGate";
import { DEFAULT_EURO } from "./euro";
import { DEFAULT_TRACK, type TrackParams } from "./handTrack";
import { cloudFromFlat, makeCloud, flatOf, type Pt } from "./dollarQ";
import { modesOf, setRecognizer, setUserClouds } from "../games/airDraw";
import { addFace, addHand, addPose, addStroke, decodeProfile, encodeProfile, PROFILE_KEY, resetPart, type Part, type Src, type TrackProfile } from "./profile";
import { DEFAULT_TRACK_SETTINGS, nightlyDue, retuneAllowed, type TrackSettings } from "./trackSettings";
import type { RetuneReport } from "./retune";

let ts: TrackSettings = DEFAULT_TRACK_SETTINGS;
let prof: TrackProfile | null = null;
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());

/** Listens for profile and health changes (the Tracking panel). */
export function onTrack(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

export const trackSettings = () => ts;
/** The loop and the games hand the latest settings here. */
export function setTrackSettings(t: TrackSettings) {
  const was = JSON.stringify(ts);
  ts = t;
  if (was !== JSON.stringify(t)) applyProfile();
}

export function profile(): TrackProfile {
  if (!prof) {
    try {
      prof = decodeProfile(localStorage.getItem(PROFILE_KEY));
    } catch {
      prof = decodeProfile(null);
    }
    applyProfile();
  }
  return prof;
}

function save(p: TrackProfile) {
  prof = p;
  try {
    localStorage.setItem(PROFILE_KEY, encodeProfile(p));
  } catch {
    // private mode or full: it lives for this session
  }
  changed();
}

/** Learned values are used once the auto-improver has retuned, unless Tune everything says not to. */
const useTuned = () => tune("track.useTuned") && (prof?.lastRetune ?? 0) > 0;

export function brainParams(): BrainParams {
  const g = tune("track.gestureW");
  if (useTuned() && prof) return { ...prof.tuned.brain, gestureW: g };
  return { signs: { ...DEFAULT_KNN, k: tune("track.knn.k"), reject: tune("track.knn.reject"), userBoost: tune("track.knn.userBoost") }, counts: { ...DEFAULT_BRAIN.counts, k: tune("track.knn.k"), userBoost: tune("track.knn.userBoost") }, gestureW: g };
}

export function penParams(): PenParams {
  const base: PenParams = { onHi: tune("track.pen.onHi"), offLo: tune("track.pen.offLo"), pinchOn: tune("track.pen.pinchOn"), pinchOff: tune("track.pen.pinchOff"), downMs: tune("track.pen.downMs"), upMs: tune("track.pen.upMs") };
  if (useTuned() && prof) return { ...base, onHi: prof.tuned.pen.onHi, offLo: prof.tuned.pen.offLo };
  return base;
}

/** The hand tracker's settings: smoothing from the setting (or what the retuner found), gaps, the jump limit. */
export function trackParams(): TrackParams {
  const e = useTuned() && prof?.tuned.euro ? prof.tuned.euro : { minCutoff: ts.minCutoff, beta: ts.beta };
  return { ...DEFAULT_TRACK, euro: { ...DEFAULT_EURO, ...e, dCutoff: tune("track.euro.dCutoff") }, gapMs: ts.gapMs, gate: tune("track.gate") };
}

/** Per expression offsets and pose strictness the retuner found ("no, I'm not sad"). */
export const faceOffsets = (): Record<string, number> => (useTuned() && prof ? prof.tuned.faceOff : {});
export const poseStrictness = (): Record<string, number> => (useTuned() && prof ? prof.tuned.poseStrict : {});

/** Rebuilds the hand reader and your drawing templates from the profile. */
export function applyProfile() {
  const p = prof;
  if (!p) return;
  setBrain(new Brain({ signs: p.signs.filter((e) => e.l !== "other"), counts: p.counts }, brainParams()));
  setUserClouds(p.strokes.map((s) => ({ cloud: cloudFromFlat(s.l, s.p, true, s.c), modes: modesOf(s.l) })));
  setRecognizer({ scale: tune("track.draw.scale"), cornerK: tune("track.draw.cornerW") });
}

/** May the auto-improver learn from this source (the "learns from" settings)? */
const allowedFrom = (s: Src) => ts.learn && (s === "cal" ? ts.fromCalib : s === "game" || s === "fix" ? ts.fromGames : ts.fromSigns);

/** A hand shape with its sign (and its count, when it shows one clearly). */
export function learnHand(sign: string | null, count: number | null, f: number[], s: Src) {
  if (!allowedFrom(s)) return;
  let p = profile();
  const t = Date.now();
  if (sign) p = addHand(p, "signs", sign, f, s, t);
  if (count !== null && count >= 0 && count <= 5) p = addHand(p, "counts", String(count), f, s, t);
  save(p);
}

/** A drawing that was confirmed (or corrected) as `label`. */
export function learnStroke(label: string, strokes: Pt[][], raw: { x: number; y: number; t: number }[][] | null, s: Src) {
  if (!allowedFrom(s)) return;
  if (!modesOf(label).length) return;
  const c = makeCloud(label, strokes, true);
  const flatRaw = raw?.map((st) => st.flatMap((q) => [q.x, q.y, q.t])) ?? undefined;
  save(addStroke(profile(), label, flatOf(c), c.corners, s, Date.now(), flatRaw));
  applyProfile();
}

/** The latest face scores (the loop keeps them) for "no, I'm not sad". */
let lastFace: { scores: Record<string, number>; need: (e: string) => number; at: number } | null = null;
export function noteFace(scores: Record<string, number> | null, need: (e: string) => number) {
  if (scores) lastFace = { scores, need, at: Date.now() };
}
/** "No, I'm not sad" (yes = false) or "yes, I'm happy". Returns whether it was saved. */
export function learnFace(expr: string, yes: boolean): boolean {
  if (!ts.learn || !ts.fromFace || !lastFace || Date.now() - lastFace.at > 30000) return false;
  const v = lastFace.scores[expr];
  if (typeof v !== "number") return false;
  save(addFace(profile(), expr, yes, v, lastFace.need(expr), Date.now()));
  return true;
}
export function learnPose(move: string, yes: boolean): boolean {
  if (!ts.learn || !ts.fromFace) return false;
  save(addPose(profile(), move, yes, Date.now()));
  return true;
}

// ---------- calibration ----------
export const needsCalibration = () => !profile().calibrated && !profile().calibSkipped;
export function markCalibrated(skipped: boolean) {
  const p = profile();
  save(skipped ? { ...p, calibSkipped: true } : { ...p, calibrated: Date.now(), calibSkipped: false });
}

// ---------- retuning ----------
let lastReport: RetuneReport | null = null;
export const lastRetuneReport = () => lastReport;
let tuning = false;

/** Retunes now from everything saved (deterministic; a moment of work, off the game loop). */
export async function retuneNow(): Promise<RetuneReport | null> {
  if (tuning) return null;
  tuning = true;
  try {
    const { retune } = await import("./retune");
    const r = retune(profile(), Date.now(), { minCutoff: ts.minCutoff, beta: ts.beta });
    save(r.profile);
    lastReport = r.report;
    applyProfile();
    return r.report;
  } finally {
    tuning = false;
  }
}

const idle = (f: () => void) => {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(f, { timeout: 5000 });
  else window.setTimeout(f, 1500);
};

/** A game just ended: retune if the setting says "after each game" and there is something new. */
export function afterGame() {
  if (retuneAllowed(ts, "game") && profile().newSince > 0) idle(() => void retuneNow().catch(() => {}));
  void import("./aiHelp").then((m) => m.labelPending()).catch(() => {});
}

let lastInput = Date.now();
let nightly = 0;
/** Nightly when idle: checks every 15 minutes (started once by camera boot). */
export function startNightly() {
  if (nightly || typeof window === "undefined") return;
  const touch = () => void (lastInput = Date.now());
  window.addEventListener("pointerdown", touch, { passive: true });
  window.addEventListener("keydown", touch, { passive: true });
  nightly = window.setInterval(() => {
    const p = profile();
    if (!retuneAllowed(ts, "nightly")) return;
    if (!nightlyDue(Date.now(), p.lastRetune, lastInput, p.newSince, new Date().getHours(), tune("track.nightly.idleMin"))) return;
    void retuneNow().then(() => import("./aiHelp")).then((m) => m.labelPending()).catch(() => {});
  }, 15 * 60_000);
}

// ---------- health ----------
const health = { conf: 0, checks: 0, handsSeen: 0, at: 0 };
/** The loop reports each check's reading confidence (0..1) and how long it took. */
export function noteCheck(conf: number | null, rate: number) {
  health.checks = rate;
  if (conf !== null) {
    health.conf = health.conf ? health.conf * 0.95 + conf * 0.05 : conf;
    health.handsSeen++;
  }
  const now = Date.now();
  if (now - health.at > 1000) {
    health.at = now;
    changed();
  }
}
export const healthNow = () => ({ ...health });

// ---------- reset, export, import ----------
export function resetLearned(part: Part | "all") {
  save(resetPart(profile(), part));
  applyProfile();
}
export const exportText = () => encodeProfile(profile());
/** Replaces what it learned with an imported profile (already checked by importProfile). */
export function useImported(p: TrackProfile) {
  save(p);
  applyProfile();
}
