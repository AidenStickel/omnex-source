// Advanced camera calibration: setups kept separately (owner's answer 11). A setup is a camera plus a lighting class
// (bright / normal / dim); each keeps its own learned profile and networks. The setup in use is picked automatically
// from the camera and the light, once the light has held steady for a minute (no flapping when a cloud passes); a
// new setup starts as a copy of the closest one (same camera first), so it never starts from nothing. Setups can be
// merged or deleted from the dashboard. The first setup keeps the plain storage key. Pure:
// tests/ui/cameraCalib3.test.mjs.

export type LightClass = "bright" | "normal" | "dim";

export interface Setup {
  id: string;
  camera: string;
  light: LightClass;
  name: string;
  at: number;
}

export interface SetupList {
  v: 1;
  list: Setup[];
  active: string;
}

export const DEFAULT_SETUP = "default";
export const SETUPS_KEY = "omnex.camera.setups.v1";

/** The scene check's light as a setup class. */
export const lightClass = (light: string | undefined): LightClass => (light === "dark" || light === "dim" ? "dim" : light === "bright" ? "bright" : "normal");

const LIGHT_NAME: Record<LightClass, string> = { bright: "bright light", normal: "normal light", dim: "dim light" };

export const emptySetups = (): SetupList => ({ v: 1, list: [], active: DEFAULT_SETUP });

export function decodeSetups(text: string | null | undefined): SetupList {
  try {
    const o = JSON.parse(text || "null") as Partial<SetupList> | null;
    if (!o || o.v !== 1 || !Array.isArray(o.list)) return emptySetups();
    const list = o.list.filter((s): s is Setup => !!s && typeof s.id === "string" && /^[a-z0-9-]{1,40}$/.test(s.id) && typeof s.camera === "string").map((s) => ({ id: s.id, camera: s.camera.slice(0, 120), light: lightClass(s.light), name: String(s.name ?? "").slice(0, 60), at: Number(s.at) || 0 })).slice(0, 20);
    return { v: 1, list, active: list.some((s) => s.id === o.active) ? (o.active as string) : (list[0]?.id ?? DEFAULT_SETUP) };
  } catch {
    return emptySetups();
  }
}

/** A short name: "Camera 1 · dim light". */
export const setupName = (camLabel: string, light: LightClass) => `${camLabel || "Camera"} · ${LIGHT_NAME[light]}`;

/** The setup for this camera and light: an existing one, or a new one copied from the closest. */
export function pickSetup(sl: SetupList, camera: string, light: LightClass, camLabel: string, now: number): { list: SetupList; id: string; created: boolean; copyFrom: string | null } {
  if (!sl.list.length) {
    // The first setup keeps the plain storage key.
    const first: Setup = { id: DEFAULT_SETUP, camera, light, name: setupName(camLabel, light), at: now };
    return { list: { v: 1, list: [first], active: DEFAULT_SETUP }, id: DEFAULT_SETUP, created: true, copyFrom: null };
  }
  const hit = sl.list.find((s) => s.camera === camera && s.light === light);
  if (hit) return { list: { ...sl, active: hit.id }, id: hit.id, created: false, copyFrom: null };
  if (sl.list.length >= 20) return { list: sl, id: sl.active, created: false, copyFrom: null };
  const closest = sl.list.find((s) => s.camera === camera) ?? sl.list.find((s) => s.id === sl.active) ?? sl.list[0];
  let n = 1;
  while (sl.list.some((s) => s.id === `s${n}`)) n++;
  const s: Setup = { id: `s${n}`, camera, light, name: setupName(camLabel, light), at: now };
  return { list: { v: 1, list: [...sl.list, s], active: s.id }, id: s.id, created: true, copyFrom: closest.id };
}

/** Removes a setup (never the last one); the active one falls back to the first left. */
export function removeSetup(sl: SetupList, id: string): SetupList {
  if (sl.list.length <= 1) return sl;
  const list = sl.list.filter((s) => s.id !== id);
  return { v: 1, list, active: sl.active === id ? list[0].id : sl.active };
}

/** The storage key suffix for a setup ("" for the first). */
export const setupSuffix = (id: string) => (!id || id === DEFAULT_SETUP ? "" : `#${id}`);

/** Light that held steady long enough to switch setups (a minute by default). */
export class LightHold {
  private cur: LightClass | null = null;
  private since = 0;
  holdMs: number;
  constructor(holdMs = 60_000) {
    this.holdMs = holdMs;
  }
  /** The steady light class, or null while it settles. */
  update(light: LightClass, now: number): LightClass | null {
    if (light !== this.cur) {
      this.cur = light;
      this.since = now;
    }
    return now - this.since >= this.holdMs ? light : null;
  }
}

/** Two learned example lists merged: newest of each label first, capped like the profile. */
export function mergeLists<T extends { l: string; t: number; f?: number[]; p?: number[] }>(a: T[], b: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const x of [...a, ...b].sort((p, q) => q.t - p.t)) {
    const key = `${x.l}|${x.t}|${(x.f ?? x.p ?? []).slice(0, 3).join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(x);
  }
  return out.sort((p, q) => p.t - q.t);
}
