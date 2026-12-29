// Argus JARVIS brain (owner, 2026-12-28: "measure gets it first try: a daily first-try score"): every request counts
// as first-try unless a correction ("no, I meant …", "that's wrong") or the same request again follows within 30 s.
// Daily counts, a weekly line for the report, kept on this PC. Pure core (tested) + a localStorage wrapper.
// Tests: tests/ui/brainJobs.test.mjs.

export interface DayScore {
  n: number;
  miss: number;
}
export interface TryStore {
  days: Record<string, DayScore>;
  last?: { at: number; said: string; day: string; missed?: boolean };
}

export const TRY_KEY = "omnex.argus.firstTry";
export const WINDOW_MS = 30_000;
const norm = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
export const dayOf = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const CORRECTION = /^(?:no[, ]+(?:i (?:said|meant)|not that)|that'?s (?:wrong|not (?:it|right|what i (?:said|meant)))|wrong|you misheard|i meant)\b/i;

/** One thing the owner said: a new request, or a correction / repeat of the last one (then the last one missed). */
export function noteTurn(st: TryStore, said: string, at: number, correction = false): TryStore {
  const days = { ...st.days };
  const last = st.last;
  const recent = last && at - last.at <= WINDOW_MS;
  if (recent && !last.missed && (correction || CORRECTION.test(said.trim()) || norm(said) === norm(last.said))) {
    const d = days[last.day] ?? { n: 0, miss: 0 };
    days[last.day] = { ...d, miss: Math.min(d.n, d.miss + 1) };
    return { days, last: { ...last, missed: true } };
  }
  if (correction || CORRECTION.test(said.trim())) return { days, last };
  const day = dayOf(at);
  const d = days[day] ?? { n: 0, miss: 0 };
  days[day] = { ...d, n: d.n + 1 };
  // Keep about two months.
  for (const k of Object.keys(days).sort().slice(0, -62)) delete days[k];
  return { days, last: { at, said: said.slice(0, 200), day } };
}

export const pct = (s: DayScore | undefined) => (s && s.n ? Math.round(((s.n - s.miss) / s.n) * 100) : null);

/** "Today 9 of 10 first try (90%). The last 7 days: 85% of 60." */
export function scoreLine(st: TryStore, now: number): string {
  const today = st.days[dayOf(now)];
  const week: DayScore = { n: 0, miss: 0 };
  for (let i = 0; i < 7; i++) {
    const d = st.days[dayOf(now - i * 86_400_000)];
    if (d) (week.n += d.n), (week.miss += d.miss);
  }
  const t = today?.n ? `Today ${today.n - today.miss} of ${today.n} first try (${pct(today)}%).` : "Nothing asked yet today.";
  return week.n ? `${t} The last 7 days: ${pct(week)}% of ${week.n}.` : t;
}

export function loadTries(): TryStore {
  try {
    const v = JSON.parse(localStorage.getItem(TRY_KEY) ?? "{}");
    return v && typeof v.days === "object" ? v : { days: {} };
  } catch {
    return { days: {} };
  }
}
export function noteNow(said: string, correction = false) {
  try {
    localStorage.setItem(TRY_KEY, JSON.stringify(noteTurn(loadTries(), said, Date.now(), correction)));
  } catch {
    // storage full or blocked: the score just skips this one
  }
}
