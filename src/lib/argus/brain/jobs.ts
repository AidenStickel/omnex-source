// Argus JARVIS brain (owner, 2026-12-28: "big goals, he plans", "runs things in the background", "hours, with
// check-ins"): goals and background jobs. A goal ("get my game ready to show", "clean up my downloads") gets a short
// spoken plan, starts after ~3 s unless the owner objects, and runs as a background job with its own HUD panel while
// Argus stays free to talk; he reports when it's done and asks at key decisions (anything risky). Several jobs run
// at once; two that would fight over the same thing (the sound, the windows, the screen, the coding agent) queue.
// Pure. Tests: tests/ui/brainJobs.test.mjs.

/** A request for a whole job rather than one action. */
const GOAL = /^(?:(?:can you|could you|would you|please|i need you to|i want you to|go ahead and|argus)\s+)*(?:get (?:my |the |everything )?.{2,40} ready|clean ?up|clear out|organi[sz]e|tidy(?: up)?|sort (?:out|through)|set up|prepare|go through|research|look into|find out (?:all|everything)|plan (?:my|a|the|out)|figure out|make sure|back up|update all|check (?:all|every)|work on|finish)\b/i;
const BACKGROUND = /\b(?:in the background|while i(?:'m| am)?|when you (?:get|have) a (?:chance|minute)|take your time|no rush)\b/i;

export function isGoal(text: string): boolean {
  const t = text.trim();
  return t.split(/\s+/).length >= 3 && (GOAL.test(t) || BACKGROUND.test(t));
}

/** Words that stop a plan before it starts. */
export const objects = (text: string) => /^(?:no|nope|stop|wait|hold on|hang on|don'?t|do not|cancel|not now|never ?mind|actually no)\b/i.test(text.trim());

export const PLAN_SYSTEM = [
  "You plan a job for Argus, an assistant on the owner's Windows PC. Write 2 to 6 short steps, in order, each a few words (\"open the game project\", \"run the tests\").",
  "Use only what these abilities can do:",
];
export const PLAN_FORMAT = { type: "object", properties: { steps: { type: "array", items: { type: "string", maxLength: 80 }, minItems: 1, maxItems: 6 } }, required: ["steps"] };

/** The plan in the model's JSON answer (null when it isn't one). */
export function parsePlan(raw: string | null): string[] | null {
  try {
    const v = JSON.parse(String(raw ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "")) as { steps?: unknown };
    const steps = (Array.isArray(v.steps) ? v.steps : []).map((x) => String(x).replace(/\s+/g, " ").trim().replace(/[.]+$/, "")).filter(Boolean).slice(0, 6);
    return steps.length ? steps.map((x) => x.slice(0, 80)) : null;
  } catch {
    return null;
  }
}

/** "Here's the plan, sir: first …, then …, and finally …. Starting now unless you object." */
export function planLine(steps: string[], sir: string): string {
  const l = steps.map((x) => x.charAt(0).toLowerCase() + x.slice(1));
  const body = l.length === 1 ? l[0] : l.length === 2 ? `first ${l[0]}, then ${l[1]}` : `first ${l[0]}, then ${l.slice(1, -1).join(", then ")}, and finally ${l[l.length - 1]}`;
  return `Here's the plan${sir}: ${body}. Starting in a moment unless you object.`;
}

/** The plan as instructions for the job's loop. */
export const planHint = (steps: string[]) => `This is a background job. The plan: ${steps.map((x, i) => `${i + 1}. ${x}`).join(" ")}. Do each step with the tools, then report briefly what was done.`;

// ---------- jobs ----------

export type JobState = "planning" | "queued" | "running" | "done" | "failed" | "cancelled";
export interface Job {
  id: number;
  said: string;
  plan: string[];
  /** What it would use that another job mustn't use at the same time. */
  uses: string[];
  state: JobState;
  lines: string[];
  at: number;
}

const USES: Record<string, string> = {
  change_volume: "sound", set_volume: "sound", mute_sound: "sound", media_control: "sound", play_music: "sound", spotify_queue: "sound", spotify_like: "sound", spotify_shuffle: "sound",
  close_app: "windows", close_other_windows: "windows", window_control: "windows", snap_window: "windows", show_desktop: "windows", focus_app: "windows",
  argus_hands: "screen", do_argus_hands: "screen", press: "screen", type_text: "screen", press_keys: "screen",
  build_something: "code", tell_code_agent: "code", open_code_session: "code",
  pc_lights: "lights", home_device: "home", performance_mode: "gpu",
};
/** The things a job would use, from the abilities its steps need. */
export const usesOf = (abilities: (string | undefined | null)[]) => [...new Set(abilities.map((a) => (a ? USES[a] : undefined)).filter((x): x is string => !!x))];

export class JobBoard {
  jobs: Job[] = [];
  private next = 1;
  add(said: string, plan: string[], uses: string[], at: number): Job {
    const j: Job = { id: this.next++, said, plan, uses, state: "queued", lines: plan.map((p) => `· ${p}`), at };
    this.jobs.push(j);
    if (this.jobs.length > 30) this.jobs = this.jobs.filter((x) => x.state === "queued" || x.state === "running").concat(this.jobs.filter((x) => x.state !== "queued" && x.state !== "running").slice(-10));
    return j;
  }
  running = () => this.jobs.filter((j) => j.state === "running");
  /** Free to start now: nothing running uses the same thing. */
  canStart = (j: Job) => !this.running().some((r) => r.uses.some((u) => j.uses.includes(u)));
  /** Queued jobs that may start now, oldest first (and not fighting each other). */
  startable(): Job[] {
    const out: Job[] = [];
    for (const j of this.jobs.filter((x) => x.state === "queued")) {
      if (this.canStart(j) && !out.some((o) => o.uses.some((u) => j.uses.includes(u)))) out.push(j);
    }
    return out;
  }
  cancelAll(): number {
    let n = 0;
    for (const j of this.jobs) if (j.state === "queued" || j.state === "running") (j.state = "cancelled"), n++;
    return n;
  }
  /** "Two jobs running, one waiting." */
  status(): string {
    const r = this.running().length, q = this.jobs.filter((j) => j.state === "queued").length;
    if (!r && !q) return "No jobs running.";
    return [r ? `${r} job${r > 1 ? "s" : ""} running (${this.running().map((j) => j.said).join("; ")})` : "", q ? `${q} waiting` : ""].filter(Boolean).join(", ") + ".";
  }
}
