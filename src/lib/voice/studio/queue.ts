// Voice Studio: the batch queue for whole scripts (tests: tests/ui/voiceStudioTakes.test.mjs).
// Plain data, so it is saved with the project and survives a restart (it comes back paused).

export type QueueState = "idle" | "running" | "pausing" | "paused" | "stopped" | "done";
export type ItemStatus = "waiting" | "running" | "done" | "failed" | "skipped";

export interface Queue {
  state: QueueState;
  items: { lineId: string; status: ItemStatus }[];
  /** Seconds each finished line took, for the time-left estimate. */
  durations: number[];
}

export function newQueue(lineIds: string[]): Queue {
  return { state: lineIds.length ? "idle" : "done", items: lineIds.map((lineId) => ({ lineId, status: "waiting" })), durations: [] };
}

export function startQueue(q: Queue): Queue {
  return q.state === "idle" || q.state === "paused" ? { ...q, state: "running" } : q;
}

export function pauseQueue(q: Queue): Queue {
  if (q.state !== "running") return q;
  return { ...q, state: q.items.some((i) => i.status === "running") ? "pausing" : "paused" };
}

export function resumeQueue(q: Queue): Queue {
  if (q.state === "paused") return { ...q, state: "running" };
  if (q.state === "pausing") return { ...q, state: "running" };
  return q;
}

export function cancelQueue(q: Queue): Queue {
  return { ...q, state: "stopped", items: q.items.map((i) => (i.status === "waiting" ? { ...i, status: "skipped" } : i)) };
}

/** Takes the next waiting line while running; returns it (or null). */
export function nextItem(q: Queue): [Queue, string | null] {
  if (q.state !== "running" || q.items.some((i) => i.status === "running")) return [q, null];
  const idx = q.items.findIndex((i) => i.status === "waiting");
  if (idx < 0) return [{ ...q, state: "done" }, null];
  const items = q.items.map((i, k) => (k === idx ? { ...i, status: "running" as ItemStatus } : i));
  return [{ ...q, items }, q.items[idx].lineId];
}

export function finishItem(q: Queue, lineId: string, ok: boolean, seconds: number): Queue {
  const items = q.items.map((i) => (i.lineId === lineId && i.status === "running" ? { ...i, status: (ok ? "done" : "failed") as ItemStatus } : i));
  const durations = Number.isFinite(seconds) && seconds >= 0 ? [...q.durations, seconds] : q.durations;
  let state = q.state;
  if (state === "pausing") state = "paused";
  if (state === "running" && !items.some((i) => i.status === "waiting" || i.status === "running")) state = "done";
  return { ...q, items, durations, state };
}

/** After a restart: a line that was being made runs again, and the queue waits for Resume. */
export function restoreQueue(q: Queue): Queue {
  const items = q.items.map((i) => (i.status === "running" ? { ...i, status: "waiting" as ItemStatus } : i));
  const state: QueueState = q.state === "running" || q.state === "pausing" ? "paused" : q.state;
  return { ...q, items, state };
}

/** Puts failed lines back in line. */
export function retryFailed(q: Queue): Queue {
  const items = q.items.map((i) => (i.status === "failed" ? { ...i, status: "waiting" as ItemStatus } : i));
  return { ...q, items, state: q.state === "done" || q.state === "stopped" ? "paused" : q.state };
}

export function progress(q: Queue): { done: number; failed: number; total: number; pct: number; etaSeconds: number | null } {
  const done = q.items.filter((i) => i.status === "done").length;
  const failed = q.items.filter((i) => i.status === "failed").length;
  const total = q.items.length;
  const left = q.items.filter((i) => i.status === "waiting" || i.status === "running").length;
  const avg = q.durations.length ? q.durations.reduce((s, d) => s + d, 0) / q.durations.length : null;
  return { done, failed, total, pct: total ? Math.round(((done + failed) / total) * 100) : 100, etaSeconds: avg === null ? null : Math.round(avg * left) };
}

export function formatEta(s: number): string {
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}

/** "[#####-----] 50% · 2 of 4 · about 30 s left" (the owner asked for a text bar and time left on every task). */
export function progressBar(q: Queue, width = 20): string {
  const p = progress(q);
  const filled = Math.round((p.pct / 100) * width);
  const eta = p.etaSeconds !== null && p.done + p.failed < p.total ? ` · about ${formatEta(p.etaSeconds)} left` : "";
  return `[${"#".repeat(filled)}${"-".repeat(width - filled)}] ${p.pct}% · ${p.done + p.failed} of ${p.total}${eta}`;
}
