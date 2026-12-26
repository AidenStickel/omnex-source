// Camera: one webcam stream shared by every camera feature. Each feature takes it by name and gives it back;
// the camera turns off when nobody uses it, and whenever it's on the companion window shows a camera light and
// the Camera page says who is using it. The camera only runs while Omnex runs (a closed window stops it).
import { emit } from "@tauri-apps/api/event";
import { api } from "../api";
import { cameraError, listCameras, pickCamera, videoConstraints } from "./devices";
import { CAMERA_STATE_EVENT, type CameraState } from "./events";
import { decodeCamera, type CameraSettings } from "./settings";

let stream: MediaStream | null = null;
let opening: Promise<MediaStream> | null = null;
const users = new Set<string>();
const listeners = new Set<(s: CameraState) => void>();
let lastError = "";

export const cameraState = (): CameraState => ({ on: !!stream && stream.getVideoTracks().some((t) => t.readyState === "live"), users: [...users] });
export const cameraLastError = () => lastError;
/** The live stream, if the camera is on (for a preview that should follow a reopened camera). */
export const currentStream = () => stream;

/** Listens for the camera turning on and off (and who uses it). Returns the unsubscribe. */
export function onCameraState(f: (s: CameraState) => void): () => void {
  listeners.add(f);
  f(cameraState());
  return () => void listeners.delete(f);
}

function changed() {
  const s = cameraState();
  listeners.forEach((f) => f(s));
  void emit(CAMERA_STATE_EVENT, s).catch(() => {});
}

export const loadCameraSettings = async (): Promise<CameraSettings> => decodeCamera(await api.settingsAll().catch(() => ({})));

async function open(): Promise<MediaStream> {
  const s = await loadCameraSettings();
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) throw new Error("This window can't use a camera.");
  let deviceId = s.deviceId;
  if (deviceId) {
    // A camera that was unplugged falls back to the first one.
    const cams = await listCameras(md, false).catch(() => []);
    if (cams.length && !cams.some((c) => c.id === deviceId)) deviceId = pickCamera(cams, "");
  }
  try {
    return await md.getUserMedia({ video: videoConstraints({ ...s, deviceId }), audio: false });
  } catch (e) {
    lastError = cameraError(e);
    throw new Error(lastError);
  }
}

/** Takes the camera for `user` ("page", "presence", "record"…), turning it on if needed. */
export async function acquire(user: string): Promise<MediaStream> {
  users.add(user);
  if (stream && stream.getVideoTracks().some((t) => t.readyState === "live")) {
    changed();
    return stream;
  }
  opening ??= open().finally(() => (opening = null));
  try {
    const s = await opening;
    stream = s;
    lastError = "";
    s.getVideoTracks().forEach((t) => (t.onended = () => (stream === s ? ((stream = null), changed()) : undefined)));
    // Everyone gave it back while it was opening.
    if (!users.size) stopNow();
    changed();
    return s;
  } catch (e) {
    users.delete(user);
    changed();
    throw e;
  }
}

function stopNow() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

/** Gives the camera back; it turns off when nobody else uses it. */
export function release(user: string) {
  if (!users.delete(user)) return;
  if (!users.size) stopNow();
  changed();
}

/** The camera or size changed in the settings: reopen it for whoever is using it. */
export async function reopen(): Promise<void> {
  if (!stream) return;
  stopNow();
  const who = [...users];
  users.clear();
  for (const u of who) await acquire(u).catch(() => {});
}

/** Turns the camera off for everyone (the "Camera off" button). */
export function stopAll() {
  users.clear();
  stopNow();
  changed();
}

if (typeof window !== "undefined") window.addEventListener("beforeunload", () => stopNow());
