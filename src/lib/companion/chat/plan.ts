// Companion chat (Part 1d): multi-step jobs show the plan, then go unless changed within a few seconds. Risky
// steps still ask when they run (voice control's own confirm). Pure (timers passed in): tests in
// tests/ui/companionChatPlan.test.mjs.

export const PLAN_SECS = 4;

export interface PlanStep {
  text: string;
  /** Asks before it runs (delete, send, buy, power…). */
  risky: boolean;
}

export type PlanState = "waiting" | "going" | "changed" | "cancelled";

export interface Timers {
  set: (f: () => void, ms: number) => unknown;
  clear: (t: unknown) => void;
  now: () => number;
}

const realTimers: Timers = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>), now: () => Date.now() };

/** One plan waiting to run. `go` runs once: when the countdown ends, or on "Go now". */
export class PlanGate {
  state: PlanState = "waiting";
  readonly endsAt: number;
  readonly steps: PlanStep[];
  private t: unknown;
  private go: () => void;
  private timers: Timers;
  constructor(steps: PlanStep[], secs: number, go: () => void, timers: Timers = realTimers) {
    this.steps = steps;
    this.go = go;
    this.timers = timers;
    const ms = Math.max(0, secs) * 1000;
    this.endsAt = timers.now() + ms;
    this.t = timers.set(() => this.fire(), ms);
  }

  /** Whole seconds left on the countdown (0 once it stopped). */
  left(): number {
    return this.state === "waiting" ? Math.max(0, Math.ceil((this.endsAt - this.timers.now()) / 1000)) : 0;
  }

  get risky(): boolean {
    return this.steps.some((s) => s.risky);
  }

  goNow() {
    this.fire();
  }

  /** "Change": stops the countdown; the plan waits for an edit (nothing runs). */
  change() {
    if (this.state !== "waiting") return;
    this.timers.clear(this.t);
    this.state = "changed";
  }

  cancel() {
    if (this.state === "going") return;
    this.timers.clear(this.t);
    this.state = "cancelled";
  }

  private fire() {
    if (this.state !== "waiting" && this.state !== "changed") return;
    this.timers.clear(this.t);
    this.state = "going";
    this.go();
  }
}

/** The plan in one line for the chat ("Plan: open Chrome → search cats → open Notes"). */
export const planLine = (steps: PlanStep[]) => `Plan: ${steps.map((s) => s.text + (s.risky ? " (asks first)" : "")).join(" → ")}`;
