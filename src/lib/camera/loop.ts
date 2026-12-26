// Camera: the vision loop. While presence, gestures, expressions, the Camera page's preview, a call or a camera game
// want it, it looks at the webcam a few times a second with the local models (vision.ts) and turns what it sees into
// camera events (camEvents.ts, via loopSteps.ts) and companion reactions: greet when you sit down, look at you,
// gestures (actions.ts), expressions (reactions.ts), sign and move commands and the pose uses (moves.ts).
// GPU priority: with "voice first" it slows to once a second while voice is busy (a game's speed setting wins
// while you play). Force camera off stops it at once, and nothing re-acquires the camera while it is set.
import { emit } from "@tauri-apps/api/event";
import { api } from "../api";
import { CAMERA_SEE_EVENT } from "./events";
import { GestureTracker, handPose, HeldTracker, type Gesture, type HandPose, type P3 } from "./gestures";
import { lookAt, mainFace, PresenceTracker, type Face } from "./presence";
import { allowed, decodeCamera, visionRate, type CameraSettings, type Feature } from "./settings";
import { decodePlus, gameRate, type CameraPlus } from "./plus";
import { acquire, FORCE_OFF_EVENT, forcedOff, release } from "./stream";
import { Steps } from "./loopSteps";
import { emitCam } from "./camEvents";
import type { Scores, Expr } from "./face";
import type { Head } from "./headMoves";
import type { Sign } from "./signs";
import type { PoseP } from "./pose";

export interface Live {
  faces: Face[];
  /** The main hand (biggest) and every hand (up to two). */
  hand: P3[] | null;
  hands: P3[][];
  pose: HandPose | null;
  signs: Sign[];
  /** Fingers held up on all hands, once steady. */
  count: number | null;
  present: boolean;
  gesture: { g: Gesture; at: number } | null;
  smile: number | null;
  /** Part 2: expression scores, head direction, the strongest expression now, the face box. */
  scores: Scores | null;
  head: Head | null;
  top: Expr | null;
  faceBox: { x: number; y: number; w: number; h: number } | null;
  covered: boolean;
  meshFaces: number;
  blinks: number;
  winks: number;
  away: boolean;
  /** Part 3: the body's points (pose model), when it runs. */
  body: PoseP[] | null;
  rate: number;
  error: string;
  /** Show-and-ask may look at something held up (setting "notice me holding something"). */
  held: number;
}

/** What a camera game needs from the loop. */
export interface Needs {
  presence?: boolean;
  mesh?: boolean;
  hands?: boolean;
  pose?: boolean;
}

/** Who wants the loop: "background" (settings say "whenever Omnex runs"), "page" (the preview's "Watch me"),
 *  "call" (a call with CRT Bot) and/or "game" (a camera game, with its needs). */
const wants = new Map<string, Needs>();
let s: CameraSettings | null = null;
let plus: CameraPlus | null = null;
let video: HTMLVideoElement | null = null;
let worker: Worker | null = null;
let interval: number | null = null;
let busy = false;
let rate = 0;
const live: Live = { faces: [], hand: null, hands: [], pose: null, signs: [], count: null, present: false, gesture: null, smile: null, scores: null, head: null, top: null, faceBox: null, covered: false, meshFaces: 0, blinks: 0, winks: 0, away: false, body: null, rate: 0, error: "", held: 0 };
const listeners = new Set<(l: Live) => void>();
const presence = new PresenceTracker();
const held = new HeldTracker();
let gestures = new GestureTracker(0.3);
let steps = new Steps(0.25);
let lastLook = 0;
let lookSent = false;
let unsureFace = -1;
let unsureHand = -1;
/** After an error (a model that couldn't download, offline) the loop waits before trying again. */
let pauseUntil = 0;

export const liveView = () => live;
export const liveVideo = () => video;
export function onLive(f: (l: Live) => void): () => void {
  listeners.add(f);
  f(live);
  return () => void listeners.delete(f);
}
const changed = () => listeners.forEach((f) => f({ ...live }));

const actions = () => import("./actions");
const reactions = () => import("./reactions");
const moves = () => import("./moves");
const cloud = () => import("./cloudCheck");
const voiceBusy = async () => {
  const [{ isSpeaking }, { voiceController }] = await Promise.all([import("../voice/v3/speechMeter"), import("../../components/VoiceControl")]);
  const p = voiceController().ui.phase;
  return isSpeaking() || p === "command" || p === "working" || p === "speaking";
};

