// Camera Part 4: the auto-improver in the window. Keeps the learned tracking profile (profile.ts) in localStorage on
// this PC (never synced, like the game scores), builds the hand reader and the drawing templates from it, records new
// examples from the sources the settings allow (confirmed game answers and corrections, calibration, everyday signs
// that clearly worked, expression and pose corrections), retunes after each game and / or nightly when the PC is idle
// (the setting), and keeps the numbers the Tracking health panel shows. All local and deterministic: no AI tokens.
// Part 4b: retuning is now the safe self-improve pass (improveRun.ts, in a worker): a candidate is scored on held-out
// examples and kept only if better; every confirmed answer is first a live check of the reader (with automatic
// rollback, smart.ts); the learned data is kept per person ("it's Sam").
import { tune } from "../../companion/tune";
import { Brain, currentBrain, DEFAULT_BRAIN, setBrain, type BrainParams } from "./brain";
import { DEFAULT_KNN } from "./knn";
import { type PenParams } from "./penGate";
import { DEFAULT_EURO } from "./euro";
import { DEFAULT_TRACK, type TrackParams } from "./handTrack";
import { cloudFromFlat, makeCloud, flatOf, type Pt } from "./dollarQ";
import { modesOf, setRecognizer, setUserClouds } from "../games/airDraw";
import { addFace, addHand, addPose, addStroke, capList, decodeProfile, encodeProfile, LIMITS, PROFILE_KEY, resetPart, type Part, type Src, type TrackProfile } from "./profile";
import { DEFAULT_TRACK_SETTINGS, nightlyDue, retuneAllowed, type TrackSettings } from "./trackSettings";
import type { RetuneReport } from "./retune";
import type { Decision, Version } from "./improve";
import type { RunResult } from "./improveRun";
import { addVersion, exportSmart, importSmart, liveSmart, noteLearnedNow, noteLiveCheck, personKey, resetSmart, setSmartPerson, setSmartSetup, smartInto } from "./smart";
import { mergeLists } from "./setups";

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
      prof = decodeProfile(localStorage.getItem(personKey(PROFILE_KEY)));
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
    localStorage.setItem(personKey(PROFILE_KEY), encodeProfile(p));
  } catch {
    // private mode or full: it lives for this session
  }
  changed();
}

/** Switches whose hand the tracker reads ("it's Sam"): their own learned profile and networks (Part 4b profiles). */
export function setPerson(id: string) {
  setSmartPerson(id);
  prof = null;
  profile();
  changed();
}

/** Advanced calibration: switches the setup (camera + light). A new setup starts as a copy of the one in use. */
export function setSetup(id: string, copy: boolean) {
  const cur = profile();
  const sm = exportSmart();
  setSmartSetup(id);
  prof = null;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(personKey(PROFILE_KEY));
  } catch {
    stored = null;
  }
  if (!stored && copy) {
    save(cur);
    importSmart(sm);
  } else profile();
  applyProfile();
  changed();
}

/** Adds another setup's examples to the one in use (the dashboard's Merge). */
export function mergeFrom(text: string | null) {
  const o = decodeProfile(text);
  const p = profile();
  save({
    ...p,
    signs: capList(mergeLists(p.signs, o.signs), LIMITS.perLabel, LIMITS.signs),
    counts: capList(mergeLists(p.counts, o.counts), LIMITS.perLabel, LIMITS.counts),
    strokes: capList(mergeLists(p.strokes, o.strokes), LIMITS.strokesPerLabel, LIMITS.strokes),
    face: capList(mergeLists(p.face, o.face), 50, LIMITS.face),
    pose: capList(mergeLists(p.pose, o.pose), 30, LIMITS.pose),
    newSince: p.newSince + 1,
  });
  applyProfile();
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
  const b = new Brain({ signs: p.signs.filter((e) => e.l !== "other"), counts: p.counts }, brainParams());
  smartInto(b);
  setBrain(b);
  setUserClouds([...p.strokes, ...liveSmart().strokeAug].map((s) => ({ cloud: cloudFromFlat(s.l, s.p, true, s.c), modes: modesOf(s.l) })));
  setRecognizer({ scale: tune("track.draw.scale"), cornerK: tune("track.draw.cornerW") });
}

/** May the auto-improver learn from this source (the "learns from" settings)? */
const allowedFrom = (s: Src) => ts.learn && (s === "cal" ? ts.fromCalib : s === "game" || s === "fix" || s === "ask" ? ts.fromGames : ts.fromSigns);

/** Which game (or "calibration", "everyday") live checks count for on the dashboard. */
let context = "everyday";
export const setGameContext = (id: string | null) => void (context = id || "everyday");

/** Part 4b: a confirmed answer is first a live check of what the reader said; a change that made things worse is
 *  rolled back on its own. */
function liveCheck(sign: string | null, count: number | null, f: number[], s: Src) {
  if (s !== "game" && s !== "fix" && s !== "cal" && s !== "ask") return;
  const r = currentBrain().readFeatures(f);
  const right = sign ? r.sign === sign : r.count === count;
  const keys = [`game:${context}`, sign ? `sign:${sign}` : `count:${count}`];
  if (noteLiveCheck(right, keys)) {
    applyProfile();
    window.dispatchEvent(new CustomEvent(ROLLBACK_EVENT));
    void import("../botKit").then((b) => b.botLine("Tracking got worse after my last change, so I went back to the earlier version.", "bubble"));
  }
}
export const ROLLBACK_EVENT = "omnex:tracking-rollback";

