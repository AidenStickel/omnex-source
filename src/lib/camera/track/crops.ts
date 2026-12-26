// Advanced calibration, the frames setting (owner's answer 12): with "Points + hand and face pictures", each
// calibration capture also keeps a small cropped picture of the hand or face (JPEG, about 10 KB) with its label, in
// this window's IndexedDB on this PC (never synced), for training better models later and for the AI teacher. The
// default keeps points only and stores nothing here. Delete from the dashboard. Force camera off: nothing new.
// Calibration limits fix 10: the kept hand pictures now train the tracker. Before each self-improve pass, every hand
// picture not read yet is looked at again by the hand model, bigger (like the zoomed re-check), and its shape becomes
// one more calibration example of its label, but only when it clearly fits that label among your examples
// (labelCheck.ts); each picture is read once.
import { forcedOff } from "../stream";
import { learnHand, profile, trackSettings } from "./learn";
import { tune } from "../../companion/tune";
import { features } from "./handFeat";
import { fitsHold } from "./labelCheck";
import { cropLabel } from "./hard";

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
  /** The picture region's width / height before it was squeezed into the square (fix 10). */
  ar?: number;
  /** Already read again and learned from (fix 10). */
  used?: boolean;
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
  await run("readwrite", (s) => s.put({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, t: Date.now(), kind, label, setup, jpeg, ar: h > 0 ? Math.round((w / h) * 1000) / 1000 : 1 } satisfies Crop)).catch(() => {});
}

/** Fix 10: reads kept hand pictures again and learns the ones that clearly fit their label (at most `max` a pass). */
export async function learnFromCrops(max = 40): Promise<{ read: number; learned: number }> {
  const out = { read: 0, learned: 0 };
  if (trackSettings().calFrames !== "crops" || !tune("track.crops.learn") || forcedOff() || typeof document === "undefined") return out;
  const list = (await run<Crop[]>("readonly", (s) => s.getAll() as IDBRequest<Crop[]>).catch(() => [] as Crop[])).filter((c) => c.kind === "hand" && !c.used).slice(0, max);
  if (!list.length) return out;
  const lm = await (await import("../vision")).handImageLandmarker("CPU");
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  for (const cr of list) {
    const want = cropLabel(cr.label);
    try {
      if (g && want) {
        const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${cr.jpeg}`)).blob());
        g.drawImage(img, 0, 0, 256, 256);
        const r = lm.detect(c) as { landmarks?: { x: number; y: number; z?: number }[][]; worldLandmarks?: { x: number; y: number; z?: number }[][] };
        const pts = r.landmarks?.[0];
        out.read++;
        if (pts && pts.length >= 21) {
          const f = features(pts, r.worldLandmarks?.[0] ?? null, cr.ar || 1);
          const p = profile();
          if (fitsHold(f, want.sign, want.count, p.signs.filter((e) => e.l !== "other"), p.counts) === true) {
            // Kept because it fits, so it isn't a fair live check of the reader.
            learnHand(want.sign, want.count, f, "cal", "crop", false);
            out.learned++;
          }
        }
      }
    } catch {
      // a broken picture: marked read below so it isn't tried again
    }
    await run("readwrite", (s) => s.put({ ...cr, used: true })).catch(() => {});
  }
  return out;
}

export const cropCount = () => run("readonly", (s) => s.count()).catch(() => 0);
export const dropCrops = () => run("readwrite", (s) => s.clear()).catch(() => {});
