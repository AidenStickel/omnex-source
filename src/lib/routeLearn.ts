// N185 Router that learns from results: the labels in Settings → Multi-AI.
// Pure functions (tested in tests/ui/routeLearn.test.mjs). The rules are Rust (route_learn.rs).

export interface LearnedStat {
  key: string;
  job: string;
  /** Weighted: a thumbs vote counts 0.25. */
  passes: number;
  total: number;
  checks: number;
  votes: number;
  /** Lower estimate of the pass rate, 0–1. */
  lower: number;
  /** The last two checks failed. */
  failing: boolean;
}

export interface Learned { enabled: boolean; target: number; trustAfter: number; rows: LearnedStat[] }

export const TARGETS = [70, 80, 90] as const;

/** Same order as route_learn.rs `standing`: failing, learning, proven, below. */
export function standing(s: LearnedStat, target: number, trustAfter = 20): { label: string; tone: "ok" | "bad" | "muted" } {
  if (s.failing) return { label: "Failed last 2 checks: moved up", tone: "bad" };
  if (s.total < trustAfter) return { label: `Learning (${Math.floor(s.total)} of ${trustAfter})`, tone: "muted" };
  if (s.lower > target) return { label: "Proven", tone: "ok" };
  return { label: `Below ${Math.round(target * 100)}%`, tone: "bad" };
}

export function modelOf(key: string): string {
  const i = key.indexOf("::");
  return i >= 0 ? key.slice(i + 2) : key;
}

/** "19 of 20 passed · at least 80%" (checks and votes counted by weight). */
export function resultLine(s: LearnedStat): string {
  const parts = [`${Math.round(s.passes)} of ${Math.round(s.total)} passed`];
  if (s.total > 0) parts.push(`at least ${Math.floor(s.lower * 100)}%`);
  if (s.votes > 0) parts.push(`${s.votes} ${s.votes === 1 ? "vote" : "votes"} (count ¼)`);
  return parts.join(" · ");
}
