// Gesture doctor: what it keeps per person on this PC (localStorage, never synced; the owner keeps the plain key,
// others "<key>@<id>" like the calibration profiles): your labeled examples (at most 16 a gesture, the oldest go
// first), near misses waiting for a yes or no (at most 10), and the versions of your personal model (which examples
// and thresholds each was built from, its before / after scores), the live one first. Roll back to any of the last
// six, or to the rules alone. Pure apart from load / save: tests/ui/gestureDoctorRun.test.mjs.
import { GESTURES, type Gesture } from "../gestures.ts";
import { decodeClip, type Clip } from "./clip.ts";
import type { DocEx, Label, Src } from "./model.ts";
import { clampTh, type Thresholds } from "./thresholds.ts";

export const DOCTOR_KEY = "omnex.camera.doctor.v1";
export const CAP_PER_LABEL = 16;
export const NEAR_CAP = 10;
export const VERS_CAP = 6;

export interface StoredEx {
  l: Label;
  t: number;
  s: Src;
  /** The clip, encoded (clip.ts). */
  c: string;
}
export interface NearEx extends StoredEx {
  why: string;
  prog: number;
}
export interface Version {
  id: number;
  at: number;
  /** The examples it was built from (their times). */
  ids: number[];
  th: Thresholds;
  /** Held-out scores (0..1) before and after. */
  before: number;
  after: number;
}
export interface DoctorData {
  ex: StoredEx[];
  near: NearEx[];
  vers: Version[];
  /** The live version's id (0 = the rules alone). */
  live: number;
  /** Settings (the doctor's panel): your model votes with the rules, the adapted thresholds are used, near misses
   *  are noticed. All on by default. */
  vote: boolean;
  adapt: boolean;
  nearOn: boolean;
}
export const EMPTY_DOCTOR: DoctorData = { ex: [], near: [], vers: [], live: 0, vote: true, adapt: true, nearOn: true };

const LABELS = new Set<string>([...GESTURES, "none"]);
const SRCS = new Set<string>(["miss", "practice", "near", "none"]);
const okEx = (e: unknown): e is StoredEx => {
  const x = e as StoredEx;
  return !!x && typeof x === "object" && LABELS.has(x.l) && typeof x.t === "number" && Number.isFinite(x.t) && SRCS.has(x.s) && typeof x.c === "string" && x.c.length < 40000;
};

export function decodeDoctor(raw: unknown): DoctorData {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<DoctorData>;
  const ex = (Array.isArray(o.ex) ? o.ex : []).filter(okEx).map(({ l, t, s, c }) => ({ l, t, s, c }));
  const near = (Array.isArray(o.near) ? o.near : [])
    .filter(okEx)
    .map((n) => ({ l: n.l, t: n.t, s: "near" as const, c: n.c, why: typeof (n as NearEx).why === "string" ? (n as NearEx).why.slice(0, 20) : "", prog: Number((n as NearEx).prog) || 0 }))
    .slice(-NEAR_CAP);
  const vers = (Array.isArray(o.vers) ? o.vers : [])
    .filter((v) => v && typeof v === "object" && typeof v.id === "number" && Array.isArray(v.ids))
    .map((v) => ({ id: v.id, at: Number(v.at) || 0, ids: v.ids.filter((x: unknown) => typeof x === "number"), th: clampTh(v.th), before: Number(v.before) || 0, after: Number(v.after) || 0 }))
    .slice(0, VERS_CAP);
  const live = typeof o.live === "number" && vers.some((v) => v.id === o.live) ? o.live : 0;
  return { ex, near, vers, live, vote: o.vote !== false, adapt: o.adapt !== false, nearOn: o.nearOn !== false };
}

/** Adds a labeled example (the oldest of that gesture goes past the cap). */
export function addExample(d: DoctorData, e: StoredEx): DoctorData {
  const same = d.ex.filter((x) => x.l === e.l);
  const drop = new Set(same.length >= CAP_PER_LABEL ? same.slice(0, same.length - CAP_PER_LABEL + 1).map((x) => x.t) : []);
  return { ...d, ex: [...d.ex.filter((x) => !(x.l === e.l && drop.has(x.t))), e] };
}

export const addNear = (d: DoctorData, n: NearEx): DoctorData => ({ ...d, near: [...d.near, n].slice(-NEAR_CAP) });

/** A near miss answered: yes (it was that gesture: it becomes an example), or no (forgotten). */
export function answerNear(d: DoctorData, t: number, yes: boolean): DoctorData {
  const n = d.near.find((x) => x.t === t);
  if (!n) return d;
  const rest = { ...d, near: d.near.filter((x) => x.t !== t) };
  return yes ? addExample(rest, { l: n.l, t: n.t, s: "near", c: n.c }) : rest;
}

export const liveVersion = (d: DoctorData): Version | null => d.vers.find((v) => v.id === d.live) ?? null;

/** A new version, live now (the newest first, the last six kept). */
export function pushVersion(d: DoctorData, v: Omit<Version, "id">, now = Date.now()): DoctorData {
  const id = Math.max(now, ...d.vers.map((x) => x.id + 1));
  return { ...d, vers: [{ ...v, id }, ...d.vers].slice(0, VERS_CAP), live: id };
}

/** Back to an older version (0 = the rules alone). */
export function rollbackTo(d: DoctorData, id: number): DoctorData {
  return { ...d, live: id === 0 || d.vers.some((v) => v.id === id) ? id : d.live };
}
/** One version back (the rules alone after the oldest). */
export function rollbackOne(d: DoctorData): DoctorData {
  const i = d.vers.findIndex((v) => v.id === d.live);
  if (i < 0) return d;
  return { ...d, live: d.vers[i + 1]?.id ?? 0 };
}

const toEx = (e: StoredEx): DocEx | null => {
  const clip: Clip | null = decodeClip(e.c);
  return clip ? { l: e.l, t: e.t, s: e.s, clip } : null;
};
/** Every example, decoded. */
export const allExamples = (d: DoctorData): DocEx[] => d.ex.map(toEx).filter((x): x is DocEx => !!x);
/** The live version's examples. */
export function liveExamples(d: DoctorData): DocEx[] {
  const v = liveVersion(d);
  if (!v) return [];
  const ids = new Set(v.ids);
  return d.ex.filter((e) => ids.has(e.t)).map(toEx).filter((x): x is DocEx => !!x);
}

/** Examples per gesture. */
export function counts(d: DoctorData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of d.ex) out[e.l] = (out[e.l] ?? 0) + 1;
  return out;
}

/** Forget one gesture's examples (or all with no gesture). Versions stay, so a rollback still works. */
export const forget = (d: DoctorData, g?: Gesture | "none"): DoctorData => ({ ...d, ex: g ? d.ex.filter((e) => e.l !== g) : [], near: g ? d.near.filter((n) => n.l !== g) : [] });

export function loadDoctor(key: string, store: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): DoctorData {
  try {
    return decodeDoctor(JSON.parse(store?.getItem(key) ?? "null"));
  } catch {
    return EMPTY_DOCTOR;
  }
}
export function saveDoctor(key: string, d: DoctorData, store: Pick<Storage, "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage): boolean {
  try {
    store?.setItem(key, JSON.stringify(d));
    return true;
  } catch {
    // Full: drop the oldest half of the examples and try once more.
    try {
      const half = { ...d, ex: d.ex.slice(Math.floor(d.ex.length / 2)) };
      store?.setItem(key, JSON.stringify(half));
    } catch {
      // private mode
    }
    return false;
  }
}
