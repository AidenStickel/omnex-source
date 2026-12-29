// The Code page's progress card (owner, 2026-12-28: "i would like updates like how you work and claude works ... or
// atleast a progress bar tracker for omnex code side because right now it doesn't show like anything is
// building/working"). Plain code, no AI: reads the current turn's events, the live reply text and the thinking
// count, and says what the agent is doing now, the steps so far, a percentage when the agent keeps a to-do list,
// and the time since the turn started. Tests: tests/ui/codeProgress.test.mjs.

export interface PEvent {
  t: string;
  at?: number;
  id?: string;
  name?: string;
  summary?: string;
  ok?: boolean;
  ms?: number;
  todos?: { content: string; status: string; activeForm?: string }[];
}

export interface PInput {
  events: PEvent[];
  live: string;
  thinking: number;
  status: string;
  /** Runs on the home AI (slow first step). */
  home: boolean;
  model: string;
  now: number;
  filesChanged?: number;
  adds?: number;
  dels?: number;
}

export type StepState = "done" | "run" | "fail" | "todo";
export interface PStep {
  label: string;
  state: StepState;
}
export type Phase = "starting" | "reading" | "thinking" | "writing" | "tool" | "waiting" | "between" | "done" | "failed";
export interface Progress {
  phase: Phase;
  title: string;
  detail: string;
  /** 0–100 when the agent keeps a to-do list or the turn is over; null = keeps moving without a number. */
  pct: number | null;
  steps: PStep[];
  elapsedMs: number;
  words: number;
}

/** Tools that are bookkeeping, not steps (the to-do list itself, plan mode). */
const QUIET = new Set(["TodoWrite", "ExitPlanMode", "EnterPlanMode"]);

/** "m:ss", or "h:mm:ss" past an hour. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** A step's label: the tool's summary ("Write: index.html"), else its name. */
export function stepLabel(e: PEvent): string {
  const s = (e.summary ?? "").trim();
  return s || e.name || "A step";
}

/** The events of the current turn: everything after the last message you sent. */
export function turnOf(events: PEvent[]): PEvent[] {
  let i = events.length - 1;
  while (i >= 0 && events[i].t !== "user") i--;
  return events.slice(i + 1);
}

function startOf(events: PEvent[]): number | null {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].t === "user") return events[i].at ?? null;
  return null;
}

export function progress(p: PInput): Progress {
  const turn = turnOf(p.events);
  const start = startOf(p.events) ?? turn[0]?.at ?? p.now;
  const result = [...turn].reverse().find((e) => e.t === "result");
  const lastAt = turn.length ? turn[turn.length - 1].at ?? p.now : p.now;
  const running = p.status === "running" || p.status === "starting";
  const elapsedMs = running ? p.now - start : result?.ms ?? Math.max(0, lastAt - start);

  // Steps: the to-do list when there is one, else every tool used (done once its result came back).
  const todoEv = [...turn].reverse().find((e) => Array.isArray(e.todos) && e.todos.length);
  const tools = turn.filter((e) => e.t === "tool" && !QUIET.has(e.name ?? ""));
  const resultFor = (e: PEvent, i: number) => turn.slice(i + 1).find((r) => r.t === "toolResult" && (!e.id || !r.id || r.id === e.id));
  let steps: PStep[];
  let pct: number | null = null;
  if (todoEv?.todos) {
    steps = todoEv.todos.map((t) => ({ label: t.status === "in_progress" && t.activeForm ? t.activeForm : t.content, state: t.status === "completed" ? "done" : t.status === "in_progress" ? "run" : "todo" }));
    pct = Math.round((todoEv.todos.filter((t) => t.status === "completed").length / todoEv.todos.length) * 100);
  } else {
    steps = tools.map((e) => {
      const r = resultFor(e, turn.indexOf(e));
      return { label: stepLabel(e), state: r ? (r.ok === false ? "fail" : "done") : running ? "run" : "done" };
    });
  }
  const files = p.filesChanged ? ` · ${p.filesChanged} file${p.filesChanged === 1 ? "" : "s"} changed (+${p.adds ?? 0} −${p.dels ?? 0})` : "";
  const n = steps.length;
  const base = { steps, elapsedMs, words: words(p.live) };

  if (!running) {
    const failed = p.status === "failed" || result?.ok === false;
    return { ...base, phase: failed ? "failed" : "done", pct: failed ? pct : 100, title: failed ? `Stopped after ${clock(elapsedMs)}` : `Done in ${clock(elapsedMs)}`, detail: `${n} step${n === 1 ? "" : "s"}${files}` };
  }
  const last = [...turn].reverse().find((e) => e.t !== "text" && e.t !== "note");
  if (last?.t === "ask") {
    return { ...base, phase: "waiting", pct, title: "Waiting for you", detail: `Allow or deny: ${stepLabel(last)}` };
  }
  if (p.live.trim()) {
    return { ...base, phase: "writing", pct, title: "Writing…", detail: `${base.words} word${base.words === 1 ? "" : "s"} so far` };
  }
  if (last?.t === "tool" && !resultFor(last, turn.lastIndexOf(last))) {
    return { ...base, phase: "tool", pct, title: `Working: ${stepLabel(last)}`, detail: `Step ${Math.max(1, n)}` };
  }
  if (p.thinking > 0) {
    const w = Math.max(1, Math.round(p.thinking / 5));
    return { ...base, phase: "thinking", pct, title: "Thinking…", detail: `About ${w} word${w === 1 ? "" : "s"} of thinking so far` };
  }
  if (turn.some((e) => e.t === "toolResult" || e.t === "text")) {
    return { ...base, phase: "between", pct, title: "Reading the result and choosing the next step…", detail: `${n} step${n === 1 ? "" : "s"} done so far` };
  }
  if (p.home) {
    const slow = elapsedMs > 20 * 60_000 ? " Still going: that's normal for a big home model, and Stop is always there." : "";
    return { ...base, phase: "reading", pct, title: "Reading the instructions", detail: `${p.model || "The home AI"} is reading the coding tool's instructions (about 20,000 words) on this PC. The first step can take 5–15 minutes; later steps are quicker.${slow}` };
  }
  return { ...base, phase: "starting", pct, title: "Starting…", detail: "Usually a few seconds." };
}
