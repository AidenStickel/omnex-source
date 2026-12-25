// Downloads (owner's pick: Concept 1 "Steam Strip", docs/Omnex_Downloads_5_Concepts.pdf): one list for
// everything Omnex downloads. The backend (src-tauri/src/dltrack) runs one download at a time and sends
// `omnex://downloads` about four times a second. This file is the plain logic (no React, no Tauri):
// types, sizes, speeds, time left, the bar's text, the page's sections and the speed graph.
// Tests: tests/ui/downloads.test.mjs.

export const DOWNLOADS_PAGE = "downloads";
export const DOWNLOADS_EVENT = "omnex://downloads";
export const DOWNLOAD_DONE_EVENT = "omnex://download-done";
/** Window event for the voice ("voice says it"): detail `{ name, ok, error? }`. */
export const VOICE_DOWNLOAD_DONE = "omnex:download-done";

export type DlState = "queued" | "running" | "paused" | "failed" | "done" | "cancelled";
export type DlKind = "app" | "model" | "update" | "library" | "file";

export interface DlRetry {
  command: string;
  args: Record<string, unknown>;
  channel?: string;
}

export interface DlJob {
  id: string;
  kind: DlKind;
  source: string;
  key: string;
  name: string;
  total: number | null;
  done: number;
  speed: number;
  eta: number | null;
  pct: number | null;
  state: DlState;
  dest: string | null;
  error: string | null;
  phase: string | null;
  pausable: boolean;
  cancellable: boolean;
  capped: boolean;
  retry: DlRetry | null;
  queuedAt: number;
  startedAt: number | null;
  endedAt: number | null;
}

export interface DlSettings {
  limitMbps: number;
  pauseInGame: boolean;
  popup: boolean;
  sound: boolean;
}

export interface DlSnapshot {
  active: DlJob[];
  history?: DlJob[];
  net: number;
  peak: number;
  disk: number;
  held: boolean;
  settings: DlSettings;
}

export const EMPTY_SNAPSHOT: DlSnapshot = {
  active: [],
  history: [],
  net: 0,
  peak: 0,
  disk: 0,
  held: false,
  settings: { limitMbps: 0, pauseInGame: true, popup: true, sound: true },
};

/** Keeps the last history when an event leaves it out (it is sent only when it changed). */
export function mergeSnapshot(prev: DlSnapshot, next: DlSnapshot): DlSnapshot {
  return { ...next, history: next.history ?? prev.history ?? [] };
}

// ---------- numbers ----------

const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** 3.4 GB, 612 MB, 48 KB (decimal units, like download sites). */
export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n < 0) return "";
  let v = n;
  let u = 0;
  while (v >= 1000 && u < UNITS.length - 1) {
    v /= 1000;
    u++;
  }
  const digits = u === 0 || v >= 100 ? 0 : 1;
  return `${v.toFixed(digits)} ${UNITS[u]}`;
}

/** 24.6 MB/s; empty when nothing moves. */
export function formatSpeed(bps: number): string {
  return bps >= 1 ? `${formatBytes(bps)}/s` : "";
}

