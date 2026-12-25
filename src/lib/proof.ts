// N183 Proof before done: the labels a session or task shows. No task shows Done without a green
// check or a clear "No check" label. Pure functions (tested in tests/ui/proof.test.mjs).

export type ProofState = "running" | "pass" | "fail" | "timeout" | "weakened" | "needsOk" | "none" | "";

export interface Counts { tests: number; asserts: number; skips: number }

/** The proof on a Code session (Rust: code/proof.rs). */
export interface Proof {
  state: ProofState;
  command?: string | null;
  exit?: number | null;
  /** The last 60 lines of the check's output. */
  tail: string[];
  /** Why a pass was refused (weakened tests). */
  reasons: string[];
  /** Why there is no check. */
  note: string;
  /** Failures sent back to the agent since your last message (at most 3). */
  tries: number;
  round?: number;
  at: number;
  ms: number;
  before?: Counts | null;
  after?: Counts | null;
}

export const MAX_TRIES = 3;

export type Tone = "ok" | "bad" | "run" | "muted";

/** The check's own label and tone. */
export function proofLabel(p?: Pick<Proof, "state"> | null): { label: string; tone: Tone } {
  switch (p?.state) {
    case "pass": return { label: "Check passed", tone: "ok" };
    case "running": return { label: "Checking…", tone: "run" };
    case "fail": return { label: "Check failed", tone: "bad" };
    case "timeout": return { label: "Check timed out", tone: "bad" };
    case "weakened": return { label: "Tests weakened", tone: "bad" };
    case "needsOk": return { label: "Check needs your OK", tone: "muted" };
    default: return { label: "No check", tone: "muted" };
  }
}

export type Board = "need" | "run" | "done" | "fail" | "idle";

interface SessionLike { status: string; finished?: string | null; proof?: Pick<Proof, "state"> | null }

/** Board state: a session that stopped is "done" only when its check passed or it has none; a
 *  running check counts as running and a failed one as failed. */
export function boardState(s: SessionLike): Board {
  if (s.status === "waiting" || s.status === "limited") return "need";
  if (s.status === "running" || s.status === "starting" || s.status === "queued") return "run";
  if (s.status === "failed") return "fail";
  if (s.status === "idle" && !s.finished) {
    const st = s.proof?.state;
    if (st === "running") return "run";
    if (st === "fail" || st === "timeout" || st === "weakened") return "fail";
    return "done";
  }
  return "idle";
}

/** The label next to a session: "Done ✓" only with a passing check, otherwise "Done · No check". */
export function boardLabel(s: SessionLike & { waiting?: string | null }): string {
  const b = boardState(s);
  if (s.status === "waiting" && s.waiting) return "Needs you";
  if (s.status === "limited") return "Out of usage";
  if (s.status === "idle" && !s.finished) {
    const st = s.proof?.state;
    if (st === "pass") return "Done ✓";
    if (st === "running") return "Checking…";
    if (st === "fail" || st === "timeout" || st === "weakened") return proofLabel(s.proof).label;
    if (st === "needsOk") return "Done · Check needs your OK";
    return "Done · No check";
  }
  return { need: "Needs you", run: "Running", done: "Done", fail: "Failed", idle: "Idle" }[b];
}

/** An Automation task: Completed shows a green check only when its checks were set and passed. */
export function taskProof(t: { state: string; proof?: string | null }): { label: string; tone: Tone } | null {
  if (t.state !== "completed") return null;
  return t.proof === "pass" ? { label: "✓ Checked", tone: "ok" } : { label: "No check", tone: "muted" };
}
