// Camera: the local vision models in the window (MediaPipe Tasks in WebAssembly, shipped with Omnex; the model
// files download once through Omnex, see src-tauri/src/camera/models.rs). Offline after the first download,
// nothing leaves the PC. "Voice first" runs them on the processor so the graphics card stays free for voice;
// "camera first" uses the graphics card (WebGL) and falls back to the processor if that fails.
import { invoke } from "@tauri-apps/api/core";
import { FaceDetector, FaceLandmarker, GestureRecognizer, HandLandmarker, ImageEmbedder, PoseLandmarker, type WasmFileset } from "@mediapipe/tasks-vision";
import loaderUrl from "@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import binaryUrl from "@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import type { Face } from "./presence";
import type { P3 } from "./gestures";
import type { RawHand } from "./track/handTrack";
import { tune } from "../companion/tune";

const FILESET: WasmFileset = { wasmLoaderPath: loaderUrl, wasmBinaryPath: binaryUrl };
type Delegate = "CPU" | "GPU";
type ModelId = "face" | "hands" | "faceMesh" | "pose" | "poseFull" | "poseHeavy" | "gestures" | "embedder";

const bytes = new Map<ModelId, Promise<Uint8Array>>();
/** A model's bytes (Omnex downloads and checks it the first time; the Downloads bar shows it). */
function modelBytes(id: ModelId): Promise<Uint8Array> {
  let p = bytes.get(id);
  if (!p) {
    p = invoke<ArrayBuffer>("camera_model", { id }).then((b) => new Uint8Array(b));
    p.catch(() => bytes.delete(id));
    bytes.set(id, p);
  }
  return p;
}

async function withFallback<T>(make: (d: Delegate) => Promise<T>, want: Delegate): Promise<T> {
  try {
    return await make(want);
  } catch (e) {
    if (want === "CPU") throw e;
    return make("CPU");
  }
}

const cache = new Map<string, Promise<unknown>>();

/** Forget (and close) every loaded model so the next check builds fresh ones. */
export function resetModels() {
  for (const p of cache.values()) void p.then((m) => (m as { close?: () => void } | null)?.close?.(), () => {});
  cache.clear();
}
function cached<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = make();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

export const faceDetector = (d: Delegate) =>
  cached(`face:${d}`, async () => {
    const buf = await modelBytes("face");
    return withFallback((delegate) => FaceDetector.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", minDetectionConfidence: 0.5 }), d);
  });

/** Part 4: the confidences come from Tune everything (Camera tracking); the hand model is already MediaPipe's full one
 *  (hand_landmarks_detector 5.5 MB inside hand_landmarker.task), so detail comes from tuning, not a bigger file. */
const handConf = () => ({ minHandDetectionConfidence: tune("track.model.minHand"), minHandPresenceConfidence: tune("track.model.minTrack"), minTrackingConfidence: tune("track.model.minTrack") });

export const handLandmarker = (d: Delegate) =>
  cached(`hands:${d}`, async () => {
    const buf = await modelBytes("hands");
    return withFallback((delegate) => HandLandmarker.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", numHands: 2, ...handConf() }), d);
  });

/** Part 4b: the same hand model in picture mode for the zoomed re-check of each hand (track/seeing.ts). */
export const handImageLandmarker = (d: Delegate) =>
  cached(`handsImg:${d}`, async () => {
    const buf = await modelBytes("hands");
    return withFallback((delegate) => HandLandmarker.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "IMAGE", numHands: 1, minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3 }), d);
  });

/** Part 4b: the scene check lowers (or restores) how sure the hand models must be to find a hand. */
export async function setHandDetect(minHand: number) {
  for (const [k, p] of cache) {
    if (!k.startsWith("hands:") && !k.startsWith("gestures:")) continue;
    const m = (await p.catch(() => null)) as { setOptions?: (o: object) => Promise<void> } | null;
    await m?.setOptions?.({ minHandDetectionConfidence: minHand }).catch(() => {});
  }
}

/** Part 4: MediaPipe's gesture recognizer (the same full hand model plus a small hand-sign classifier, an 8.4 MB
 *  download, once). Used in hand games and calibration instead of the hand landmarker, when the setting allows. */
