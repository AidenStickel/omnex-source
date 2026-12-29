// Argus Guardian (spec 2026-12-27-argus-jarvis.md, answers 7a, 7b, 12, 17): its settings. Raw `device.guardian.*`
// keys (this PC's own: they never sync, the hardware is per computer). Proactivity comes from the Talk part's
// `argus.proactivity` ("matters" default / "very" / "asked"). Pure: tests/ui/argusGuardian.test.mjs.

export type Proactivity = "matters" | "very" | "asked";
export const PROACTIVITY_KEY = "argus.proactivity";

export interface GuardianCfg {
  /** The whole Guardian. */
  on: boolean;
  /** 7a: temperatures, graphics memory, RAM, disk. */
  health: boolean;
  /** 7b: startup items, new unsigned programs, failed sign-ins, someone at the PC. */
  security: boolean;
  /** 17: save things while you're away and brief you when you're back. */
  away: boolean;
  /** 12: watch heat, load and graphics memory while a game runs. */
  gaming: boolean;
  gpuMemPct: number;
  gpuTempC: number;
  cpuTempC: number;
  ramPct: number;
  diskFreeGb: number;
  /** A program holding this much graphics memory (MB) is a hog. */
  hogMb: number;
  /** Programs (file name, lower case, no ".exe") Argus may close without asking. Empty = always ask. */
  allowClose: string[];
  startup: boolean;
  newPrograms: boolean;
  signins: boolean;
  /** Camera: log someone at the PC while you're away (local only, nothing uploaded). */
  watchPresence: boolean;
  /** No keys or mouse for this long = away. */
  awayMins: number;
}

export const GUARDIAN_DEFAULTS: GuardianCfg = {
  on: true,
  health: true,
  security: true,
  away: true,
  gaming: true,
  gpuMemPct: 90,
  gpuTempC: 85,
  cpuTempC: 90,
  ramPct: 90,
  diskFreeGb: 10,
  hogMb: 1500,
  allowClose: [],
  startup: true,
  newPrograms: true,
  signins: true,
  watchPresence: true,
  awayMins: 10,
};

export const guardianKey = (k: keyof GuardianCfg) => `device.guardian.${k}`;
export const GUARDIAN_CHANGED = "omnex://guardian-settings";

const NUM: Partial<Record<keyof GuardianCfg, [number, number]>> = {
  gpuMemPct: [50, 100],
  gpuTempC: [50, 110],
  cpuTempC: [50, 110],
  ramPct: [50, 100],
  diskFreeGb: [1, 500],
  hogMb: [200, 16000],
  awayMins: [1, 120],
};

/** "SignalRgb.exe" → "signalrgb": how programs are named on the allow list. */
export const progKey = (name: string) => name.trim().toLowerCase().replace(/\.exe$/, "");

export function parseAllow(v: string | undefined): string[] {
  try {
    const x = JSON.parse(v || "[]");
    return Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === "string").map(progKey).filter(Boolean))].slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function decodeGuardian(raw: Record<string, string | undefined>): GuardianCfg {
  const out = { ...GUARDIAN_DEFAULTS, allowClose: [] as string[] };
  for (const k of Object.keys(GUARDIAN_DEFAULTS) as (keyof GuardianCfg)[]) {
    const v = raw[guardianKey(k)];
    if (v === undefined) continue;
    const d = GUARDIAN_DEFAULTS[k];
    if (k === "allowClose") out.allowClose = parseAllow(v);
    else if (typeof d === "boolean") (out as Record<string, unknown>)[k] = v === "1" || v === "true";
    else if (typeof d === "number") {
      const n = Number(v);
      const [lo, hi] = NUM[k] ?? [0, Infinity];
      if (Number.isFinite(n)) (out as Record<string, unknown>)[k] = Math.min(hi, Math.max(lo, n));
    }
  }
  return out;
}

export function encodeGuardian(v: GuardianCfg[keyof GuardianCfg]): string {
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return String(v);
}

export function proactivityOf(raw: Record<string, string | undefined>): Proactivity {
  const v = raw[PROACTIVITY_KEY];
  return v === "matters" || v === "asked" ? v : "very";
}
