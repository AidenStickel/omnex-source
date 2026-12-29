// 5.15 (N190): the Improve page's types and plain helpers. Rust (improve.rs) runs the loop and keeps the log;
// these only turn its numbers into short labels. Run the tests: node --test tests/ui

export type Tally = { tests: number; fixed: number; broke: number; same: number; nowMs: number; newMs: number };
export type Proof = { practice: Tally; hidden: Tally };
export type ChangeState = "testing" | "live" | "waiting" | "dropped" | "undone";
export type Change = {
  id: string;
  track: string;
  title: string;
  before: string;
  after: string;
  state: ChangeState;
  why: string;
  createdAt: number;
  proof: Proof;
};
/** N191: what the changes in use bought together (speed against the start, tests fixed minus broken). */
export type Gain = { kept: number; speedPercent: number; score: number };
export type AreaRow = {
  id: string;
  label: string;
  on: boolean;
  connected: boolean;
  whyNot: string;
  tried: number;
  kept: number;
  waiting: number;
  resting: boolean;
  gain?: Gain | null;
};
/** N192: a question that failed before and passes now, with what it learned from. */
export type Fixed = { question: string; model: string; failedAt: number; passedAt: number; source: string; changeId: string };
export type ImproveStatus = {
  running: boolean;
  working: string;
  since: number;
  rounds: number;
  tests: number;
  reserve: number;
  areas: AreaRow[];
  waiting: Change[];
  changes: Change[];
  fixed?: Fixed[];
};

export const STATE_LABEL: Record<ChangeState, string> = {
  testing: "Testing",
  live: "In use",
  waiting: "Waiting for you",
  dropped: "Dropped",
  undone: "Undone",
};

/** "7 better, 0 worse, 13 same" plus the speed change when there is one. Empty when nothing was tested. */
export function tallyText(t: Tally): string {
  if (!t || t.tests === 0) return "";
  const parts = [`${t.fixed} better`, `${t.broke} worse`, `${t.same} same`];
  if (t.nowMs > 0 && t.newMs > 0 && t.newMs !== t.nowMs) {
    const pct = Math.round((1 - t.newMs / t.nowMs) * 100);
    if (pct !== 0) parts.push(pct > 0 ? `${pct}% faster` : `${-pct}% slower`);
  }
  return parts.join(", ");
}

/** The proof line under a change: practice questions, then the hidden check. */
export function proofText(p: Proof | undefined): string {
  if (!p) return "Not tested.";
  const practice = tallyText(p.practice);
  if (!practice) return "Not tested.";
  const hidden = tallyText(p.hidden);
  return `Practice (${p.practice.tests} tests): ${practice}` + (hidden ? ` · Hidden check (${p.hidden.tests}): ${hidden}` : "");
}

/**
 * Same rule as Rust's `improve_undo`: only the newest change in use in an area can be undone, so later
 * changes are never left without the one they build on. Returns why not, or "" when Undo works.
 */
export function undoBlocker(changes: Change[], c: Change): string {
  if (c.state !== "live") return "Only a change in use can be undone.";
  // `changes` comes newest first, the same order Rust keeps.
  const at = changes.findIndex((x) => x.id === c.id);
  const newer = changes.slice(0, at < 0 ? changes.length : at).find((x) => x.track === c.track && x.state === "live");
  return newer ? `Undo “${newer.title}” first.` : "";
}

/** N191: the measured gain on a tile, like "+12% speed, same score". Empty when nothing is in use. */
export function gainText(g: Gain | null | undefined): string {
  if (!g || g.kept === 0) return "";
  const pct = Math.round(g.speedPercent);
  const speed = pct > 0 ? `+${pct}% speed` : pct < 0 ? `${-pct}% slower` : "same speed";
  const score = g.score === 0 ? "same score" : g.score > 0 ? `${g.score} more right` : `${-g.score} fewer right`;
  return `${speed}, ${score}`;
}

/** Tile line: "12 tried · 2 kept", or what's missing. */
export function areaLine(a: AreaRow): string {
  if (!a.connected) return a.whyNot || "Not connected yet.";
  if (!a.on) return "Off";
  const bits = [`${a.tried} tried`, `${a.kept} kept`];
  if (a.waiting) bits.push(`${a.waiting} waiting`);
  return bits.join(" · ") + (a.resting ? " · resting" : "");
}

/** N192: a learned page's address can be opened; anything else (a skill) is plain text. */
export function sourceLink(source: string): string {
  return /^https?:\/\//i.test(source) ? source : "";
}

/** N192: "Failed Dec 17, passes since Dec 24" (dates as the page shows them). */
export function fixedText(f: Fixed, day: (ms: number) => string): string {
  const failed = f.failedAt ? `Failed ${day(f.failedAt)}` : "Failed before";
  return `${failed}, passes since ${day(f.passedAt)}`;
}
