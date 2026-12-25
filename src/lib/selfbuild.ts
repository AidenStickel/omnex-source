// N208 Build itself (Omnex Next): the page's types and plain helpers. Rust (src-tauri/src/selfbuild) runs the
// loop, keeps the log and does Keep and Undo; these only turn its numbers into short labels, and list the pages
// a Next copy opens when it checks itself. Run the tests: node --test tests/ui

export type JobState = "found" | "working" | "next" | "waiting" | "thrown" | "kept" | "undone";

export type Row = {
  id: string;
  kind: string;
  lane: string;
  title: string;
  why: string;
  score: number;
  size: number;
  state: JobState;
  branch: string;
  commitId: string;
  proof: string;
  pictures: string[];
  ai: string;
  minutes: number;
  cost: number;
  tries: number;
  goal: string;
  createdAt: number;
  updatedAt: number;
};

export type SlotInfo = { commit: string; at: number; pictures: string[] };
export type Slots = {
  live: "a" | "b" | null;
  a: SlotInfo | null;
  b: SlotInfo | null;
  building: "a" | "b" | null;
  updates: number;
  failedUpdates: number;
  lastError: string;
};

export type Config = {
  folder: string;
  source: string;
  base: string;
  ownerBranch: string;
  reserve: number;
  moneyWeek: number;
  claudePerDay: number;
  jobMinutes: number;
  freeGb: number;
  cpuPercent: number;
  autoMove: boolean;
  homeUrl: string;
  homeModel: string;
};

export type SelfBuildStatus = {
  on: boolean;
  running: boolean;
  now: string;
  onSince: number;
  setUp: boolean;
  todayKept: number;
  todayThrown: number;
  ready: Row[];
  recent: Row[];
  slots: Slots;
  config: Config;
  nextFolder: string;
  dataFolder: string;
  canOpen: boolean;
  keptTotal: number;
  undoneTotal: number;
  testCopy: boolean;
};

export const STATE_LABEL: Record<JobState, string> = {
  found: "Found",
  working: "Working",
  next: "Kept in Next",
  waiting: "Ready for you",
  thrown: "Thrown away",
  kept: "In your Omnex",
  undone: "Undone",
};

/** "On for 2 days", "On for 3 hours", "On for 5 minutes". */
export function onFor(since: number, now = Date.now()): string {
  if (!since) return "";
  const m = Math.max(0, Math.floor((now - since) / 60_000));
  if (m >= 2 * 24 * 60) return `On for ${Math.floor(m / (24 * 60))} days`;
  if (m >= 120) return `On for ${Math.floor(m / 60)} hours`;
  if (m >= 60) return "On for 1 hour";
  return `On for ${m} minute${m === 1 ? "" : "s"}`;
}

/** "Today: 3 kept in Next, 1 thrown away". */
export function todayLine(kept: number, thrown: number): string {
  return `Today: ${kept} kept in Next, ${thrown} thrown away`;
}

/** The limits line at the bottom of the page. */
export function limitsLine(c: Config): string {
  return `Limits: ${c.reserve}% of my plan kept for me · ${c.claudePerDay} Claude jobs a day · ${c.jobMinutes} minutes a job · ${c.freeGb} GB free`;
}

/** Which slot Next runs from, in plain words. */
export function slotLine(s: Slots): string {
  if (!s.live) return "Next hasn't been built yet. It builds after three kept changes.";
  const other = s.live === "a" ? "B" : "A";
  return `Next runs from slot ${s.live.toUpperCase()}. A new build goes into slot ${other}; slot ${s.live.toUpperCase()} stays as the last good version.`;
}

/** Keep and Undo for a row: what the buttons do, or why they can't. */
export function actions(r: Row): { keep: boolean; undo: boolean } {
  return { keep: r.state === "next" || r.state === "waiting", undo: r.state === "next" || r.state === "waiting" || r.state === "kept" };
}

/** New ideas get a mark of their own. */
export function isNewIdea(r: Row): boolean {
  return r.kind === "idea" || r.lane === "new";
}

/** Every page a Next copy opens once when it checks itself: each hub and each of its tabs, in order, once. */
export function tourPages(hubs: { id: string; tabs?: { id: string }[] }[]): string[] {
  const out: string[] = [];
  for (const h of hubs) for (const t of h.tabs ?? [{ id: h.id }]) if (!out.includes(t.id)) out.push(t.id);
  return out;
}

/**
 * The page check a Next copy runs on itself: opens each page for a moment, then reports the errors seen while it
 * was open (Rust adds a picture of the window). Dependencies come in so tests can run it without a window.
 */
export async function selfCheckTour(deps: {
  pages: string[];
  go: (page: string) => void;
  wait: (ms: number) => Promise<void>;
  takeErrors: () => string[];
  report: (page: string, errors: string[]) => Promise<void>;
  ms?: number;
}): Promise<number> {
  let bad = 0;
  for (const p of deps.pages) {
    deps.takeErrors();
    deps.go(p);
    await deps.wait(deps.ms ?? 2500);
    const errors = deps.takeErrors();
    if (errors.length) bad++;
    await deps.report(p, errors);
  }
  return bad;
}