export const gestureRecognizer = (d: Delegate) =>
  cached(`gestures:${d}`, async () => {
    const buf = await modelBytes("gestures");
    return withFallback((delegate) => GestureRecognizer.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", numHands: 2, ...handConf() }), d);
  });

type Cat = { categoryName: string; score: number };
/** Every hand in one answer from either model, with its world points, left / right, confidence and (gesture model)
 *  its hand sign. The hand tracker (track/handTrack.ts) keeps them in order. */
export function rawHands(r: { landmarks?: P3[][]; worldLandmarks?: P3[][]; handedness?: Cat[][]; handednesses?: Cat[][]; gestures?: Cat[][] }): RawHand[] {
  const side = r.handedness ?? r.handednesses ?? [];
  return (r.landmarks ?? []).map((pts, i) => {
    const h = side[i]?.[0];
    const g = r.gestures?.[i]?.[0];
    return { pts, world: r.worldLandmarks?.[i] ?? null, score: h?.score ?? 1, side: h?.categoryName, gesture: g && g.categoryName !== "None" ? { name: g.categoryName, score: g.score } : null };
  }).filter((h) => h.pts.length >= 21);
}

export const faceLandmarker = (d: Delegate) =>
  cached(`mesh:${d}`, async () => {
    const buf = await modelBytes("faceMesh");
    return withFallback((delegate) => FaceLandmarker.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", numFaces: 2, outputFaceBlendshapes: true }), d);
  });

/** Faces from the detector, in 0..1 of the picture (keypoints: right eye, left eye, nose, mouth, ears). */
export function facesFrom(r: { detections: { boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: { score: number }[]; keypoints: { x: number; y: number }[] }[] }, vw: number, vh: number): Face[] {
  return r.detections
    .filter((d) => d.boundingBox)
    .map((d) => {
      const b = d.boundingBox as { originX: number; originY: number; width: number; height: number };
      const k = d.keypoints ?? [];
      return { x: b.originX / vw, y: b.originY / vh, w: b.width / vw, h: b.height / vh, score: d.categories[0]?.score ?? 0, rightEye: k[0] ? { x: k[0].x, y: k[0].y } : undefined, leftEye: k[1] ? { x: k[1].x, y: k[1].y } : undefined };
    });
}

export const handFrom = (r: { landmarks: P3[][] }): P3[] | null => r.landmarks[0] ?? null;
/** Every hand (up to two), biggest first (the person closest to the camera). */
export const handsFrom = (r: { landmarks: P3[][] }): P3[][] => [...(r.landmarks ?? [])].filter((h) => h.length >= 21).sort((a, b) => span(b) - span(a));
const span = (h: P3[]) => Math.hypot(h[0].x - h[9].x, h[0].y - h[9].y);

/** Part 3: the body (pose landmarker lite, a separate ~5.8 MB download, loaded only when a game or a pose use needs it).
 *  Calibration limits fix 11: the full (9.4 MB) or heavy (30.7 MB) model when the setting picks one (plus.ts
 *  poseModelFor), each downloaded on first use and checked like the others. */
export const poseLandmarker = (d: Delegate, id: "pose" | "poseFull" | "poseHeavy" = "pose") =>
  cached(`${id}:${d}`, async () => {
    const buf = await modelBytes(id);
    return withFallback((delegate) => PoseLandmarker.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5 }), d);
  });

/** Opt-in face recognition (people/faceId.ts): MediaPipe's image embedder on a crop of the face (a ~10.9 MB
 *  download, only when face recognition is set up). Picture mode: it runs about once a second, not every frame. */
export const imageEmbedder = (d: Delegate) =>
  cached(`embed:${d}`, async () => {
    const buf = await modelBytes("embedder");
    return withFallback((delegate) => ImageEmbedder.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "IMAGE", l2Normalize: true }), d);
  });

/** Every model, loaded (used by the Camera page's "Get the vision models" button). */
export async function warmUp(d: Delegate, expressions: boolean, pose = false, signs = false, poseId: "pose" | "poseFull" | "poseHeavy" = "pose") {
  await faceDetector(d);
  await handLandmarker(d);
  if (expressions) await faceLandmarker(d);
  if (pose) await poseLandmarker(d, poseId);
  if (signs) await gestureRecognizer(d);
}
