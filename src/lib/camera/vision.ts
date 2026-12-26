// Camera: the local vision models in the window (MediaPipe Tasks in WebAssembly, shipped with Omnex; the model
// files download once through Omnex, see src-tauri/src/camera/models.rs). Offline after the first download,
// nothing leaves the PC. "Voice first" runs them on the processor so the graphics card stays free for voice;
// "camera first" uses the graphics card (WebGL) and falls back to the processor if that fails.
import { invoke } from "@tauri-apps/api/core";
import { FaceDetector, FaceLandmarker, HandLandmarker, PoseLandmarker, type WasmFileset } from "@mediapipe/tasks-vision";
import loaderUrl from "@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import binaryUrl from "@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import type { Face } from "./presence";
import type { P3 } from "./gestures";

const FILESET: WasmFileset = { wasmLoaderPath: loaderUrl, wasmBinaryPath: binaryUrl };
type Delegate = "CPU" | "GPU";
type ModelId = "face" | "hands" | "faceMesh" | "pose";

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

export const handLandmarker = (d: Delegate) =>
  cached(`hands:${d}`, async () => {
    const buf = await modelBytes("hands");
    return withFallback((delegate) => HandLandmarker.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", numHands: 2, minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.5 }), d);
  });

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

/** Part 3: the body (pose landmarker lite, a separate ~5.8 MB download, loaded only when a game or a pose use needs it). */
export const poseLandmarker = (d: Delegate) =>
  cached(`pose:${d}`, async () => {
    const buf = await modelBytes("pose");
    return withFallback((delegate) => PoseLandmarker.createFromOptions(FILESET, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: "VIDEO", numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5 }), d);
  });

/** Every model, loaded (used by the Camera page's "Get the vision models" button). */
export async function warmUp(d: Delegate, expressions: boolean, pose = false) {
  await faceDetector(d);
  await handLandmarker(d);
  if (expressions) await faceLandmarker(d);
  if (pose) await poseLandmarker(d);
}
