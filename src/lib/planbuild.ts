// N184 Plan in the cloud, build at home: the labels the Plan and build card shows.
// Pure functions (tested in tests/ui/planbuild.test.mjs). The run itself is Rust (planbuild.rs).

export interface Who { providerId: string; model: string; kind: "local" | "cloud" | "mock" | string }

export interface Attempt { by: "builder" | "planner" | string; providerId: string; model: string; pass: boolean; note: string }

export interface StepRun {
  n: number;
  step: { files: string[]; newFiles: string[]; change: string; checkText: string };
  state: "waiting" | "building" | "done" | "failed" | string;
  doneBy: "builder" | "planner" | "";
  attempts: Attempt[];
}

export interface Savings {
  spentUsd: number;
  allPlannerUsd: number | null;
  savedUsd: number | null;
  cloudTokens: number;
  allPlannerCloudTokens: number;
  cloudCalls: number;
  homeCalls: number;
  steps: number;
  builtByBuilder: number;
  builtByPlanner: number;
}

export interface PlanBuildRun {
  id: string;
  task: string;
  planner: Who;
  builder: Who;
  state: "planning" | "building" | "done" | "failed" | "stopped" | "refused" | string;
  note: string;
  steps: StepRun[];
  savings: Savings;
  folder: string;
  branch: string;
  startedAt: number;
  endedAt: number | null;
}

export function money(usd: number): string {
  if (usd <= 0) return "$0";
  if (usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

/** One line: dollars saved, steps built at home and cloud plan use against an all-planner run. */
export function savingsLine(s: Savings): string {
  const parts: string[] = [];
  if (s.savedUsd != null) parts.push(`Saved ${money(s.savedUsd)} (spent ${money(s.spentUsd)})`);
  else parts.push(`Spent ${money(s.spentUsd)}`);
  if (s.steps > 0) parts.push(`${s.builtByBuilder} of ${s.steps} steps built at home`);
  if (s.allPlannerCloudTokens > 0) {
    const pct = Math.round((s.cloudTokens / s.allPlannerCloudTokens) * 100);
    parts.push(`cloud plan use ${pct}% of an all-cloud run`);
  } else if (s.cloudCalls === 0) {
    parts.push("nothing sent to the cloud");
  }
  return parts.join(" · ");
}

export function stepTag(s: StepRun): { label: string; tone: "ok" | "bad" | "muted" | "run" } {
  if (s.state === "done") return { label: s.doneBy === "planner" ? "✓ Planner" : "✓ Home", tone: "ok" };
  if (s.state === "failed") return { label: "✗ Failed", tone: "bad" };
  if (s.state === "building") {
    const fails = s.attempts.filter((a) => !a.pass).length;
    return { label: fails > 0 ? `Trying again (${fails} failed)` : "Building…", tone: "run" };
  }
  return { label: "Waiting", tone: "muted" };
}

export const RUN_LABEL: Record<string, string> = {
  planning: "Planning…",
  building: "Building…",
  done: "Done ✓",
  failed: "Failed",
  stopped: "Stopped",
  refused: "Not started",
};

export function runLabel(state: string): string {
  return RUN_LABEL[state] ?? state;
}

export function isActive(r: PlanBuildRun): boolean {
  return r.state === "planning" || r.state === "building";
}
