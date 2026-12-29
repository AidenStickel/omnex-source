// Camera: one picture from the webcam, and saving bytes into the camera folder (src-tauri/src/camera).
import { invoke } from "@tauri-apps/api/core";
import { acquire, release } from "./stream";

/** Draws the video's current picture on a new canvas (at most `maxW` wide). */
export function grab(video: HTMLVideoElement, maxW = 1600): HTMLCanvasElement {
  const k = Math.min(1, maxW / (video.videoWidth || maxW));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round((video.videoWidth || 640) * k));
  c.height = Math.max(1, Math.round((video.videoHeight || 480) * k));
  c.getContext("2d")?.drawImage(video, 0, 0, c.width, c.height);
  return c;
}

/** JPEG as base64 (no "data:" prefix), for the local vision model. */
export const jpegBase64 = (c: HTMLCanvasElement, q = 0.9) => c.toDataURL("image/jpeg", q).split(",")[1] ?? "";

export function canvasBytes(c: HTMLCanvasElement, type = "image/png", q?: number): Promise<Uint8Array> {
  return new Promise((ok, fail) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a)), fail) : fail(new Error("The picture is empty."))), type, q));
}

/** Writes bytes into the camera folder (`append` adds to the end). Returns the file's full path. */
export function saveBytes(name: string, bytes: Uint8Array, append = false): Promise<string> {
  return invoke<string>("camera_write", bytes, { headers: { "x-name": encodeURIComponent(name), "x-append": append ? "1" : "0" } });
}

const waitFrame = (v: HTMLVideoElement) =>
  new Promise<void>((ok) => {
    if (v.readyState >= 2 && v.videoWidth) return ok();
    const done = () => ok();
    v.addEventListener("loadeddata", done, { once: true });
    window.setTimeout(done, 4000);
  });

/** Opens the camera for `user` (if it isn't on), takes one picture after the exposure settles, gives it back. */
export async function snapPicture(user: string, maxW = 1600): Promise<HTMLCanvasElement> {
  const stream = await acquire(user);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.srcObject = stream;
  try {
    await v.play().catch(() => {});
    await waitFrame(v);
    // A camera that just turned on shows a dark first picture.
    await new Promise((r) => window.setTimeout(r, 350));
    return grab(v, maxW);
  } finally {
    v.srcObject = null;
    release(user);
  }
}
