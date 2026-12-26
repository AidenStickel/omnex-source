// Advanced calibration, the frames setting (owner's answer 12): with "Points + hand and face pictures", each
// calibration capture also keeps a small cropped picture of the hand or face (JPEG, about 10 KB) with its label, in
// this window's IndexedDB on this PC (never synced), for training better models later and for the AI teacher. The
// default keeps points only and stores nothing here. Delete from the dashboard. Force camera off: nothing new.
import { forcedOff } from "../stream";
import { trackSettings } from "./learn";

const DB = "omnex-calib-crops";
const STORE = "crops";
const MAX = 2000;

interface Crop {
  id: string;
  t: number;
  kind: "hand" | "face";
  label: string;
  setup: string;
  jpeg: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const req = f(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
  } finally {
    db.close();
  }
}

/** Keeps a crop of the picture around `box` (0..1 of the picture, not mirrored) when the setting allows. */
export async function keepCrop(video: HTMLVideoElement | null, box: { x: number; y: number; w: number; h: number }, kind: Crop["kind"], label: string, setup: string) {
  if (!video || trackSettings().calFrames !== "crops" || forcedOff() || !video.videoWidth) return;
  const n = await run("readonly", (s) => s.count()).catch(() => 0);
  if (n >= MAX) return;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const pad = 0.25;
  const x = Math.max(0, box.x - box.w * pad) * video.videoWidth;
  const y = Math.max(0, box.y - box.h * pad) * video.videoHeight;
  const w = Math.min(1, box.w * (1 + 2 * pad)) * video.videoWidth;
  const h = Math.min(1, box.h * (1 + 2 * pad)) * video.videoHeight;
  c.getContext("2d")?.drawImage(video, x, y, w, h, 0, 0, 128, 128);
  const jpeg = c.toDataURL("image/jpeg", 0.8).split(",")[1] ?? "";
  await run("readwrite", (s) => s.put({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, t: Date.now(), kind, label, setup, jpeg } satisfies Crop)).catch(() => {});
}

export const cropCount = () => run("readonly", (s) => s.count()).catch(() => 0);
export const dropCrops = () => run("readwrite", (s) => s.clear()).catch(() => {});
