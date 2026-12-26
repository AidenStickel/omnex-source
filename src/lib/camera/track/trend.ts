// Camera Part 4b: the dashboard's numbers. Live accuracy per day for each game and each sign (from confirmed answers,
// corrections and calibration: what the reader said before it learned the answer) and how many examples were
// learned each day. Small and capped (30 days a key, 80 keys). Pure: tests/ui/cameraSmart2.test.mjs.

export interface Day {
  d: string;
  n: number;
  ok: number;
}

export interface Trend {
  by: Record<string, Day[]>;
  learned: { d: string; n: number }[];
}

export const emptyTrend = (): Trend => ({ by: {}, learned: [] });

/** The local date as yyyy-mm-dd. */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const DAYS = 30;
const KEYS = 80;

/** One live check under these keys ("game:rps", "sign:peace"). */
export function noteTrend(tr: Trend, keys: string[], ok: boolean, day: string): Trend {
  const by = { ...tr.by };
  for (const k of keys) {
    const list = [...(by[k] ?? [])];
    const last = list[list.length - 1];
    if (last && last.d === day) list[list.length - 1] = { d: day, n: last.n + 1, ok: last.ok + (ok ? 1 : 0) };
    else list.push({ d: day, n: 1, ok: ok ? 1 : 0 });
    by[k] = list.slice(-DAYS);
  }
  const names = Object.keys(by);
  if (names.length > KEYS) {
    // Drop the keys used longest ago.
    const old = names.sort((a, b) => (by[a][by[a].length - 1]?.d ?? "").localeCompare(by[b][by[b].length - 1]?.d ?? "")).slice(0, names.length - KEYS);
    for (const k of old) delete by[k];
  }
  return { ...tr, by };
}

export function noteLearned(tr: Trend, day: string, n = 1): Trend {
  const list = [...tr.learned];
  const last = list[list.length - 1];
  if (last && last.d === day) list[list.length - 1] = { d: day, n: last.n + n };
  else list.push({ d: day, n });
  return { ...tr, learned: list.slice(-DAYS) };
}

/** Examples learned in the 7 days up to `today`. */
export function weekCount(tr: Trend, today: number): number {
  const from = dayKey(today - 6 * 86400_000);
  return tr.learned.filter((x) => x.d >= from && x.d <= dayKey(today)).reduce((a, x) => a + x.n, 0);
}

/** Accuracy (0..1) per day for a key, oldest first, and the total. */
export function series(tr: Trend, key: string): { days: Day[]; acc: number; n: number } {
  const days = tr.by[key] ?? [];
  const n = days.reduce((a, d) => a + d.n, 0);
  return { days, n, acc: n ? days.reduce((a, d) => a + d.ok, 0) / n : -1 };
}

/** Keys of one kind ("game", "sign"), most checks first. */
export const keysOf = (tr: Trend, kind: string): string[] =>
  Object.keys(tr.by)
    .filter((k) => k.startsWith(kind + ":"))
    .sort((a, b) => series(tr, b).n - series(tr, a).n);

export function decodeTrend(o: unknown): Trend {
  const t = emptyTrend();
  if (!o || typeof o !== "object") return t;
  const x = o as Partial<Trend>;
  const day = (d: unknown): Day | null => {
    const q = d as Day;
    return q && typeof q.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(q.d) && Number.isFinite(q.n) && Number.isFinite(q.ok) ? { d: q.d, n: Math.max(0, q.n), ok: Math.max(0, Math.min(q.n, q.ok)) } : null;
  };
  for (const [k, list] of Object.entries(x.by && typeof x.by === "object" ? x.by : {}).slice(0, KEYS)) {
    if (k.length > 40 || !Array.isArray(list)) continue;
    const days = list.map(day).filter((d): d is Day => !!d).slice(-DAYS);
    if (days.length) t.by[k] = days;
  }
  t.learned = (Array.isArray(x.learned) ? x.learned : []).filter((l) => l && typeof l.d === "string" && Number.isFinite(l.n)).map((l) => ({ d: l.d, n: Math.max(0, l.n) })).slice(-DAYS);
  return t;
}