/** 55 s, 1 min 42 s, 2 h 5 min. */
export function formatDuration(secs: number | null | undefined): string {
  if (secs == null || !Number.isFinite(secs) || secs < 0) return "";
  const s = Math.round(secs);
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} min ${r} s` : `${m} min`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Percent done (0–100), from bytes when the size is known, else the reported percent. */
export function percentOf(j: Pick<DlJob, "total" | "done" | "pct" | "state">): number | null {
  if (j.state === "done") return 100;
  if (j.total && j.total > 0) return Math.max(0, Math.min(100, (j.done / j.total) * 100));
  return j.pct == null ? null : Math.max(0, Math.min(100, j.pct));
}

export const KIND_LABEL: Record<DlKind, string> = { app: "App", model: "AI model", update: "Omnex update", library: "Library", file: "File" };
export const kindLabel = (k: string) => KIND_LABEL[k as DlKind] ?? "File";

/** Where it came from, in plain words. */
export const SOURCE_LABEL: Record<string, string> = {
  installs: "Installs",
  models: "AI models",
  updater: "Omnex updates",
  versions: "Version switcher",
  library: "Library",
};
export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s;

/** A short icon text for a job (the first letters of its name). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  if (!words.length) return "⤓";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

// ---------- sections ----------

export interface DlSections {
  current: DlJob | null;
  upNext: DlJob[];
  failedPaused: DlJob[];
  finished: DlJob[];
}

export function sections(s: DlSnapshot): DlSections {
  const history = s.history ?? [];
  return {
    current: s.active.find((j) => j.state === "running") ?? null,
    upNext: s.active.filter((j) => j.state === "queued"),
    failedPaused: [...s.active.filter((j) => j.state === "paused"), ...history.filter((j) => j.state === "paused" || j.state === "failed")],
    finished: history.filter((j) => j.state === "done"),
  };
}

const DAY_MS = 86_400_000;
const startOfDay = (now: number) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Finished today and their total size. */
export function finishedToday(history: DlJob[], now: number): { count: number; bytes: number } {
  const from = startOfDay(now);
  const today = history.filter((j) => j.state === "done" && (j.endedAt ?? 0) >= from && (j.endedAt ?? 0) < from + DAY_MS);
  return { count: today.length, bytes: today.reduce((n, j) => n + (j.total ?? j.done), 0) };
}

/** "1 downloading · 5 up next · 1 paused · 2 failed · 7 finished today (2.7 GB)". */
export function summaryLine(s: DlSnapshot, now: number): string {
  const sec = sections(s);
  const paused = sec.failedPaused.filter((j) => j.state === "paused").length;
  const failed = sec.failedPaused.length - paused;
  const today = finishedToday(s.history ?? [], now);
  const parts = [
    sec.current ? "1 downloading" : "",
    sec.upNext.length ? `${sec.upNext.length} up next` : "",
    paused ? `${paused} paused` : "",
    failed ? `${failed} failed` : "",
    today.count ? `${today.count} finished today (${formatBytes(today.bytes)})` : "",
  ].filter(Boolean);
  if (s.held) parts.push("waiting for Game mode to end");
  return parts.length ? parts.join(" · ") : "Nothing downloading";
}

/** Rough time a queued download takes at today's speed. */
export function estimate(j: DlJob, speed: number): number | null {
  if (!j.total || speed < 1) return null;
  return Math.max(0, j.total - j.done) / speed;
}

// ---------- the bar ----------

export interface BarView {
  busy: boolean;
  name: string;
  pct: number | null;
  speed: string;
  left: string;
  more: number;
  /** "Nothing downloading", "Paused", "Waiting for Game mode"… */
  note: string;
  kind: DlKind | null;
}

/** "Unpacking" → "Unpacking…" (once). */
export const dots = (t: string) => (t.endsWith("…") ? t : `${t}…`);

export function barView(s: DlSnapshot): BarView {
  const sec = sections(s);
  const cur = sec.current;
  if (cur) {
    const left = formatDuration(cur.eta);
    return {
      busy: true,
      name: cur.name,
      pct: percentOf(cur),
      // After the last byte (unpacking, checking): say so, not a stuck 100% at 0 B/s.
      speed: cur.phase ? "" : formatSpeed(cur.speed),
      left: cur.phase ? dots(cur.phase) : left ? `${left} left` : "",
      more: s.active.length - 1,
      note: "",
      kind: cur.kind,
    };
  }
  const waiting = s.active.length;
  const last = (s.history ?? [])[0];
  const note = s.held && waiting ? "Waiting for Game mode to end" : waiting ? "Paused" : last ? `${last.state === "done" ? "Finished" : last.state === "failed" ? "Failed" : "Stopped"}: ${last.name}` : "Nothing downloading";
  return { busy: false, name: "", pct: null, speed: "", left: "", more: waiting, note, kind: null };
}

// ---------- speed limit ----------

export const LIMITS: { mbps: number; label: string }[] = [
  { mbps: 0, label: "No speed limit" },
  { mbps: 1, label: "1 MB/s" },
  { mbps: 2, label: "2 MB/s" },
  { mbps: 5, label: "5 MB/s" },
  { mbps: 10, label: "10 MB/s" },
  { mbps: 25, label: "25 MB/s" },
  { mbps: 50, label: "50 MB/s" },
];

export const limitLabel = (mbps: number) => LIMITS.find((l) => l.mbps === mbps)?.label ?? `${mbps} MB/s`;

// ---------- the speed graph ----------

export interface Sample {
  at: number;
  net: number;
  disk: number;
}

/** Ten minutes of one-a-second readings. */
export const GRAPH_SPAN_MS = 10 * 60_000;

/** Adds a reading and drops ones older than the span. */
export function pushSample(list: Sample[], s: Sample, span = GRAPH_SPAN_MS): Sample[] {
  const out = list.filter((x) => s.at - x.at <= span);
  out.push(s);
  return out;
}

/** SVG line and filled area for one series, oldest left, `now` at the right edge. */
export function graphPaths(list: Sample[], key: "net" | "disk", w: number, h: number, now: number, max: number, span = GRAPH_SPAN_MS): { line: string; area: string } {
  if (!list.length || max <= 0) return { line: "", area: "" };
  const pts = list.map((s) => {
    const x = Math.max(0, Math.min(w, w - ((now - s.at) / span) * w));
    const y = h - Math.max(0, Math.min(1, s[key] / max)) * h;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = "M" + pts.join(" L");
  const first = pts[0].split(",")[0];
  const last = pts[pts.length - 1].split(",")[0];
  return { line, area: `${line} L${last},${h} L${first},${h} Z` };
}

/** A round top for the graph's scale (MB/s steps). */
export function graphMax(list: Sample[]): number {
  const top = Math.max(0, ...list.map((s) => Math.max(s.net, s.disk)));
  if (top <= 0) return 1_000_000;
  const mb = top / 1_000_000;
  const step = mb <= 5 ? 1 : mb <= 20 ? 5 : mb <= 100 ? 10 : 50;
  return Math.ceil((mb * 1.1) / step) * step * 1_000_000;
}

/** Bytes downloaded today: finished today plus what is moving now. */
export function totalToday(s: DlSnapshot, now: number): number {
  return finishedToday(s.history ?? [], now).bytes + s.active.reduce((n, j) => n + j.done, 0);
}

// ---------- actions ----------

/** How Retry or Resume runs a job: the live queue's resume, or its own command again. */
export function resumeCall(j: DlJob): { kind: "control" } | { kind: "retry"; command: string; args: Record<string, unknown>; channel?: string } | null {
  if (j.state === "paused" && j.endedAt == null) return { kind: "control" };
  if (!j.retry) return null;
  return { kind: "retry", command: j.retry.command, args: { ...j.retry.args }, channel: j.retry.channel };
}

/** Time taken, for the Finished list. */
export function took(j: DlJob): string {
  if (j.startedAt == null || j.endedAt == null) return "";
  return formatDuration((j.endedAt - j.startedAt) / 1000);
}

/** "10:42 AM". */
export function clock(ms: number | null): string {
  if (ms == null) return "";
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Checked when done: Omnex's own downloads (SHA-256 or signature), the updater (signature) and Ollama (digests). */
export function verified(j: DlJob): boolean {
  return j.state === "done" && (j.capped || j.source === "updater" || j.source === "models");
}
