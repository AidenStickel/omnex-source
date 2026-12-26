// Camera: the phone as the PC's camera (row 9 of docs/superpowers/specs/2026-12-26-camera-companion-next.md). The
// phone posts JPEG pictures over the private live link (src-tauri/src/camera/phone_cam.rs keeps the newest one in
// memory); this asks for each new one (phone_cam_frame, which also keeps the PC "wanting" pictures), draws it on a
// canvas, and hands out the canvas's stream. So tracking, gestures, games, calibration, photos and recordings read
// the phone's camera exactly like a webcam (stream.ts calls openPhoneStream when Camera source is "Phone camera").
// Stopping the stream (camera off, Force camera off) stops asking, and the phone is told to stop within 4 s.
// Loaded only when the phone is the source. Pure parts: tests/ui/phoneCompanion.test.mjs.
import { invoke } from "@tauri-apps/api/core";

export interface PhoneCamInfo {
  want: boolean;
  connected: boolean;
  fps: number;
  lastAt: number;
  seq: number;
  device: string;
  since: number;
}

/** phone_cam_frame's answer: 8 bytes of the picture's number (little-endian), then the JPEG; empty = nothing new. */
export function splitFrame(buf: ArrayBuffer | Uint8Array | null | undefined): { seq: number; jpeg: Uint8Array } | null {
  if (!buf) return null;
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 10) return null;
  let seq = 0;
  for (let i = 7; i >= 0; i--) seq = seq * 256 + b[i];
  const jpeg = b.subarray(8);
  return jpeg[0] === 0xff && jpeg[1] === 0xd8 ? { seq, jpeg } : null;
}

/** How long to wait before asking again: quickly while pictures come, slowly while waiting for the phone. */
export function nextPoll(got: boolean, connected: boolean): number {
  if (got) return 25;
  return connected ? 35 : 400;
}

/** The status line under Camera source (pure). */
export function phoneLine(i: PhoneCamInfo | null, on: boolean): string {
  if (!on) return "Turn the camera on, then open Omnex on your phone: CRT Bot → Use this phone as your PC's camera.";
  if (!i || !i.connected) return "Waiting for your phone. On the phone: Omnex → CRT Bot → Use this phone as your PC's camera.";
  return `Phone camera connected${i.device ? ` (${i.device})` : ""} · ${Math.round(i.fps)} pictures a second.`;
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function waiting(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#111318";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#9aa3b2";
  ctx.font = "20px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Waiting for your phone's camera…", w / 2, h / 2);
}

/** The phone's pictures as a camera stream. */
export async function openPhoneStream(fps = 12): Promise<MediaStream> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof canvas.captureStream !== "function") throw new Error("This window can't show the phone's camera.");
  waiting(ctx, canvas.width, canvas.height);
  const stream = canvas.captureStream(fps);
  const track = stream.getVideoTracks()[0];
  await invoke("phone_cam_want", { on: true });
  let alive = true;
  const stop = () => {
    if (!alive) return;
    alive = false;
    void invoke("phone_cam_want", { on: false }).catch(() => {});
  };
  // stream.ts stops the tracks to turn the camera off: stop asking the phone too.
  const realStop = track.stop.bind(track);
  track.stop = () => {
    stop();
    realStop();
  };
  void (async () => {
    let seq = 0;
    let connected = false;
    let checked = 0;
    while (alive && track.readyState === "live") {
      let got = false;
      try {
        const f = splitFrame(await invoke<ArrayBuffer>("phone_cam_frame", { after: seq }));
        if (f) {
          seq = f.seq;
          const bmp = await createImageBitmap(new Blob([f.jpeg as BlobPart], { type: "image/jpeg" }));
          if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
            canvas.width = bmp.width;
            canvas.height = bmp.height;
          }
          ctx.drawImage(bmp, 0, 0);
          bmp.close();
          got = true;
          connected = true;
        }
      } catch {
        // A broken picture: wait for the next one.
      }
      if (!got && Date.now() - checked > 1500) {
        checked = Date.now();
        const i = await invoke<PhoneCamInfo>("phone_cam_info").catch(() => null);
        connected = !!i?.connected;
        if (!connected) waiting(ctx, canvas.width, canvas.height);
      }
      await sleep(nextPoll(got, connected));
    }
    stop();
  })();
  return stream;
}