/** A hand shape with its sign (and its count, when it shows one clearly). */
export function learnHand(sign: string | null, count: number | null, f: number[], s: Src) {
  if (!allowedFrom(s)) return;
  liveCheck(sign, count, f, s);
  let p = profile();
  const t = Date.now();
  if (sign) p = addHand(p, "signs", sign, f, s, t);
  if (count !== null && count >= 0 && count <= 5) p = addHand(p, "counts", String(count), f, s, t);
  save(p);
  noteLearnedNow();
}

/** A drawing that was confirmed (or corrected) as `label`. */
export function learnStroke(label: string, strokes: Pt[][], raw: { x: number; y: number; t: number }[][] | null, s: Src) {
  if (!allowedFrom(s)) return;
  if (!modesOf(label).length) return;
  const c = makeCloud(label, strokes, true);
  const flatRaw = raw?.map((st) => st.flatMap((q) => [q.x, q.y, q.t])) ?? undefined;
  save(addStroke(profile(), label, flatOf(c), c.corners, s, Date.now(), flatRaw));
  noteLearnedNow();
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
/** Calibration: an expression shown on purpose (yes) or one that came on while you showed another (no), with the
 *  score it had and the bar it needed. */
export function learnFaceValue(expr: string, yes: boolean, v: number, need: number) {
  if (!ts.learn || !ts.fromCalib) return;
  save(addFace(profile(), expr, yes, v, need, Date.now()));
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

export interface ImproveReport {
  at: number;
  why: Version["why"];
  decisions: Decision[];
  sizes: RunResult["sizes"];
  version: number;
}
let lastImprove: ImproveReport | null = null;
export const lastImproveReport = () => lastImprove;

/** One pass in a worker (so games stay smooth); in the window when workers aren't there. */
async function runPass(input: Parameters<typeof import("./improveRun").improvePass>): Promise<RunResult> {
  if (typeof Worker !== "undefined") {
    try {
      return await new Promise<RunResult>((ok, fail) => {
        const w = new Worker(new URL("./improveWorker.ts", import.meta.url), { type: "module" });
        const done = () => w.terminate();
        w.onmessage = (e: MessageEvent<{ ok: boolean; r?: RunResult; error?: string }>) => (done(), e.data.ok && e.data.r ? ok(e.data.r) : fail(new Error(e.data.error || "improve failed")));
        w.onerror = (e) => (done(), fail(new Error(e.message || "worker failed")));
        w.postMessage(input);
      });
    } catch {
      // fall through to the window
    }
  }
  const { improvePass } = await import("./improveRun");
  return improvePass(...input);
}

/** Part 4b: the safe self-improve pass now ("Improve tracking now", after a game, nightly, a calibration). */
export async function improveNow(why: Version["why"] = "improve"): Promise<ImproveReport | null> {
  if (tuning) return null;
  tuning = true;
  try {
    const now = Date.now();
    const p = profile();
    const r = await runPass([p, liveSmart(), { now, mode: ts.pen, tunedNow: p.tuned, euroNow: { minCutoff: ts.minCutoff, beta: ts.beta }, why }]);
    addVersion(r.version);
    const d = (part: string): [number, number] => {
      const x = r.decisions.find((q) => q.part === part);
      return x ? [x.before, x.kept ? x.after : x.before] : [-1, -1];
    };
    const cur = profile();
    save({ ...cur, tuned: r.version.tuned ?? cur.tuned, lastRetune: now, newSince: 0, history: [...cur.history, { t: now, signs: d("signs"), counts: d("counts"), strokes: d("strokes") }].slice(-60) });
    applyProfile();
    lastImprove = { at: now, why, decisions: r.decisions, sizes: r.sizes, version: r.version.id };
    return lastImprove;
  } finally {
    tuning = false;
  }
}

/** Retunes now (the safe self-improve pass), reported the Part 4 way. */
export async function retuneNow(): Promise<RetuneReport | null> {
  const r = await improveNow();
  if (!r) return null;
  const pair = (part: string) => {
    const x = r.decisions.find((q) => q.part === part);
    return { before: x?.before ?? -1, after: x ? (x.kept ? x.after : x.before) : -1 };
  };
  const p = profile();
  lastReport = { signs: { ...pair("signs"), n: p.signs.length }, counts: { ...pair("counts"), n: p.counts.length }, strokes: { ...pair("strokes"), n: p.strokes.length, dropped: 0 }, euro: p.tuned.euro, pen: { onHi: p.tuned.pen.onHi }, face: p.tuned.faceOff };
  return lastReport;
}

const idle = (f: () => void) => {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(f, { timeout: 5000 });
  else window.setTimeout(f, 1500);
};

/** A game just ended: retune if the setting says "after each game" and there is something new. */
export function afterGame() {
  setGameContext(null);
  if (retuneAllowed(ts, "game") && profile().newSince > 0) idle(() => void improveNow().catch(() => {}));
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
    void improveNow().then(() => import("./aiHelp")).then((m) => m.labelPending()).catch(() => {});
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
  if (part === "all") resetSmart("all");
  applyProfile();
}
/** The learned profile plus (Part 4b) the version history and dashboard numbers. */
export const exportText = () => JSON.stringify({ ...(JSON.parse(encodeProfile(profile())) as object), smart: exportSmart() });
/** Replaces what it learned with an imported profile (already checked by importProfile), and its networks if the
 *  file has them. */
export function useImported(p: TrackProfile, smart?: unknown) {
  save(p);
  if (smart) importSmart(smart);
  applyProfile();
}
