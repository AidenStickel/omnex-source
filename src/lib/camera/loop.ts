// Camera: the vision loop. While presence, gestures, expressions, the Camera page's preview, a call or a camera game
// want it, it looks at the webcam a few times a second with the local models (vision.ts) and turns what it sees into
// camera events (camEvents.ts, via loopSteps.ts) and companion reactions: greet when you sit down, look at you,
// gestures (actions.ts), expressions (reactions.ts), sign and move commands and the pose uses (moves.ts).
// GPU priority: with "voice first" it slows to once a second while voice is busy (a game's speed setting wins
// while you play). Force camera off stops it at once, and nothing re-acquires the camera while it is set.
// Part 4: hands go through the hand tracker (track/handTrack.ts: One-Euro smoothing, stable identity, short gaps
// filled in); hand games and drawing run at the tracking speed setting (auto up to 30 checks a second, at most 10
// while you talk and voice comes first) and may use MediaPipe's hand-sign model; the auto-improver (track/learn.ts)
// gets the readings, the hard cases and the health numbers. Part 4b (track/seeing.ts): the hand model on the graphics
// card in hand games, a zoomed re-check of each hand, the scene check (light, distance, angle) with tips, agreement
// auto-labels and "Was that a 3?" questions.
// Hands-free mouse and more than one person (spec 2026-12-26-camera-companion-next.md, rows 2 and 5): outside games
// the hands that count are the main user's (people/peopleRun.ts, by the setting), and every frame goes to the mouse
// controller (mouse/control.ts: the hold gesture, and the cursor while mouse mode is on).
// Part 6: outside games the air-drawn check, X, circle and arrow (track/airStroke.ts, the game's pen and recognizer)
// are looked for while a hand is in view and one of them is on; while one is drawn, the other hand gestures wait.
// Gesture doctor (spec 2026-12-27-gesture-doctor.md): the main hand's last 6 s go into a ring (a reported miss saves
// part of it), and each picture goes to the doctor (doctor/run.ts): your personal model votes with the rules (the
// rules OR yours), near misses are noticed and the overlay learns why the last try didn't fire.
// Hands on screen speed: handscreen/speed.ts.
import { emit } from "@tauri-apps/api/event";
import { api } from "../api";
import { CAMERA_SEE_EVENT } from "./events";
import { decodeLearned, GestureTracker, handPose, HeldTracker, NO_LEARNED, type Gesture, type GestureLearned, type HandPose, type P3 } from "./gestures";
import { lookAt, mainFace, PresenceTracker, type Face } from "./presence";
import { allowed, cameraKey, decodeCamera, visionRate, type CameraSettings, type Feature } from "./settings";
import { errorPause } from "./graphErr";
import { decodePlus, poseModelFor, type CameraPlus } from "./plus";
import { customHoldMs, customKey, decodeGestures, gestureSens, itemOf, type GestureCfg } from "./gestureCfg";
import { DRAW_IDS, SIGN_IDS } from "./gestureList";
import { airWatch, tryOn } from "./gestureRun";
import { HandTracker, type Hand } from "./track/handTrack";
import { setAspect } from "./track/handFeat";
import { decodeTrack, handRate } from "./track/trackSettings";
import { learnHand, learnStroke, noteCheck, penParams, setTrackSettings, trackParams, trackSettings } from "./track/learn";
import { isHard } from "./track/hard";
import { readHand } from "./signs";
import { tune } from "../companion/tune";
import { acquire, FORCE_OFF_EVENT, forcedOff, release } from "./stream";
import { Steps } from "./loopSteps";
import { emitCam } from "./camEvents";
import { memNote } from "../companion/memBus";
import { need as faceNeed, type Scores, type Expr } from "./face";
import type { Head } from "./headMoves";
import type { Sign } from "./signs";
import type { PoseP } from "./pose";
import type { SceneOut } from "./track/scene";
import type { AirState, AirStroke } from "./track/airStroke";
import { ring } from "./doctor/ring";
import type { DoctorLive } from "./doctor/run";
import { hsPlan } from "./handscreen/speed";
import { camFpsOf, learnedPose, noseOf, smallFrame, srcSize, voiceBusy } from "./loopFrame";
import { hsFpsCap } from "./handscreen/fps60";

