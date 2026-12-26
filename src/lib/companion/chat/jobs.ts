// Companion chat (Part 1d): long jobs (Code sessions, agent runs, comparisons) run in the background with a small
// job list; you keep chatting and it tells you when each finishes. Pure (the alert is passed in): tests in
// tests/ui/companionChatJobs.test.mjs.

export type JobKind = "code" | "agent" | "compare" | "ai";
export type JobStatus = "running" | "needs" | "done" | "failed" | "stopped";

export interface Job {
  id: string;
  title: string;
  kind: JobKind;
  status: JobStatus;
  startedAt: number;
  endedAt: number | null;
  /** Live step line ("Opening Chrome…") or the result when it ended. */
  line: string;
  /** What "Open" opens: a Code session id, a conversation id. */
  ref: string | null;
}

export const FINISHED: JobStatus[] = ["done", "failed", "stopped"];
const KIND_NAME: Record<JobKind, string> = { code: "Code", agent: "Agent", compare: "Compare", ai: "AI" };
const STATUS_NAME: Record<JobStatus, string> = { running: "running", needs: "needs you", done: "done", failed: "failed", stopped: "stopped" };

/** "2 min", "45 s", "1 h 5 min". */
export function took(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

/** One row of the list: "Fix the build · Code · 3 min · running". */
export const jobRow = (j: Job, now: number) => [j.title, KIND_NAME[j.kind], took((j.endedAt ?? now) - j.startedAt), STATUS_NAME[j.status]].join(" · ");

/** What the companion says when a job ends. */
export function finishLine(j: Job): string {
  const t = j.title.length > 60 ? j.title.slice(0, 59) + "…" : j.title;
  if (j.status === "done") return `Done: ${t}.${j.line ? ` ${j.line}` : ""}`;
  if (j.status === "failed") return `That didn't work: ${t}.${j.line ? ` ${j.line}` : ""}`;
  if (j.status === "needs") return `${t} needs you.`;
  return `Stopped: ${t}.`;
}

let seq = 0;

/** The job list. `alert` runs once per job when it finishes or first needs you. */
export class JobList {
  jobs: Job[] = [];
  private subs = new Set<() => void>();
  private told = new Set<string>();
  private alert: (j: Job) => void;
  private now: () => number;
  constructor(alert: (j: Job) => void, now: () => number = () => Date.now()) {
    this.alert = alert;
    this.now = now;
  }

  subscribe(f: () => void): () => void {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  }

  add(p: { title: string; kind: JobKind; ref?: string | null; line?: string }): string {
    const id = `j${++seq}-${this.now().toString(36)}`;
    this.jobs = [{ id, title: p.title, kind: p.kind, status: "running" as JobStatus, startedAt: this.now(), endedAt: null, line: p.line ?? "", ref: p.ref ?? null }, ...this.jobs].slice(0, 30);
    this.emit();
    return id;
  }

  update(id: string, patch: Partial<Pick<Job, "status" | "line" | "ref" | "title">>) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) return;
    const ended = patch.status && FINISHED.includes(patch.status) && !FINISHED.includes(j.status);
    Object.assign(j, patch, ended ? { endedAt: this.now() } : {});
    this.jobs = [...this.jobs];
    const key = `${id}:${j.status}`;
    if ((ended || patch.status === "needs") && !this.told.has(key)) {
      this.told.add(key);
      this.alert(j);
    }
    this.emit();
  }

  finish(id: string, status: Exclude<JobStatus, "running" | "needs">, line = "") {
    this.update(id, { status, line });
  }

  running(): Job[] {
    return this.jobs.filter((j) => !FINISHED.includes(j.status));
  }

  clearDone() {
    this.jobs = this.jobs.filter((j) => !FINISHED.includes(j.status));
    this.emit();
  }

  private emit() {
    this.subs.forEach((f) => f());
  }
}

let alertHook: (j: Job) => void = () => {};
/** run.ts sets how finished jobs are announced (it loads with the first job). */
export const setJobAlert = (f: (j: Job) => void) => void (alertHook = f);
/** The one job list of the main window. */
export const jobs = new JobList((j) => alertHook(j));
