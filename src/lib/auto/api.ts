// Autonomy (owner, 2026-12-28): the window's side of the 24/7 worker. Typed calls to src-tauri/src/auto and the
// pure helpers the Autonomy page, the Home Stop chip, the Inbox card and voice share. Spec and file contract:
// docs/superpowers/specs/2026-12-28-autonomy.md. Tests: tests/ui/autonomy.test.mjs, tests/ui/autonomyScreen.test.mjs.
import { invoke } from "@tauri-apps/api/core";

/** Sent by Rust after a stop, resume, answer, script start or new reports. */
export const AUTO_EVENT = "omnex://auto";
/** Settings (device-only). Blank means the default. */
export const AUTO_KEYS = { root: "device.auto.root", backups: "device.auto.backups", scripts: "device.auto.scripts", repo: "device.auto.repo" } as const;
export const DEFAULT_ROOT = "G:\\OmnexWork\\auto";

export type AutoState = "idle" | "working" | "building" | "testing" | "waiting-install" | "installing" | "paused" | "stopped" | "handoff";
export type ReportKind = "change" | "approval" | "problem" | "install" | "backup" | "handoff" | "info";

export interface AutoReport {
  id: string;
  at: string;
  kind: ReportKind;
  title: string;
  body: string;
  commit?: string;
  version?: string;
  actions?: { id: "approve" | "decline" | "rollback" | "open"; label: string }[];
  /** The owner's answer to an approval, once given. */
  answer?: "approve" | "decline" | null;
}

export interface AutoStatusFile {
  state?: AutoState;
  task?: string;
  since?: string;
  usageWeeklyPct?: number;
  next?: string;
}

export interface AutoBackup {
  name: string;
  path: string;
  hasManifest: boolean;
  version: string | null;
  commit: string | null;
  at: string | null;
  reason: string | null;
  sizeBytes: number | null;
  files: number;
}

export interface AutoOverview {
  root: string;
  rootFound: boolean;
  backupsDir: string;
  stopped: boolean;
  stopInfo: { at?: string; by?: string } | null;
  status: AutoStatusFile | null;
  reports: AutoReport[];
  approvals: AutoReport[];
  backups: AutoBackup[];
  lab: Record<string, unknown> | null;
  scripts: { backup: boolean; rollback: boolean; lab: boolean };
}

export interface AutoQuick extends AutoStatusFile {
  stopped: boolean;
}

export const auto = {
  overview: () => invoke<AutoOverview>("auto_overview"),
  status: () => invoke<AutoQuick>("auto_status"),
  stop: (by: "button" | "voice" = "button") => invoke<boolean>("auto_stop", { by }),
  resume: () => invoke<boolean>("auto_resume"),
  answer: (id: string, answer: "approve" | "decline") => invoke<void>("auto_answer", { id, answer }),
  run: (what: "backup" | "rollback" | "lab", snapshot: string | null = null) => invoke<number>("auto_run", { what, snapshot }),
};

const LABELS: Record<AutoState, string> = {
  idle: "Idle",
  working: "Working",
  building: "Building",
  testing: "Testing",
  "waiting-install": "Waiting to install",
  installing: "Installing",
  paused: "Paused",
  stopped: "Stopped",
  handoff: "Handed off",
};

/** What the page shows as the state: STOP wins over whatever status.json says. */
export function stateLabel(state: string | undefined | null, stopped: boolean): string {
  if (stopped) return "Stopped";
  return state && state in LABELS ? LABELS[state as AutoState] : "Not running";
}

/** The tone of the state dot. */
export function stateTone(state: string | undefined | null, stopped: boolean): "ok" | "warn" | "bad" | "idle" {
  if (stopped || state === "stopped") return "bad";
  if (state === "paused" || state === "handoff" || state === "waiting-install") return "warn";
  if (state === "working" || state === "building" || state === "testing" || state === "installing") return "ok";
  return "idle";
}

/** The Home Stop chip shows only while the worker is busy (working, building or installing) and not stopped. */
export function showHomeStop(q: Pick<AutoQuick, "state" | "stopped"> | null): boolean {
  return !!q && !q.stopped && (q.state === "working" || q.state === "building" || q.state === "installing");
}

/** Weekly usage as a whole percent (0..100), or null when the worker hasn't said. */
export function usagePct(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
}

/** The owner's limit (2026-12-28, replaces 95%): the worker pauses near 70% of the weekly limit and goes on by itself
 *  after the reset. */
export const USAGE_CAP = 70;

const KIND_LABEL: Record<ReportKind, string> = { change: "Change", approval: "Needs your OK", problem: "Problem", install: "Installed", backup: "Backup", handoff: "Handoff", info: "Note" };
export const kindLabel = (k: string) => KIND_LABEL[k as ReportKind] ?? "Note";

/** "3 min ago" for an ISO time (empty for a bad one). */
export function agoIso(at: string | null | undefined, now = Date.now()): string {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function sizeText(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

/** The backup's reason in plain words. */
export function reasonLabel(r: string | null | undefined): string {
  if (!r) return "Backup";
  const map: Record<string, string> = { manual: "Backed up by you", daily: "Daily", "pre-update": "Before an update", update: "Before an update" };
  return map[r] ?? r.replace(/[-_]+/g, " ");
}

/** Whether Omnex Lab is running, read from lab\running.json. */
export function labRunning(lab: Record<string, unknown> | null | undefined): boolean {
  if (!lab) return false;
  return lab.running !== false;
}
