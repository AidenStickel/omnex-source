// Camera: small helpers of the vision loop (loop.ts): the picture copy the hand model gets while hands on screen
// runs (handscreen/speed.ts), the camera's real frame rate, the learned hand reader for background gestures, the
// face mesh's nose tip for the head mouse, and whether voice is busy (GPU priority).
import { handSign } from "./signs";
import { camCap, smallSize } from "./handscreen/speed";
import { tune } from "../companion/tune";
import type { HandPose, P3 } from "./gestures";

/** The small copy of the picture the hand model gets while hands on screen runs. */
let small: OffscreenCanvas | null = null;
let smallCtx: OffscreenCanvasRenderingContext2D | null = null;
export function smallFrame(v: HTMLVideoElement): HTMLVideoElement | OffscreenCanvas {
  const sz = smallSize(v.videoWidth, v.videoHeight, tune("track.hands.frameW"));
  if (!sz || typeof OffscreenCanvas === "undefined") return v;
  if (!small || small.width !== sz.w || small.height !== sz.h) {
    small = new OffscreenCanvas(sz.w, sz.h);
    smallCtx = small.getContext("2d", { alpha: false, desynchronized: true });
  }
  if (!smallCtx) return v;
  smallCtx.drawImage(v, 0, 0, sz.w, sz.h);
  return small;
}

/** A picture's size in pixels (the face detector's boxes come back in them). */
export const srcSize = (x: HTMLVideoElement | OffscreenCanvas): [number, number] => (x instanceof HTMLVideoElement ? [x.videoWidth, x.videoHeight] : [x.width, x.height]);

/** The camera's real frame rate as a cap on checks a second (checks beyond it only look at the same picture again). */
export const camFpsOf = (video: HTMLVideoElement | null) => camCap((video?.srcObject as MediaStream | null)?.getVideoTracks?.()[0]?.getSettings?.().frameRate);

/** Part 4: the background gestures read the hand with the learned reader (an open palm still has to point up). */
export function learnedPose(h: P3[]): HandPose {
  const sg = handSign(h);
  if (sg === "palm") return h[12].y < h[0].y ? "palm" : "other";
  return sg === "thumbsUp" || sg === "thumbsDown" || sg === "point" || sg === "fist" ? sg : "other";
}

/** The biggest face's nose tip (face mesh point 1), or null. */
export function noseOf(marks: P3[][] | undefined): P3 | null {
  let best: P3[] | null = null;
  let size = 0;
  for (const m of marks ?? []) {
    if (m.length < 2) continue;
    const xs = m.map((p) => p.x);
    const w = Math.max(...xs) - Math.min(...xs);
    if (w > size) (size = w), (best = m);
  }
  return best ? best[1] : null;
}

/** Voice is busy now: Omnex speaking, or hearing, working on or answering a command. */
export const voiceBusy = async () => {
  const [{ isSpeaking }, { voiceController }] = await Promise.all([import("../voice/v3/speechMeter"), import("../../components/VoiceControl")]);
  const p = voiceController().ui.phase;
  return isSpeaking() || p === "command" || p === "working" || p === "speaking";
};
