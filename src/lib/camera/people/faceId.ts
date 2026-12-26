// Camera: opt-in face recognition, the window side. Only when the owner sets it up (Camera → Settings → Privacy &
// cloud → People). A face crop goes through MediaPipe's image embedder (vision.ts, downloaded once, runs on this
// PC); only the resulting numbers are kept, in this PC's local storage (never synced, never sent), and "Delete all
// face data" removes them in one go. No pictures are stored. Loaded only when face recognition is used.
import { imageEmbedder } from "../vision";
import { compact, cropOf, match, quality, type Match, type Person } from "./faceMath";

export const FACES_KEY = "omnex.camera.faceIds";
export const FACES_CHANGED = "omnex:camera-faces";

export function loadPeople(): Person[] {
  try {
    const o = JSON.parse(localStorage.getItem(FACES_KEY) ?? "[]");
    if (!Array.isArray(o)) return [];
    return o.filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.embeds) && typeof p.threshold === "number");
  } catch {
    return [];
  }
}

function changed() {
  try {
    window.dispatchEvent(new CustomEvent(FACES_CHANGED));
  } catch {
    // no window (tests)
  }
}

export function savePeople(people: Person[]) {
  try {
    localStorage.setItem(FACES_KEY, JSON.stringify(people.map((p) => ({ ...p, embeds: p.embeds.map(compact) }))));
  } catch {
    // private mode: face recognition lasts until Omnex closes
  }
  changed();
}

/** Adds (or replaces) a person from their setup pictures. */
export function addPerson(p: { id: string; name: string; embeds: number[][] }, shift = 0): Person | null {
  const q = quality(p.embeds, shift);
  if (!q) return null;
  const person: Person = { id: p.id, name: p.name.trim().slice(0, 40) || "Someone", embeds: p.embeds, threshold: q.threshold, at: Date.now() };
  savePeople([...loadPeople().filter((x) => x.id !== p.id), person]);
  return person;
}

export function removePerson(id: string) {
  savePeople(loadPeople().filter((p) => p.id !== id));
}

/** "Delete all face data": every person and every embedding, at once. */
export function deleteAllFaces() {
  try {
    localStorage.removeItem(FACES_KEY);
  } catch {
    // nothing stored
  }
  changed();
}

/** One face as numbers (null when the face is too small or the model can't load). */
export async function embedFace(video: HTMLVideoElement | HTMLCanvasElement, box: { x: number; y: number; w: number; h: number }, gpu = false): Promise<number[] | null> {
  const roi = cropOf(box);
  if (!roi) return null;
  const em = await imageEmbedder(gpu ? "GPU" : "CPU");
  const r = em.embed(video, { regionOfInterest: roi });
  const f = r.embeddings?.[0]?.floatEmbedding;
  return f && f.length ? Array.from(f) : null;
}

/** Who this face is, among the people set up. */
export async function recognize(video: HTMLVideoElement, box: { x: number; y: number; w: number; h: number }, shift = 0): Promise<{ best: Match | null; scores: Match[] } | null> {
  const people = loadPeople();
  if (!people.length) return null;
  const e = await embedFace(video, box).catch(() => null);
  return e ? match(e, people, shift) : null;
}
