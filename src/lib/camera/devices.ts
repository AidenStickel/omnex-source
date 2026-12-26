// Camera: the webcam picker (like the mic picker in lib/voice/v3/devices.ts). Pure helpers plus the device list;
// tests/ui/camera.test.mjs drives them with a fake mediaDevices.

export interface Cam {
  id: string;
  label: string;
}

export const RESOLUTIONS: [number, number][] = [
  [640, 480],
  [1280, 720],
  [1920, 1080],
];
export const FPS_CHOICES = [15, 24, 30, 60];

type MD = Pick<MediaDevices, "enumerateDevices" | "getUserMedia">;

/** A readable name; cameras show no label until the camera was allowed once. */
export function cameraLabel(d: { label: string }, i: number): string {
  const l = d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();
  return l || `Camera ${i + 1}`;
}

/** The webcams. Labels need permission: when every label is empty, the camera is opened for a moment once. */
export async function listCameras(md: MD | undefined = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined, ask = true): Promise<Cam[]> {
  if (!md?.enumerateDevices) return [];
  let all = (await md.enumerateDevices()).filter((d) => d.kind === "videoinput");
  if (ask && all.length && all.every((d) => !d.label)) {
    const s = await md.getUserMedia({ video: true }).catch(() => null);
    s?.getTracks().forEach((t) => t.stop());
    if (s) all = (await md.enumerateDevices()).filter((d) => d.kind === "videoinput");
  }
  return all.map((d, i) => ({ id: d.deviceId, label: cameraLabel(d, i) }));
}

/** The saved camera when it's still plugged in, else the first one ("" when there is none). */
export function pickCamera(list: Cam[], saved: string): string {
  if (saved && list.some((c) => c.id === saved)) return saved;
  return list[0]?.id ?? "";
}

/** getUserMedia video constraints for the picked camera, size and frame rate (ideal, so any webcam opens). */
export function videoConstraints(s: { deviceId: string; width: number; height: number; fps: number }): MediaTrackConstraints {
  const c: MediaTrackConstraints = { width: { ideal: s.width }, height: { ideal: s.height }, frameRate: { ideal: s.fps } };
  if (s.deviceId) c.deviceId = { exact: s.deviceId };
  return c;
}

/** "1280 × 720 at 30 fps" from what the camera actually gives. */
export function sizeLine(t: { width?: number; height?: number; frameRate?: number } | null): string {
  if (!t?.width || !t.height) return "";
  return `${t.width} × ${t.height}${t.frameRate ? ` at ${Math.round(t.frameRate)} fps` : ""}`;
}

/** A plain reason when the camera can't open. */
export function cameraError(e: unknown): string {
  const n = (e as { name?: string })?.name ?? "";
  if (n === "NotAllowedError" || n === "SecurityError") return "Omnex isn't allowed to use the camera. Allow it in Windows Settings → Privacy → Camera, then try again.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No webcam found. Plug one in or pick another camera.";
  if (n === "NotReadableError" || n === "AbortError") return "The webcam is busy in another app. Close it there and try again.";
  return `The camera didn't open: ${(e as Error)?.message ?? String(e)}`;
}