/** What the loop should do with these settings and who wants it. */
function features(st: CameraSettings, px: CameraPlus) {
  const page = wants.has("page");
  // A call with CRT Bot sees you and mirrors you while calls are allowed.
  const call = wants.has("call") && allowed(st, "calls", false);
  const game = allowed(st, "games", false) ? wants.get("game") : undefined;
  const use = (f: Feature) => allowed(st, f, true) || ((page || call) && allowed(st, f, false));
  const presenceOn = allowed(st, "presence", true) || (page && allowed(st, "presence", false)) || call || !!game?.presence;
  const gesturesOn = allowed(st, "gestures", true) || (page && allowed(st, "gestures", false)) || call;
  const expressions = use("expressions");
  // Gap 4: noticing a held-up object can watch whenever Omnex runs on its own, or while Sees you runs.
  const heldOn = st.noticeHeld && (allowed(st, "showAsk", true) || (presenceOn && allowed(st, "showAsk", false)));
  const poseUses = (px.posture || px.stretch || px.awayBack || px.danceAlong) && allowed(st, "presence", true);
  const pose = px.poseRun !== "off" && (!!game?.pose || poseUses || (px.poseRun === "always" && (presenceOn || gesturesOn)));
  return { presence: presenceOn, gestures: gesturesOn, expressions, held: heldOn, mesh: expressions || !!game?.mesh, hands: gesturesOn || heldOn || !!game?.hands, pose, game: !!game, call, page };
}

function setRate(r: number) {
  if (r === rate) return;
  rate = r;
  live.rate = r;
  const ms = r > 0 ? Math.round(1000 / r) : 0;
  if (typeof Worker !== "undefined") {
    worker ??= new Worker(new URL("./ticker.ts", import.meta.url), { type: "module" });
    worker.onmessage = () => void tick();
    worker.postMessage(ms);
  } else {
    if (interval) window.clearInterval(interval);
    interval = ms ? window.setInterval(() => void tick(), ms) : null;
  }
}

function rateFor(st: CameraSettings, px: CameraPlus, f: ReturnType<typeof features>, vb: boolean): number {
  if (f.game) return gameRate(px);
  const r = visionRate(st, { gestures: f.gestures, voiceBusy: vb, pageOpen: f.page || f.call });
  return f.expressions && r < 5 && !(st.gpu === "voice" && vb) ? 5 : r;
}

async function tick() {
  if (busy || !s || !plus || !video || video.readyState < 2 || !video.videoWidth || Date.now() < pauseUntil) return;
  if (forcedOff()) return stopVideo();
  busy = true;
  try {
    const st = s;
    const px = plus;
    const f = features(st, px);
    const vb = st.gpu === "voice" && !f.game ? await voiceBusy().catch(() => false) : false;
    setRate(rateFor(st, px, f, vb));
    const d = st.gpu === "camera" || (f.game && px.gameSpeed === "full") ? "GPU" : "CPU";
    const vision = await import("./vision");
    const t = Date.now();
    // Where a double-check may go: during a call the call's own setting counts.
    const featOf = (feat: Feature): Feature => (f.call ? "calls" : feat);
    const where = (feat: Feature) => st.where[featOf(feat)];
    if (f.presence) {
      const fd = await vision.faceDetector(d);
      live.faces = vision.facesFrom(fd.detectForVideo(video, performance.now()), video.videoWidth, video.videoHeight);
      const ev = presence.update(live.faces, t);
      live.present = presence.present;
      const m = mainFace(live.faces);
      if (presence.greetNow && st.greet && !f.game) void actions().then((a) => a.greet());
      if (ev.includes("leave")) void actions().then((a) => a.left());
      // An unsure face for 2 s: a cloud model may double-check (only "Cloud allowed", at most every 30 s).
      const unsure = !presence.present && live.faces.some((x) => x.score >= 0.35 && x.score < 0.6);
      unsureFace = unsure ? (unsureFace < 0 ? t : unsureFace) : -1;
      if (unsure && t - unsureFace > 2000 && st.greet && !f.game) {
        unsureFace = t + 60000;
        void cloud().then((c) => c.checkPresence(video, where("presence"), featOf("presence"))).then((yes) => yes && void actions().then((a) => a.greet()));
      }
      // Where to look (CRT Bot looks at you; he never tilts or leans with your head).
      if (m && t - lastLook > 200) {
        lastLook = t;
        lookSent = true;
        void emit(CAMERA_SEE_EVENT, { look: lookAt(m), tilt: 0 }).catch(() => {});
      } else if (!m && lookSent) {
        lookSent = false;
        void emit(CAMERA_SEE_EVENT, { look: null, tilt: 0 }).catch(() => {});
      }
    } else live.faces = [];
    if (f.hands) {
      const hl = await vision.handLandmarker(d);
      live.hands = vision.handsFrom(hl.detectForVideo(video, performance.now()));
      live.hand = live.hands[0] ?? null;
      live.pose = live.hand ? handPose(live.hand) : null;
      const hs = steps.hands(live.hands, t);
      live.signs = hs.signs;
      live.count = hs.count;
      gestures.sensitivity = st.sensitivity;
      const g = f.gestures ? gestures.update(live.hand, t) : null;
      if (g) {
        live.gesture = { g, at: t };
        emitCam({ kind: "gesture", id: g, at: t });
        if (!f.game) void actions().then((a) => a.gesture(g, st, px));
      }
      // A hand held still in no clear shape for 1.5 s: a cloud model may say which gesture it is.
      const vague = f.gestures && !f.game && live.pose === "other";
      unsureHand = vague ? (unsureHand < 0 ? t : unsureHand) : -1;
      if (vague && t - unsureHand > 1500) {
        unsureHand = t + 30000;
        void cloud().then((c) => c.checkGesture(video, where("gestures"), featOf("gestures"))).then((cg) => cg && void actions().then((a) => a.gesture(cg, st, px)));
      }
      if (f.held && !f.game && held.update(live.hand, t)) {
        live.held = t;
        void actions().then((a) => a.noticedHeld());
      }
    } else {
      live.hand = null;
      live.hands = [];
      live.pose = null;
      live.signs = [];
      live.count = null;
    }
    if (f.mesh) {
      const fl = await vision.faceLandmarker(d);
      const r = fl.detectForVideo(video, performance.now());
      const o = steps.face1(r as Parameters<Steps["face1"]>[0], live.hands, t);
      live.scores = o.scores;
      live.smile = o.scores?.smile ?? null;
      live.head = o.head;
      live.top = o.top;
      live.faceBox = o.box;
      live.covered = o.covered;
      live.meshFaces = o.faces;
      live.blinks = o.blinks;
      live.winks = o.winks;
      live.away = o.away;
    } else {
      live.scores = null;
      live.head = null;
      live.top = null;
    }
    if (f.pose) {
      const pl = await vision.poseLandmarker(d);
      const r = pl.detectForVideo(video, performance.now());
      live.body = (r.landmarks?.[0] as PoseP[] | undefined) ?? null;
      steps.pose(live.body, t);
    } else live.body = null;
    live.error = "";
  } catch (e) {
    live.error = e instanceof Error ? e.message : String(e);
    pauseUntil = Date.now() + 30000;
  } finally {
    busy = false;
    changed();
  }
}

