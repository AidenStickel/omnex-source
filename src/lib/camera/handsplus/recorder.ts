// Hands on: recording your own hand move (pure; tests/ui/handsPlusMoves.test.mjs). Show the move 3 to 5 times (a
// pause between takes ends each one); then do it once more as a check: it must be recognized before it can be saved.
// The shape you held most is the move's shape (or "any" when the takes disagree).
import { checkTakes, matchMove, MAX_TAKES, normalize, PathCutter, type HandMove, type Pt } from "./moves.ts";
import type { PlusPose } from "./poses.ts";

export type RecPhase = "takes" | "check" | "passed" | "failed";

export class MoveRecorder {
  phase: RecPhase = "takes";
  takes: Pt[][] = [];
  poses: PlusPose[] = [];
  private cut = new PathCutter();

  /** One camera check of the drawing hand (null: no hand). Returns true when something changed (a take, a check). */
  update(pose: PlusPose | null, tip: Pt | null, s: number, now: number): boolean {
    if (this.phase === "passed") return false;
    const done = this.cut.update(pose, tip, s, now);
    if (!done) return false;
    if (this.phase === "takes") {
      if (this.takes.length >= MAX_TAKES) return false;
      this.takes.push(normalize(done.path));
      this.poses.push(done.pose);
      return true;
    }
    this.phase = matchMove(done.path, done.pose, [this.draft("check", "check")]) ? "passed" : "failed";
    return true;
  }

  /** What to say about the takes so far ("" = enough, and alike). */
  get problem(): string {
    return checkTakes(this.takes);
  }

  /** Done with takes: now the check (only when the takes are good). */
  startCheck(): boolean {
    if (this.problem) return false;
    this.phase = "check";
    this.cut.reset();
    return true;
  }

  /** Try the check again (after a miss). */
  retry() {
    if (this.phase === "failed") this.phase = "check";
  }

  /** The shape held most; "any" when no shape won most of the takes. */
  get pose(): PlusPose | "any" {
    const count = new Map<PlusPose, number>();
    for (const p of this.poses) count.set(p, (count.get(p) ?? 0) + 1);
    const best = [...count].sort((a, b) => b[1] - a[1])[0];
    return best && best[1] > this.poses.length / 2 ? best[0] : "any";
  }

  draft(id: string, name: string, now = 0): HandMove {
    return { id, name, pose: this.pose, takes: this.takes.slice(0, MAX_TAKES), lib: "", t: now };
  }

  reset() {
    this.phase = "takes";
    this.takes = [];
    this.poses = [];
    this.cut.reset();
  }
}
