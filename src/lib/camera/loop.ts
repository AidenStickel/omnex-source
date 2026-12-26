// Camera: the vision loop. While presence, gestures or the Camera page's preview want it, it looks at the webcam
// a few times a second with the local models (vision.ts) and turns what it sees into companion reactions
// (actions.ts): greet when you sit down, look at you, mirror a head tilt or a smile, gestures. GPU priority:
// with "voice first" it slows to once a second while voice listens, thinks or speaks.
import { emit } from "@tauri-apps/api/event";
import { CAMERA_SEE_EVENT } from "./events";
import { GestureTracker, handPose, HeldTracker, type Gesture, type HandPose, type P3 } from "./gestures";
import { headTilt, lookAt, mainFace, PresenceTracker, smileOf, SmileTracker, TiltTracker, type Face } from "./presence";
import { allowed, visionRate, type CameraSettings } from "./settings";
import { acquire, FORCE_OFF_EVENT, loadCameraSettings, release } from "./stream";

export interface Live {
  faces: Face[];
  hand: P3[] | null;
  pose: HandPose | null;
  present: boolean;
  gesture: { g: Gesture; at: number } | null;
  smile: number | null;
  rate: number;
  error: string;
  /** Show-and-ask may look at something held up (setting "notice me holding something"). */
  held: number;
}

/** Who wants the loop: "background" (settings say "whenever Omnex runs"), "page" (the preview's "Watch me") and/or
 *  "call" (a call with CRT Bot). */
const wants = new Set<string>();
let s: CameraSettings | null = null;
let video: HTMLVideoElement | null = null;
let worker: Worker | null = null;
let interval: number | null = null;
let busy = false;
let rate = 0;
const live: Live = { faces: [], hand: null, pose: null, present: false, gesture: null, smile: null, rate: 0, error: "", held: 0 };
const listeners = new Set<(l: Live) => void>();
const presence = new PresenceTracker();
const tilt = new TiltTracker();
const smile = new SmileTracker();
const held = new HeldTracker();
let gestures = new GestureTracker(0.3);
let lastLook = 0;
let lookSent = false;
let lastMesh = 0;
/** After an error (a model that couldn't download, offline) the loop waits before trying again. */
let pauseUntil = 0;

export const liveView = () => live;
export function onLive(f: (l: Live) => void): () => void {
  listeners.add(f);
  f(live);
  return () => void listeners.delete(f);
}
const changed = () => listeners.forEach((f) => f({ ...live }));

const actions = () => import("./actions");
const voiceBusy = async () => {
  const [{ isSpeaking }, { voiceController }] = await Promise.all([import("../voice/v3/speechMeter"), import("../../components/VoiceControl")]);
  const p = voiceController().ui.phase;
  return isSpeaking() || p === "command" || p === "working" || p === "speaking";
};

/** What the loop should do with these settings and who wants it. */
function features(st: CameraSettings) {
  const page = wants.has("page");
  // A call with CRT Bot sees you and mirrors you while calls are allowed.
  const call = wants.has("call") && allowed(st, "calls", false);
  return {
    presence: allowed(st, "presence", true) || (page && allowed(st, "presence", false)) || call,
    gestures: allowed(st, "gestures", true) || (page && allowed(st, "gestures", false)) || call,
  };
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

async function tick() {
  if (busy || !s || !video || video.readyState < 2 || !video.videoWidth || Date.now() < pauseUntil) return;
  busy = true;
  try {
    const st = s;
    const f = features(st);
    const vb = st.gpu === "voice" ? await voiceBusy().catch(() => false) : false;
    setRate(visionRate(st, { gestures: f.gestures, voiceBusy: vb, pageOpen: wants.has("page") || wants.has("call") }));
    const d = st.gpu === "camera" ? "GPU" : "CPU";
    const vision = await import("./vision");
    const now = performance.now();
    const t = Date.now();
    if (f.presence) {
      const fd = await vision.faceDetector(d);
      live.faces = vision.facesFrom(fd.detectForVideo(video, now), video.videoWidth, video.videoHeight);
      const ev = presence.update(live.faces, t);
      live.present = presence.present;
      const m = mainFace(live.faces);
      if (presence.greetNow && st.greet) void actions().then((a) => a.greet());
      if (ev.includes("leave")) void actions().then((a) => a.left());
      if (m && t - lastLook > 200) {
        lastLook = t;
        lookSent = true;
        void emit(CAMERA_SEE_EVENT, { look: lookAt(m), tilt: st.mirror ? tilt.update(headTilt(m), t) : 0 }).catch(() => {});
      } else if (!m && lookSent) {
        lookSent = false;
        void emit(CAMERA_SEE_EVENT, { look: null, tilt: 0 }).catch(() => {});
      }
      if (st.expressions && m && t - lastMesh > 450) {
        lastMesh = t;
        const fl = await vision.faceLandmarker(d);
        live.smile = smileOf(fl.detectForVideo(video, performance.now()).faceBlendshapes?.[0]?.categories);
        if (smile.update(live.smile, t) && st.mirror) void actions().then((a) => a.smiledBack());
      }
    } else live.faces = [];
    if (f.gestures || (st.noticeHeld && allowed(st, "showAsk", false) && f.presence)) {
      const hl = await vision.handLandmarker(d);
      live.hand = vision.handFrom(hl.detectForVideo(video, performance.now()));
      live.pose = live.hand ? handPose(live.hand) : null;
      gestures.sensitivity = st.sensitivity;
      const g = f.gestures ? gestures.update(live.hand, t) : null;
      if (g) {
        live.gesture = { g, at: t };
        void actions().then((a) => a.gesture(g, st));
      }
      if (st.noticeHeld && held.update(live.hand, t)) {
        live.held = t;
        void actions().then((a) => a.noticedHeld());
      }
    } else {
      live.hand = null;
      live.pose = null;
    }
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
  live.present = false;
  if (lookSent) void emit(CAMERA_SEE_EVENT, { look: null, tilt: 0 }).catch(() => {});
  lookSent = false;
  changed();
}

/** Re-reads the settings and starts or stops the loop. */
export async function applyLoop(): Promise<void> {
  s = await loadCameraSettings();
  pauseUntil = 0;
  const f = features(s);
  gestures = new GestureTracker(s.sensitivity);
  if ((f.presence || f.gestures) && wants.size) {
    try {
      await ensureVideo();
      setRate(visionRate(s, { gestures: f.gestures, voiceBusy: false, pageOpen: wants.has("page") || wants.has("call") }));
    } catch (e) {
      live.error = e instanceof Error ? e.message : String(e);
      changed();
    }
  } else stopVideo();
}

// Force off: tracking stops at once and nobody wants the loop until the settings are applied again.
if (typeof window !== "undefined")
  window.addEventListener(FORCE_OFF_EVENT, () => {
    wants.clear();
    stopVideo();
  });

/** `who` wants the loop ("background", "page") or no longer does. */
export async function want(who: string, on: boolean): Promise<void> {
  if (on) wants.add(who);
  else wants.delete(who);
  await applyLoop();
}