async function ensureVideo(): Promise<void> {
  const stream = await acquire("vision");
  if (!video) {
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
  }
  if (video.srcObject !== stream) {
    video.srcObject = stream;
    await video.play().catch(() => {});
  }
}

function stopVideo() {
  setRate(0);
  if (video) video.srcObject = null;
  release("vision");
  live.faces = [];
  live.hand = null;
  live.hands = [];
  live.present = false;
  live.scores = null;
  live.body = null;
  if (lookSent) void emit(CAMERA_SEE_EVENT, { look: null, tilt: 0 }).catch(() => {});
  lookSent = false;
  changed();
}

let consumers = false;
/** Reactions, sign and move commands and the pose uses listen to the camera events (loaded once, when needed). */
async function startConsumers() {
  if (consumers) return;
  consumers = true;
  const link = { settings: loopSettings, live: liveView, video: liveVideo };
  await Promise.all([reactions().then((m) => m.startReactions(link)), moves().then((m) => m.startMoves(link))]);
}

/** Re-reads the settings and starts or stops the loop. */
export async function applyLoop(): Promise<void> {
  const raw = await api.settingsAll().catch(() => ({}));
  s = decodeCamera(raw);
  plus = decodePlus(raw);
  pauseUntil = 0;
  const f = features(s, plus);
  gestures = new GestureTracker(s.sensitivity);
  steps.setSensitivity(plus.faceSens);
  if ((f.presence || f.gestures || f.mesh || f.hands || f.pose) && wants.size && !forcedOff()) {
    try {
      await startConsumers();
      await ensureVideo();
      live.error = "";
      setRate(rateFor(s, plus, f, false));
    } catch (e) {
      live.error = e instanceof Error ? e.message : String(e);
      changed();
    }
  } else stopVideo();
}

/** The settings the loop runs with now (reactions and moves read them without another load). */
export const loopSettings = () => (s && plus ? { s, plus, f: features(s, plus) } : null);

// Force off: tracking stops at once and nobody wants the loop until the settings are applied again.
if (typeof window !== "undefined")
  window.addEventListener(FORCE_OFF_EVENT, () => {
    wants.clear();
    stopVideo();
    steps = new Steps(plus?.faceSens ?? 0.25);
  });

/** `who` wants the loop ("background", "page", "call", "game" with what it needs) or no longer does. */
export async function want(who: string, on: boolean, needs: Needs = {}): Promise<void> {
  if (on) wants.set(who, needs);
  else wants.delete(who);
  await applyLoop();
}
