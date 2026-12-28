// Smart gloves: calibration. The owner opens the hand, makes a fist, pinches each finger to the thumb and spreads
// the fingers; each step records the raw finger readings. The open hand gives each finger's straight value, the
// fist its curled value (a sensor wired backwards just has max < min), and each pinch the thumb + finger curl that
// means "pinched", with a tolerance from how steady the pinch was. Stored per glove in device.gloves.calib.<id>.
// Pure. Tests: tests/ui/gloves.test.mjs.

export type StepId = "open" | "fist" | "pinch1" | "pinch2" | "pinch3" | "pinch4" | "spread";

export interface Step {
  id: StepId;
  label: string;
  /** Spoken and shown. */
  say: string;
  ms: number;
}

export const STEPS: Step[] = [
  { id: "open", label: "Open hand", say: "Open your hand flat, fingers straight.", ms: 2000 },
  { id: "fist", label: "Fist", say: "Make a tight fist.", ms: 2000 },
  { id: "pinch1", label: "Pinch index", say: "Pinch your index finger to your thumb.", ms: 1500 },
  { id: "pinch2", label: "Pinch middle", say: "Pinch your middle finger to your thumb.", ms: 1500 },
  { id: "pinch3", label: "Pinch ring", say: "Pinch your ring finger to your thumb.", ms: 1500 },
  { id: "pinch4", label: "Pinch pinky", say: "Pinch your pinky to your thumb.", ms: 1500 },
  { id: "spread", label: "Spread", say: "Spread your fingers wide.", ms: 2000 },
];

export const FINGER_NAMES = ["thumb", "index", "middle", "ring", "pinky"];

export interface Calib {
  v: 1;
  /** Raw reading with each finger straight (thumb → pinky). */
  min: number[];
  /** Raw reading with each finger curled. */
  max: number[];
  /** Index, middle, ring, pinky: the normalized [thumb, finger] curl while pinched. */
  pinch: [number, number][];
  /** How far from that pinch still counts as pinched (normalized units). */
  tol: number[];
  /** The widest spread seen (splay, 0..1), or null when the glove has no splay sensors. */
  spread: number | null;
  at: number;
}

export const DEFAULT_CALIB: Calib = {
  v: 1,
  min: [0, 0, 0, 0, 0],
  max: [1, 1, 1, 1, 1],
  pinch: [
    [0.5, 0.55],
    [0.5, 0.6],
    [0.5, 0.6],
    [0.5, 0.6],
  ],
  tol: [0.22, 0.22, 0.22, 0.22],
  spread: null,
  at: 0,
};

const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** The stored calibration, checked (anything odd = the defaults). */
export function decodeCalib(raw: string | null | undefined): Calib {
  try {
    const o = JSON.parse(raw || "null") as Partial<Calib> | null;
    if (!o || o.v !== 1) return DEFAULT_CALIB;
    const five = (a: unknown) => Array.isArray(a) && a.length === 5 && a.every((x) => fin(x) && x >= -0.1 && x <= 1.1);
    if (!five(o.min) || !five(o.max)) return DEFAULT_CALIB;
    const pinch = Array.isArray(o.pinch) && o.pinch.length === 4 && o.pinch.every((p) => Array.isArray(p) && p.length === 2 && p.every(fin)) ? (o.pinch as [number, number][]).map(([t, f]) => [clamp(t), clamp(f)] as [number, number]) : DEFAULT_CALIB.pinch;
    const tol = Array.isArray(o.tol) && o.tol.length === 4 && o.tol.every(fin) ? o.tol.map((t) => clamp(t, 0.06, 0.4)) : DEFAULT_CALIB.tol;
    return { v: 1, min: o.min as number[], max: o.max as number[], pinch, tol, spread: fin(o.spread) ? clamp(o.spread) : null, at: fin(o.at) ? o.at : 0 };
  } catch {
    return DEFAULT_CALIB;
  }
}

/** Raw readings → 0 straight … 1 curled, using this glove's open and fist values. */
export function normalize(raw: number[], c: Calib): number[] {
  return raw.slice(0, 5).map((r, i) => {
    const span = c.max[i] - c.min[i];
    if (Math.abs(span) < 0.02) return clamp(r);
    return clamp((r - c.min[i]) / span);
  });
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/** The fingers to look at per pinch step (thumb and the pinched finger). */
const PINCH_STEPS: StepId[] = ["pinch1", "pinch2", "pinch3", "pinch4"];

/** Turns the recorded readings (per step, a list of 5-finger samples; `splay` per spread sample) into a
 *  calibration, with plain warnings about anything that looks wrong. */
export function buildCalib(samples: Partial<Record<StepId, number[][]>>, splay: number[][] = [], at = Date.now()): { calib: Calib; warnings: string[] } {
  const warnings: string[] = [];
  const need = (id: StepId) => {
    const s = (samples[id] ?? []).filter((x) => Array.isArray(x) && x.length >= 5 && x.every(fin));
    if (s.length < 5) warnings.push(`Not enough readings during "${STEPS.find((x) => x.id === id)?.label}". Is the glove connected?`);
    return s;
  };
  const open = need("open");
  const fist = need("fist");
  if (open.length < 5 || fist.length < 5) return { calib: DEFAULT_CALIB, warnings };
  const min = [0, 1, 2, 3, 4].map((i) => median(open.map((s) => s[i])));
  const max = [0, 1, 2, 3, 4].map((i) => median(fist.map((s) => s[i])));
  for (let i = 0; i < 5; i++) {
    if (Math.abs(max[i] - min[i]) < 0.08) warnings.push(`The ${FINGER_NAMES[i]} sensor barely moved. Check its wiring or how it sits on the finger.`);
  }
  const base: Calib = { ...DEFAULT_CALIB, min, max, at };
  const pinch: [number, number][] = [];
  const tol: number[] = [];
  PINCH_STEPS.forEach((id, k) => {
    const f = k + 1;
    const s = need(id).map((x) => normalize(x, base));
    if (s.length < 5) {
      pinch.push(DEFAULT_CALIB.pinch[k]);
      tol.push(DEFAULT_CALIB.tol[k]);
      return;
    }
    const t = s.map((x) => x[0]);
    const g = s.map((x) => x[f]);
    const ref: [number, number] = [median(t), median(g)];
    let tl = clamp(0.12 + 2.5 * Math.max(sd(t), sd(g)), 0.15, 0.35);
    // A pinch must not look like the fist (both curled all the way): keep its circle clear of the fist's corner.
    const toFist = Math.hypot(1 - ref[0], 1 - ref[1]);
    if (toFist < tl * 1.5) {
      tl = Math.max(0.08, toFist / 1.5);
      if (toFist < 0.15) warnings.push(`The ${FINGER_NAMES[f]} pinch looks almost like a fist. Touch the fingertips lightly, or add touch pads (see the build guide).`);
    }
    pinch.push(ref);
    tol.push(Math.round(tl * 1000) / 1000);
  });
  const sp = splay.filter((x) => Array.isArray(x) && x.length === 4 && x.every(fin));
  const spread = sp.length >= 5 ? clamp(median(sp.map((x) => Math.max(...x)))) : null;
  return { calib: { v: 1, min, max, pinch, tol, spread, at }, warnings };
}
