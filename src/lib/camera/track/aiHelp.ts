// Camera Part 4: the AI helper for hard cases. When a hand reading nearly ties between two signs, a small picture is
// kept (IndexedDB in this window, on this PC, never synced) with the hand's shape numbers. Later (after a game, or
// with the nightly retune) the local vision model is asked which sign it was; a cloud model only where that
// feature's setting allows it (games always stay local). The answer becomes an example; the picture is deleted
// right after, unless storage keeps frames for 7 days. Force camera off: nothing new is kept.
import { invoke } from "@tauri-apps/api/core";
import { tune } from "../../companion/tune";
import { grab, jpegBase64 } from "../frame";
import { forcedOff, loadCameraSettings } from "../stream";
import { lookRoute } from "../cloudGate";
import type { Feature } from "../settings";
import { COUNT_OF, framesToDrop, HARD_QUESTION, signFromAnswer, type FrameMeta } from "./hard";
import { learnHand, trackSettings } from "./learn";

interface Frame extends FrameMeta {
  feature: Feature;
  f: number[];
  jpeg: string;
}

const DB = "omnex-tracking";
const STORE = "frames";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
  } finally {
    db.close();
  }
}

const all = () => tx<Frame[]>("readonly", (s) => s.getAll() as IDBRequest<Frame[]>).catch(() => [] as Frame[]);
const put = (f: Frame) => tx("readwrite", (s) => s.put(f)).catch(() => {});
const del = (id: string) => tx("readwrite", (s) => s.delete(id)).catch(() => {});

/** Frames waiting and kept (the health panel shows them). */
export async function frameCounts(): Promise<{ waiting: number; kept: number }> {
  const list = await all();
  return { waiting: list.filter((f) => !f.labeled).length, kept: list.filter((f) => f.labeled).length };
}

let lastHard = 0;
/** A hard reading: keep a small picture of it for the AI helper (rate-limited, at most 20 waiting). */
export async function noteHard(video: HTMLVideoElement | null, f: number[], feature: Feature) {
  const ts = trackSettings();
  const now = Date.now();
  if (!video || !ts.learn || !ts.aiHelp || forcedOff() || now - lastHard < tune("track.hard.everyS") * 1000) return;
  lastHard = now;
  const list = await all();
  if (list.filter((x) => !x.labeled).length >= 20) return;
  await put({ id: `${now}-${Math.random().toString(36).slice(2, 7)}`, t: now, labeled: false, feature, f, jpeg: jpegBase64(grab(video, 480), 0.8) });
}

type Look = { answer: string; model: string; ms: number };

/** Asks the local model (and a cloud one only where the feature allows it) which sign each waiting picture shows. */
export async function labelPending(max = 8): Promise<number> {
  const ts = trackSettings();
  const list = await all();
  const now = Date.now();
  for (const id of framesToDrop(list, now, ts.keep)) await del(id);
  if (!ts.learn || !ts.aiHelp) {
    // The helper is off: nothing waits for it.
    for (const f of list.filter((x) => !x.labeled)) await del(f.id);
    return 0;
  }
  const s = await loadCameraSettings();
  let done = 0;
  for (const fr of list.filter((x) => !x.labeled && now - x.t <= 7 * 86400_000).slice(0, max)) {
    const where = fr.feature === "games" ? "local" : s.where[fr.feature];
    let r: Look | null = null;
    try {
      if (lookRoute(where, false, false) === "cloud") r = await invoke<Look>("camera_cloud_look", { feature: fr.feature, question: HARD_QUESTION, imageBase64: fr.jpeg, asked: false });
      else r = await invoke<Look>("senses_look", { question: HARD_QUESTION, imageBase64: fr.jpeg, mediaType: "image/jpeg", modelKey: null });
    } catch {
      if (lookRoute(where, false, true) === "cloud") r = await invoke<Look>("camera_cloud_look", { feature: fr.feature, question: HARD_QUESTION, imageBase64: fr.jpeg, asked: false }).catch(() => null);
    }
    if (!r) break;
    const sign = signFromAnswer(r.answer);
    if (sign) {
      learnHand(sign, COUNT_OF[sign] ?? null, fr.f, "ai");
      done++;
    }
    if (ts.keep === "frames7") await put({ ...fr, labeled: true });
    else await del(fr.id);
  }
  return done;
}

/** Deletes every kept frame (reset). */
export async function dropAllFrames() {
  for (const f of await all()) await del(f.id);
}
