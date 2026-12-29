// Camera Part 4b in the vision loop: stronger seeing and smart labeling. The scene check (light, distance, angle) with
// tips and automatic adjustment of the hand model; the zoomed re-check of each hand in hand games and calibration (cut
// out, brightened in poor light, looked at again bigger, blended in when it agrees); agreement auto-labels; and
// active learning ("Was that a 3?", only when unsure, within its cap), with the unsure readings it doesn't ask about
// going to the teacher (aiHelp.ts). Force camera off: the loop stops calling this.
import { tune } from "../../companion/tune";
import { chatterAloud } from "../../companion/talk";
import { blendRecheck, cropBox, fromCrop, lumaOf, needsRecheck, regionLuma, sceneCheck, type SceneOut } from "./scene";
import { agreement, answerOf, askFlag, asked, gate, newAskState, type AskSettings, type AskState } from "./active";
import { MODEL_SIGN, type HandRead } from "./brain";
import { COUNT_OF } from "./hard";
import { learnHand, trackSettings } from "./learn";
import type { RawHand } from "./handTrack";
import type { P3 } from "./euro";
import type { Feature } from "../settings";
import { CustomHold, CustomReader } from "./custom";
import { customGestures } from "./smart";
import { signSeeds } from "./seeds";

type Canvas = HTMLCanvasElement | OffscreenCanvas;
const canvas = (w: number, h: number): Canvas => {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
const ctx2d = (c: Canvas) => c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

// ---------- the scene check ----------
let scene: SceneOut | null = null;
let sceneAt = 0;
let small: Canvas | null = null;
let appliedMin = -1;
export const sceneNow = () => scene;

/** Light from a tiny copy of the picture, distance from the hand or face; adjusts the hand model when that changes.
 *  Calibration limits fix 8: the face (else the hand) is compared with the rest of the picture to catch backlight. */
export async function checkScene(video: HTMLVideoElement, face: { x: number; y: number; w: number; h: number } | null, palm: number | null, now: number, hand: { x: number; y: number; w: number; h: number } | null = null) {
  if (!tune("track.scene.on") || now - sceneAt < tune("track.scene.everyS") * 1000) return;
  sceneAt = now;
  small ??= canvas(64, 36);
  const c = ctx2d(small);
  if (!c) return;
  c.drawImage(video, 0, 0, 64, 36);
  const px = c.getImageData(0, 0, 64, 36).data;
  const l = lumaOf(px);
  const box = face ?? hand;
  scene = sceneCheck({ ...l, palm, face, subject: box ? regionLuma(px, 64, 36, box) : null }, tune("track.model.minHand"));
  // Advanced calibration: the setup (camera + light) follows the scene, once the light has settled.
  void (async () => {
    const [stream, loop, sync] = await Promise.all([import("../stream"), import("../loop"), import("./setupSync")]);
    const label = stream.currentStream()?.getVideoTracks()[0]?.label ?? "";
    await sync.noteSetup(scene?.light, loop.loopSettings()?.s.deviceId || label || "default", label.replace(/\s*\(.*\)$/, "").slice(0, 40), Date.now());
  })().catch(() => {});
  if (scene.minHand !== appliedMin) {
    appliedMin = scene.minHand;
    await (await import("../vision")).setHandDetect(scene.minHand).catch(() => {});
  }
}

// ---------- the zoomed re-check ----------
let crop: Canvas | null = null;
let frameNo = 0;

/** Re-checks each hand in a zoomed crop (hand games and calibration) and blends the sharper points in. */
export async function recheck(raw: RawHand[], video: HTMLVideoElement, aspect: number, d: "CPU" | "GPU", conf: number, everyday = false): Promise<RawHand[]> {
  frameNo++;
  if (!tune("track.crop.on") || !raw.length) return raw;
  const px = tune("track.crop.px");
  const vision = await import("../vision");
  const out = [...raw];
  for (let i = 0; i < Math.min(2, raw.length); i++) {
    const pts = raw[i].pts;
    const palm = Math.hypot((pts[9].x - pts[0].x) * aspect, pts[9].y - pts[0].y);
    if (!needsRecheck({ crop: scene?.crop ?? "auto", palm, conf, frame: frameNo, every: tune("track.crop.every"), everyday })) continue;
    const b = cropBox(pts, aspect);
    if (!crop || crop.width !== px) crop = canvas(px, px);
    const c = ctx2d(crop);
    if (!c) return raw;
    c.filter = scene?.light === "dark" ? "brightness(1.7) contrast(1.15)" : scene?.light === "dim" || scene?.light === "backlit" ? "brightness(1.35)" : "none";
    c.drawImage(video, b.x * video.videoWidth, b.y * video.videoHeight, b.w * video.videoWidth, b.h * video.videoHeight, 0, 0, px, px);
    try {
      const lm = await vision.handImageLandmarker(d);
      const r = lm.detect(crop as unknown as HTMLCanvasElement) as { landmarks?: P3[][] };
      const found = r.landmarks?.[0];
      if (found && found.length >= 21) out[i] = { ...raw[i], pts: blendRecheck(pts, fromCrop(found, b), aspect) };
    } catch {
      return raw;
    }
  }
  return out;
}

// ---------- custom gestures ("Teach a new gesture") ----------
let custom: { reader: CustomReader; n: number } | null = null;
const customHold = new CustomHold();
/** A custom hand shape held for a moment fires a sign event ("sign:custom:<id>"), which the sign commands map. */
function customFrame(f: number[], now: number) {
  const list = customGestures();
  if (!list.length) return;
  if (!custom || custom.n !== list.length) custom = { reader: new CustomReader(list, signSeeds()), n: list.length };
  const id = customHold.update(custom.reader.read(f), now);
  if (id) void import("../camEvents").then((c) => c.emitCam({ kind: "sign", id: `custom:${id}`, at: now }));
}
export const resetCustomReader = () => void (custom = null);
/** Part 6: each taught gesture's hold time from its sensitivity (the vision loop passes it in). */
export const setCustomHolds = (f: ((id: string) => number) | null) => void (customHold.holdFor = f);

// ---------- natural moments ("Were you smiling just now?") ----------
let lastFaceAsk = 0;
/** An expression that came on near its bar may be asked about (shares the question cap with the hands). */
export function faceMoment(top: string | null, scores: Record<string, number> | null, need: (e: string) => number, now: number, talking: boolean) {
  const ts = trackSettings();
  if (!ts.learn || !ts.fromFace || !top || !scores || talking) return;
  const v = scores[top];
  if (typeof v !== "number" || Math.abs(v - need(top)) > 0.08 || now - lastFaceAsk < tune("track.ask.gapS") * 3000) return;
  const g = gate(askSt, { label: top, conf: 0.5, margin: 0 }, {}, askSettings(), now);
  if (g !== "ask") return;
  lastFaceAsk = now;
  askSt = asked(askSt, { kind: "face", label: top, f: [], at: now });
  askFlag.pending = askSt.pending;
  const q = askSt.pending?.question ?? "";
  void import("../botKit").then((b) => b.botLine(q, chatterAloud() ? "voice" : "bubble"));
}

// ---------- agreement and questions ----------
let askSt: AskState = newAskState();
const lastAuto = new Map<string, number>();
let autoCount = 0;
let lastWrist: { x: number; y: number; t: number } | null = null;

const askSettings = (): AskSettings => ({ perSession: tune("track.ask.perSession"), gapS: tune("track.ask.gapS"), conf: tune("track.ask.conf"), margin: tune("track.ask.margin") });

/** Is the body's wrist (pose model) where the hand is? Null when the pose model isn't running. */
function wristOk(body: P3[] | null, hand: P3[]): boolean | null {
  if (!body || body.length < 17) return null;
  const w = hand[0];
  return [15, 16].some((i) => body[i] && Math.hypot(body[i].x - w.x, body[i].y - w.y) < 0.12);
}

export interface ReadCtx {
  rd: HandRead;
  hand: P3[] & { predicted?: boolean; gesture?: { name: string; score: number } | null };
  sign: string | null;
  signSince: number;
  body: P3[] | null;
  now: number;
  /** In a game (its unsure readings go to the teacher; no questions mid-game). */
  game: boolean;
  talking: boolean;
  video: HTMLVideoElement | null;
  feature: Feature;
}

/** After each reading of the main hand: an auto-label when every reader agrees, a question when unsure, else maybe
 *  the teacher. */
export function afterRead(c: ReadCtx) {
  const ts = trackSettings();
  if (!ts.learn) return;
  const w = c.hand[0];
  const speed = lastWrist && c.now > lastWrist.t ? Math.hypot(w.x - lastWrist.x, w.y - lastWrist.y) / ((c.now - lastWrist.t) / 1000) : 0;
  lastWrist = { x: w.x, y: w.y, t: c.now };
  const rd = c.rd;
  customFrame(rd.f, c.now);
  const label = agreement(
    { knn: rd.alt?.knn ?? rd.sign, mlp: rd.alt?.net ?? null, model: c.hand.gesture ? (MODEL_SIGN[c.hand.gesture.name] ?? null) : null, held: c.sign, heldMs: c.signSince >= 0 ? c.now - c.signSince : 0, still: speed < 0.25, wristOk: wristOk(c.body, c.hand) },
    tune("track.agree.need"),
  );
  if (label && autoCount < 40 && c.now - (lastAuto.get(label) ?? 0) > tune("track.agree.everyS") * 1000) {
    lastAuto.set(label, c.now);
    autoCount++;
    learnHand(label, COUNT_OF[label] ?? null, rd.f, "auto");
    return;
  }
  const countAsk = rd.sign === "other";
  const reading = countAsk ? { label: String(rd.count), conf: rd.countConf, margin: Math.max(0, rd.countConf - 0.5), predicted: !!c.hand.predicted, speed } : { label: rd.sign, conf: rd.conf, margin: rd.margin, predicted: !!c.hand.predicted, speed };
  const g = gate(askSt, reading, { talking: c.talking, timed: c.game }, askSettings(), c.now);
  if (g === "ask") {
    askSt = asked(askSt, { kind: countAsk ? "count" : "sign", label: reading.label, f: rd.f, at: c.now });
    askFlag.pending = askSt.pending;
    const q = askSt.pending?.question ?? "";
    void import("../botKit").then((b) => b.botLine(q, chatterAloud() ? "voice" : "bubble"));
  } else if (g === "teacher" && ts.aiHelp && c.video) {
    const v = c.video;
    void import("./aiHelp").then((m) => m.noteHard(v, rd.f, c.game ? "games" : c.feature)).catch(() => {});
  }
}

/** Your spoken answer to "Was that a 3?". Returns what to say back, or "" when nothing was asked. */
export function answerAsk(text: string): string {
  const p = askSt.pending;
  if (!p || Date.now() - p.at > 30_000) return "";
  const a = answerOf(text, p);
  if (!a) return "";
  askSt = { ...askSt, pending: null };
  askFlag.pending = null;
  if (p.kind === "face") {
    void import("./learn").then((m) => m.learnFace(p.label, !!a.label, true));
    return a.label ? "Thanks, got it!" : "Got it, my mistake.";
  }
  if (!a.label) return "Okay, I'll forget that one.";
  if (p.kind === "count") learnHand(null, Number(a.label), p.f, "ask");
  else learnHand(a.label, COUNT_OF[a.label] ?? null, p.f, "ask");
  return a.label === p.label ? "Thanks, got it!" : "Thanks, I'll remember that.";
}