export interface Live {
  faces: Face[];
  /** The main hand (biggest) and every hand (up to two). */
  hand: P3[] | null;
  hands: P3[][];
  pose: HandPose | null;
  signs: Sign[];
  /** Fingers held up on all hands, once steady. */
  count: number | null;
  /** How sure the main hand's finger count is (Part 6: a finger gesture's sensitivity checks it). */
  countConf: number;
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
  /** Part 4: the main hand's sign decided over several pictures (with hysteresis), how sure, and since when. */
  sign: Sign | null;
  signConf: number;
  signSince: number;
  /** The main hand's index fingertip over the last second (picture coordinates), for the debug overlay. */
  trail: { x: number; y: number }[];
  /** Checks actually done in the last second, and which hand model ran. */
  fps: number;
  handModel: "" | "hands" | "gestures";
  /** Part 4b: light, distance and angle with tips (checked every few seconds while hands are tracked). */
  scene: SceneOut | null;
  /** The main face's nose tip (face mesh), for the head mouse. */
  nose: P3 | null;
  /** Part 6: an everyday air drawing's state, and whether one is under way (signs and gestures wait). */
  air: AirState | "";
  airBusy: boolean;
  /** Gesture doctor: the best guesses now, the last try and why it didn't fire (null outside everyday gestures). */
  doctor: DoctorLive | null;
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
/** Part 6: the gesture manager's settings (on / off, action, sensitivity per gesture). */
let gcfg: GestureCfg = { items: {} };
let video: HTMLVideoElement | null = null;
let worker: Worker | null = null;
let interval: number | null = null;
let busy = false;
let rate = 0;
const live: Live = { faces: [], hand: null, hands: [], pose: null, signs: [], count: null, countConf: 0, present: false, gesture: null, smile: null, scores: null, head: null, top: null, faceBox: null, covered: false, meshFaces: 0, blinks: 0, winks: 0, away: false, body: null, rate: 0, error: "", held: 0, sign: null, signConf: 0, signSince: -1, trail: [], fps: 0, handModel: "", scene: null, nose: null, air: "", airBusy: false, doctor: null };
const tracker = new HandTracker();
/** How long a check takes (ms, smoothed): auto speed follows it. */
let tickMs = 0;
let doneTicks: number[] = [];
/** The hand-sign model couldn't load (offline, no download): the hand landmarker until the settings change. */
let gestureFailed = false;
/** A sign that fired, kept to see whether it "clearly worked" (still held a second later, very sure). */
let firedSign: { sign: Sign; at: number; done: boolean } | null = null;
let talkCache = { at: 0, v: false };
/** Calibration limits fix 2: your swipes and waves as calibration learned them. */
let gLearned: GestureLearned = NO_LEARNED;
/** Fix 11: a bigger body model made the checks too slow: lite until the settings change. */
let slowPose = false;
/** Part 6: the everyday air pen (made when first needed, again after the settings change). */
let airMod: typeof import("./track/airStroke") | null = null;
let air: AirStroke | null = null;
/** Gesture doctor (loaded with the loop's settings). */
let docMod: typeof import("./doctor/run") | null = null;
const airDrawing = () => !!air && (air.state === "armed" || air.state === "drawing");
/** Hands on screen: when faces were last checked. */
let lastFaceAt = -Infinity;
const camFps = () => camFpsOf(video);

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
type MouseMod = typeof import("./mouse/control");
type PeopleMod = typeof import("./people/peopleRun");
type HsAct = typeof import("./handscreen/activate");
let mouseMod: MouseMod | null = null;
/** Hands on screen (handscreen/activate.ts: the both-hands watcher, and each frame while it's on). */
let hsAct: HsAct | null = null;
const hsOn = () => !!hsAct?.hsOn();
let peopleMod: PeopleMod | null = null;

/** What the loop should do with these settings and who wants it. */
function features(st: CameraSettings, px: CameraPlus) {
  // A guided lesson's camera step counts as using the camera (Companion lessons, lessons/run.ts).
  const page = wants.has("page") || wants.has("lesson") || wants.has("practice") || wants.has("doctor");
  // A call with CRT Bot sees you and mirrors you while calls are allowed.
  const call = wants.has("call") && allowed(st, "calls", false);
  // The camera calibration window counts as a game (full speed, every model it needs) even with games off.
  const game = (allowed(st, "games", false) ? wants.get("game") : undefined) ?? wants.get("calibrate");
  const use = (f: Feature) => allowed(st, f, true) || ((page || call) && allowed(st, f, false));
  const presenceOn = allowed(st, "presence", true) || (page && allowed(st, "presence", false)) || call || !!game?.presence;
  // The gesture manager's Try-it test watches hands even with Gestures off (it runs nothing).
  const gesturesOn = allowed(st, "gestures", true) || (page && allowed(st, "gestures", false)) || call || wants.has("try");
  const expressions = use("expressions");
  // Gap 4: noticing a held-up object can watch whenever Omnex runs on its own, or while Sees you runs.
  const heldOn = st.noticeHeld && (allowed(st, "showAsk", true) || (presenceOn && allowed(st, "showAsk", false)));
  const poseUses = (px.posture || px.stretch || px.awayBack || px.danceAlong) && allowed(st, "presence", true);
  const pose = px.poseRun !== "off" && (!!game?.pose || !!wants.get("lesson")?.pose || poseUses || (px.poseRun === "always" && (presenceOn || gesturesOn)));
  // Mouse mode and its corner calibration ask for hands and / or the face mesh; the people setting needs faces.
  // Hands on screen steers like the finger mouse.
  const mz = [wants.get("mouse"), wants.get("mouseCal"), wants.get("handscreen")].filter((n): n is Needs => !!n);
  const mouse = mz.length > 0;
  // Face recognition's setup and its "Test now" look for faces too.
  const faces = wants.has("faceSetup") || (!game && !!peopleMod?.facesNeeded() && (gesturesOn || mouse));
  return { presence: presenceOn, gestures: gesturesOn, expressions, held: heldOn, mesh: expressions || !!game?.mesh || mz.some((n) => n.mesh), hands: gesturesOn || heldOn || !!game?.hands || mz.some((n) => n.hands), pose, game: !!game, gameHands: !!game?.hands, call, page, mouse, faces };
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
  // Hands on screen: as fast as a check allows, up to the camera's frame rate.
  if (hsOn() && !f.game) return handRate(trackSettings(), tickMs, vb, Math.min(camFps(), hsFpsCap()));
  // Hand games and drawing: the tracking speed setting; other games keep their camera speed setting.
  if (f.game && f.gameHands) return handRate(trackSettings(), tickMs, vb, camFps());
  if (f.game) return px.gameSpeed === "full" ? 15 : px.gameSpeed === "balanced" ? 8 : 4;
  // Mouse mode steers a cursor: the tracking speed (auto up to 30 checks a second).
  if (f.mouse) return handRate(trackSettings(), tickMs, vb, camFps());
  // Calibration limits fix 3: gestures keep a few checks a second while voice is busy.
  const r = visionRate(st, { gestures: f.gestures, voiceBusy: vb, pageOpen: f.page || f.call, busyGestures: tune("cam.gestures.busyRate") });
  // Part 6: an air drawing under way gets the tracking speed (at most 20), except while voice is busy.
  if (airDrawing() && !(st.gpu === "voice" && vb)) return Math.max(r, Math.min(20, handRate(trackSettings(), tickMs, false)));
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
    // Voice still wins while you talk: in a game and with hands on screen the check is cached for a moment.
    const hsNow = hsOn() && !f.game;
    let vb = false;
    if (st.gpu === "voice") {
      const fast = f.game || hsNow;
      if (!fast) vb = await voiceBusy().catch(() => false);
      else if (Date.now() - talkCache.at > 300) talkCache = { at: Date.now(), v: await voiceBusy().catch(() => false) };
      if (fast) vb = talkCache.v;
    }
    const t0 = performance.now();
    setRate(rateFor(st, px, f, vb));
    const d = st.gpu === "camera" || (f.game && px.gameSpeed === "full") ? "GPU" : "CPU";
    const vision = await import("./vision");
    const t = Date.now();
    // Hands on screen: the hand model on a small copy each check, faces once a second.
    const plan = hsPlan({ hs: hsNow, voiceBusy: vb, now: t, lastFaceAt });
    const src = plan?.small ? smallFrame(video) : video;
    const [sw, sh] = srcSize(src);
    const faceNow = !plan || plan.faces;
    if ((f.faces || f.presence) && faceNow) {
      const fd = await vision.faceDetector(d);
      live.faces = vision.facesFrom(fd.detectForVideo(src, performance.now()), sw, sh);
      lastFaceAt = t;
    }
    // Where a double-check may go: during a call the call's own setting counts.
    const featOf = (feat: Feature): Feature => (f.call ? "calls" : feat);
    const where = (feat: Feature) => st.where[featOf(feat)];
    if (f.faces && !f.presence) {
      // Only for the people setting (who the main user is, a guest): no greeting, no looking.
    } else if (f.presence && faceNow) {
      const ev = presence.update(live.faces, t);
      live.present = presence.present;
      const m = mainFace(live.faces);
      // Memory of you: sitting down and leaving shape the routine (memory/learn.ts), before the greeting reads it.
      for (const e of ev) memNote({ kind: "presence", ev: e, at: t });
      if (presence.greetNow && st.greet && !f.game) {
        // Face recognition greets only people you set up (by name when that's on).
        const v = video;
        const fs = live.faces;
        void (peopleMod ? peopleMod.greetWho(v, fs) : Promise.resolve({ ok: true, name: "" })).then((w) => w.ok && void actions().then((a) => a.greet(w.name)));
      }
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
        void emit(CAMERA_SEE_EVENT, { look: lookAt(m), tilt: 0, yaw: live.head?.yaw ?? null }).catch(() => {});
      } else if (!m && lookSent) {
        lookSent = false;
        void emit(CAMERA_SEE_EVENT, { look: null, tilt: 0 }).catch(() => {});
      }
    } else if (!f.presence) live.faces = [];
    if (f.hands) {
      const seeing = await import("./track/seeing");
      const { handDelegate } = await import("./track/scene");
      // Hands on screen: the graphics card unless voice is busy now (or GPU hands are off).
      const dh = plan ? (plan.gpuHands && tune("track.gpuHands") ? "GPU" : d) : handDelegate({ handGame: f.game && f.gameHands, gpuOk: true, voiceFirst: st.gpu === "voice", voiceBusy: vb, base: d, tuneGpu: tune("track.gpuHands") });
      // Fix 3: everyday gestures get the hand-sign model and the zoomed re-check too, when the processor has time.
      const ex = plan ? { recheck: false, signModel: false } : (await import("./track/scene")).everydayExtras({ game: f.game, gestures: f.gestures, voiceBusy: vb, on: tune("track.everyday.boost"), tickMs, budgetMs: tune("track.everyday.budgetMs"), signModel: trackSettings().signModel });
      const useGestures = !plan && ((f.game && f.gameHands) || ex.signModel) && trackSettings().signModel && !gestureFailed;
      let raw: ReturnType<typeof vision.rawHands> | null = null;
      if (useGestures) {
        try {
          const gr = await vision.gestureRecognizer(dh);
          raw = vision.rawHands(gr.recognizeForVideo(video, performance.now()) as Parameters<typeof vision.rawHands>[0]);
          live.handModel = "gestures";
        } catch {
          gestureFailed = true;
        }
      }
      if (!raw) {
        const hl = await vision.handLandmarker(dh);
        raw = vision.rawHands(hl.detectForVideo(src, performance.now()) as Parameters<typeof vision.rawHands>[0]);
        live.handModel = "hands";
      }
      const aspect = video.videoWidth / Math.max(1, video.videoHeight);
      tracker.aspect = aspect;
      setAspect(aspect);
      if (f.game && f.gameHands) raw = await seeing.recheck(raw, video, aspect, dh, live.signConf || 1);
      else if (ex.recheck) raw = await seeing.recheck(raw, video, aspect, dh, live.signConf || 1, true);
      live.hands = tracker.update(raw, t);
      // More than one person: outside games only the main user's hands count (by the people setting).
      if (!f.game && peopleMod) live.hands = peopleMod.peopleStep(live.hands, live.faces, video, t) as Hand[];
      live.hand = live.hands[0] ?? null;
      live.pose = live.hand ? handPose(live.hand) : null;
      ring.push(t, live.hand, aspect);
      const hs = steps.hands(live.hands, t);
      live.signs = hs.signs;
      live.count = hs.count;
      const cur = steps.sign.current();
      live.sign = cur.sign;
      live.signSince = cur.since;
      const main = live.hand as Hand | null;
      const rd = main ? readHand(main) : null;
      live.signConf = rd ? rd.conf : 0;
      live.countConf = rd ? rd.countConf : 0;
      if (main) {
        live.trail.push({ x: main[8].x, y: main[8].y });
        if (live.trail.length > 30) live.trail.shift();
      } else if (live.trail.length) live.trail = [];
      noteCheck(rd ? rd.conf : null, live.fps);
      const hb = main ? { x: Math.min(...main.map((q) => q.x)), y: Math.min(...main.map((q) => q.y)), w: Math.max(...main.map((q) => q.x)) - Math.min(...main.map((q) => q.x)), h: Math.max(...main.map((q) => q.y)) - Math.min(...main.map((q) => q.y)) } : null;
      void seeing.checkScene(video, live.faceBox, main ? Math.hypot((main[9].x - main[0].x) * aspect, main[9].y - main[0].y) : null, t, hb);
      live.scene = seeing.sceneNow();
      if (rd && main && !plan) seeing.afterRead({ rd, hand: main, sign: live.sign, signSince: live.signSince, body: live.body, now: t, game: f.game, talking: vb, video, feature: "gestures" });
      if (!plan && rd && main && isHard(rd, tune("track.hard.margin"), !!main.predicted) && (f.game || f.gestures)) {
        const v = video;
        void import("./track/aiHelp").then((m) => m.noteHard(v, rd.f, f.game ? "games" : "gestures")).catch(() => {});
      }
      // Everyday signs that clearly worked: still held a second after they fired, and very sure.
      if (hs.fired && !f.game && !plan) firedSign = { sign: hs.fired, at: t, done: false };
      if (firedSign && !firedSign.done && rd && t - firedSign.at >= 1000) {
        firedSign.done = true;
        if (cur.sign === firedSign.sign && rd.conf >= 0.9 && rd.margin >= 0.6) learnHand(firedSign.sign, null, rd.f, "sign");
      }
      gestures.sensitivity = st.sensitivity;
      // Part 6: off gestures don't fire and each has its own sensitivity, except in games (they ignore the gesture
      // manager) and during Try-it (it shows every gesture it sees).
      const gc = gcfg;
      const trying = tryOn();
      gestures.allow = f.game || trying ? () => true : (x) => itemOf(gc, x).on && !itemOf(gc, x).hidden;
      gestures.sensOf = f.game ? () => st.sensitivity : (x) => gestureSens(gc, x, st.sensitivity);
      seeing.setCustomHolds(f.game ? null : (id) => customHoldMs(gc, customKey(id)));
      // Part 6: air-drawn shapes outside games, only while a hand is in view (or a drawing is finishing).
      let airBusy = false;
      if (airWatch(gc, DRAW_IDS, { gestures: f.gestures, game: f.game, trying, mouse: !!mouseMod?.mouseOn() || hsOn() }) && (main || airDrawing())) {
        airMod ??= await import("./track/airStroke");
        const ts = trackSettings();
        air ??= new airMod.AirStroke(ts.pen, penParams(), { ...airMod.DEFAULT_AIR, armMs: tune("track.air.armMs"), minLen: tune("track.air.minLen"), doneMs: ts.doneMs, floor: Math.min(airMod.DEFAULT_AIR.floor, tune("track.air.minScore")) });
        const o = air.frame(main, t);
        live.air = o.state;
        airBusy = air.busy(t);
        if (o.shape) {
          emitCam({ kind: "draw", id: o.shape.name, level: o.shape.score, at: t });
          // A very clear everyday drawing teaches the recognizer your style (with "learn from everyday signs").
          if (!trying && o.shape.score >= 0.8 && o.shape.margin >= 0.25) learnStroke(o.shape.name, o.shape.strokes, o.shape.raw, "auto");
        }
      } else if (air && air.state !== "idle") {
        air.reset();
        live.air = "idle";
      }
      live.airBusy = airBusy;
      // Hands on screen has the hands: swipes, palms and points wait.
      const g0 = f.gestures ? gestures.update(airBusy || hsOn() ? null : live.hand, t) : null;
      // Gesture doctor: the rules OR your personal model (never fewer gestures than the rules alone).
      const doc = docMod && f.gestures && !f.game && !airBusy && !hsOn() ? docMod : null;
      const g = doc ? doc.doctorStep({ hand: live.hand, now: t, aspect, fired: g0, conf: rd ? rd.conf : 0, trying }) : g0;
      live.doctor = doc ? doc.doctorLive(t) : null;
      // A hand gesture won: a drawing that hadn't moved yet (the held point of "point left") is dropped.
      if (g && air && !f.game) air.cancel(t);
      if (g) {
        live.gesture = { g, at: t };
        emitCam({ kind: "gesture", id: g, at: t });
        if (!f.game) void actions().then((a) => a.gesture(g, st, px, gc));
      }
      // A hand held still in no clear shape for 1.5 s: a cloud model may say which gesture it is.
      const vague = f.gestures && !f.game && !plan && live.pose === "other" && !airBusy;
      unsureHand = vague ? (unsureHand < 0 ? t : unsureHand) : -1;
      if (vague && !trying && t - unsureHand > 1500) {
        unsureHand = t + 30000;
        void cloud().then((c) => c.checkGesture(video, where("gestures"), featOf("gestures"))).then((cg) => cg && void actions().then((a) => a.gesture(cg, st, px, gcfg)));
      }
      if (f.held && !f.game && !plan && held.update(live.hand, t)) {
        live.held = t;
        void actions().then((a) => a.noticedHeld());
      }
    } else {
      live.hand = null;
      live.hands = [];
      live.pose = null;
      live.signs = [];
      live.count = null;
      live.sign = null;
      live.trail = [];
      live.handModel = "";
      live.airBusy = false;
      live.doctor = null;
      if (air?.state !== "idle") air?.reset();
    }
    if (f.mesh && !plan) {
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
      live.nose = noseOf((r as { faceLandmarks?: P3[][] }).faceLandmarks);
      // Advanced calibration: natural moments ("Were you smiling just now?"), within the question cap.
      if (!f.game && o.top) void import("./track/seeing").then((m) => m.faceMoment(o.top, o.scores, (e) => faceNeed(e as Expr, px.faceSens), t, vb));
    } else {
      live.scores = null;
      live.head = null;
      live.top = null;
      live.nose = null;
    }
    if (f.pose && !plan) {
      const pid = poseModelFor(px.poseModel, typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4, slowPose);
      const pl = await vision.poseLandmarker(d, pid);
      const r = pl.detectForVideo(video, performance.now());
      live.body = (r.landmarks?.[0] as PoseP[] | undefined) ?? null;
      steps.pose(live.body, t, f.game);
    } else live.body = null;
    if (f.hands) hsAct?.loopStep({ hands: live.hands, aspect: video.videoWidth / Math.max(1, video.videoHeight), now: t, game: f.game, gesturesOn: f.gestures, blocked: !!peopleMod?.blocked(t), mouseOn: !!mouseMod?.mouseOn() });
    // The hands-free mouse: the hold gesture that turns it on or off, and the cursor while it's on (not with hands on
    // screen: it has the hands).
    if (mouseMod && (f.hands || f.mesh) && !hsOn())
      mouseMod.mouseTick({ hand: live.hand, pose: live.pose, nose: live.nose, eyes: live.scores?.eyes ?? null, mouth: live.scores?.mouthOpen ?? null, game: f.game, blocked: !!peopleMod?.blocked(t), gesturesOn: f.gestures, now: t });
    live.error = "";
    const took = performance.now() - t0;
    tickMs = tickMs ? tickMs * 0.9 + took * 0.1 : took;
    // Fix 11: a full or heavy body model that makes a check take over a quarter second steps down to lite.
    if (f.pose && px.poseModel !== "lite" && tickMs > 250) slowPose = true;
    const nowMs = performance.now();
    doneTicks.push(nowMs);
    doneTicks = doneTicks.filter((x) => nowMs - x <= 1000);
    live.fps = doneTicks.length;
  } catch (e) {
    live.error = e instanceof Error ? e.message : String(e);
    pauseUntil = Date.now() + (await errorPause(live.error));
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
  live.sign = null;
  live.trail = [];
  live.doctor = null;
  ring.clear();
  tracker.reset();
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
  gcfg = decodeGestures(raw, SIGN_IDS);
  // The mouse controller and the people rules (small; loaded once and kept).
  [mouseMod, peopleMod] = await Promise.all([mouseMod ?? import("./mouse/control"), peopleMod ?? import("./people/peopleRun")]);
  mouseMod.applyMouse(raw);
  peopleMod.applyPeople(raw);
  hsAct ??= await import("./handscreen/activate");
  hsAct.applyWatch(raw);
  setTrackSettings(decodeTrack(raw));
  tracker.setParams(trackParams());
  steps.setHolds(trackSettings().voteMs, tune("track.count.holdMs"));
  gestureFailed = false;
  pauseUntil = 0;
  const f = features(s, plus);
  gestures = new GestureTracker(s.sensitivity);
  gestures.poseFn = learnedPose;
  gLearned = tune("track.gestures.learned") ? decodeLearned((raw as Record<string, string | undefined>)[cameraKey("gestureLearn")]) : NO_LEARNED;
  gestures.learned = gLearned;
  // Gesture doctor: your adapted thresholds on top of calibration's, and your personal model.
  docMod ??= await import("./doctor/run");
  docMod.applyDoctor(gestures, gLearned, s.sensitivity);
  slowPose = false;
  air = null;
  live.air = "";
  live.airBusy = false;
  steps.setSensitivity(plus.faceSens, plus.headSens);
  if ((f.presence || f.gestures || f.mesh || f.hands || f.pose || f.faces) && wants.size && !forcedOff()) {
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
export const loopSettings = () => (s && plus ? { s, plus, g: gcfg, f: features(s, plus) } : null);

// Force off: tracking stops at once and nobody wants the loop until the settings are applied again.
if (typeof window !== "undefined")
  window.addEventListener(FORCE_OFF_EVENT, () => {
    wants.clear();
    stopVideo();
    steps = new Steps(plus?.faceSens ?? 0.25);
    if (plus) steps.setSensitivity(plus.faceSens, plus.headSens);
  });

/** `who` wants the loop ("background", "page", "call", "game" with what it needs) or no longer does. */
export async function want(who: string, on: boolean, needs: Needs = {}): Promise<void> {
  if (on) wants.set(who, needs);
  else wants.delete(who);
  await applyLoop();
}
