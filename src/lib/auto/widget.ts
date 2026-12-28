// Autonomy widget (owner, 2026-12-28): "a moveable button for omnex that I can move anywhere on my monitors that
// shows automation on or off with a toggle switch to enable or disable and information for what it's working on."
// The floating window's pure parts and typed calls: what the dot, label and line say for each reading, when turning
// it off asks first, and the expand / collapse rules. Rust: src-tauri/src/auto/widget.rs (window) and glance.rs
// (reading). Window: src/components/auto/AutoWidget.tsx. Tests: tests/ui/autoWidget.test.mjs, autoWidgetScreen.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import { agoIso, usagePct, type AutoStatusFile, type ReportKind } from "./api.ts";

/** Settings (device only). `widget`: "1" / "0" (default on). `widgetPos`: "x,y" physical pixels (Rust writes it). */
export const WIDGET_KEYS = { on: "device.auto.widget", pos: "device.auto.widgetPos" } as const;
/** The collapsed pill and the expanded card, CSS pixels. */
export const PILL = { w: 180, h: 40 } as const;
export const CARD_W = 300;
export const CARD_MAX_H = 520;
/** Hover this long on the pill to open the card; leave the card this long to close it (unless clicked open). */
export const HOVER_MS = 400;
export const LEAVE_MS = 700;
/** How often the open widget reads the files. */
export const POLL_MS = 3000;
/** A press that moves farther than this starts a drag instead of a click. */
export const DRAG_PX = 4;

export interface Brief { id: string; kind: ReportKind | string; title: string; at: string }

export interface Glance {
  rootFound: boolean;
  stopped: boolean;
  stop: { reason?: string | null; at?: string | null; by?: string | null; weeklyPct?: number | null } | null;
  waitBaseline: boolean;
  status: AutoStatusFile | null;
  recent: Brief[];
  approvals: number;
  problem: Brief | null;
  backup: string | null;
}

/** One Rust command (`auto_widget`, handlers.rs is at its size cap) with a step name. */
export const widget = {
  glance: () => invoke<Glance>("auto_widget", { op: "glance" }),
  show: (on: boolean) => invoke<boolean>("auto_widget", { op: on ? "show" : "hide" }),
  fit: (w: number, h: number) => invoke<null>("auto_widget", { op: "fit", w, h }),
  drag: () => invoke<null>("auto_widget", { op: "drag" }),
};

/** The switch's stored value: on unless "0", "false" or "off". */
export function widgetOn(v: string | null | undefined): boolean {
  return !["0", "false", "off"].includes(String(v ?? "").trim().toLowerCase());
}

/** Every status `state` the worker and the scripts write, in plain words. */
const STATE_TEXT: Record<string, string> = {
  idle: "Idle", working: "Working", checking: "Checking", building: "Building", testing: "Testing", "live-check": "Live check",
  benchmark: "Benchmark", "waiting-install": "Waiting to install", "backing-up": "Backing up", installing: "Installing",
  "health-check": "Health check", done: "Done", failed: "Failed", stopped: "Stopped", paused: "Paused", handoff: "Handed off",
  "rolling-back": "Rolling back", "lab-starting": "Starting Omnex Lab", "lab-running": "Omnex Lab running",
};
export const stateText = (s: string | null | undefined) => (s && STATE_TEXT[s]) || (s ? s.replace(/[-_]+/g, " ") : "Idle");

/** The update pipeline's busy states (amber). */
export const PIPELINE = new Set(["checking", "building", "testing", "live-check", "benchmark", "waiting-install", "backing-up", "installing", "health-check", "rolling-back", "lab-starting"]);
/** Turning it off during these asks first (the install is half done). */
export const INSTALL_STATES = new Set(["backing-up", "installing", "health-check", "rolling-back"]);

export type Tone = "on" | "off" | "wait" | "bad";
export type Kind = "missing" | "handoff" | "off" | "problem" | "approval" | "baseline" | "pipeline" | "working" | "idle";
export interface View { kind: Kind; tone: Tone; on: boolean; label: string; line: string }

const isHandoff = (g: Glance) => g.stopped && (g.stop?.reason === "handoff" || (!g.stop?.reason && g.status?.state === "handoff"));

/** What the widget says for a reading. On = no STOP file. The order: handoff, off, problem, approvals waiting,
 *  waiting for the golden baseline, the pipeline running, working, idle. */
export function view(g: Glance | null, now = Date.now()): View {
  if (!g) return { kind: "missing", tone: "off", on: false, label: "Automation", line: "Reading…" };
  const on = !g.stopped;
  const st: string | null = g.status?.state ?? null; // the scripts write more states than AutoState lists
  const task = g.status?.task?.trim() || "";
  if (isHandoff(g)) {
    const pct = usagePct(g.stop?.weeklyPct ?? g.status?.usageWeeklyPct) ?? 95;
    return { kind: "handoff", tone: "wait", on, label: "Paused: switch accounts", line: `Paused at ${pct}% weekly usage: switch accounts` };
  }
  if (!on) {
    const ago = agoIso(g.stop?.at, now);
    const who = g.stop?.by === "voice" ? " by voice" : g.stop?.reason && g.stop.reason !== "owner" ? ` (${g.stop.reason})` : "";
    return { kind: "off", tone: "off", on, label: "Off", line: `Stopped${who}${ago ? " " + ago : ""}. Nothing runs until you turn it on.` };
  }
  if (st === "failed" || g.problem) return { kind: "problem", tone: "bad", on, label: "Problem", line: g.problem?.title || task || "The last step failed. See the Autonomy page." };
  if (g.approvals > 0) return { kind: "approval", tone: "bad", on, label: "Needs your OK", line: `${g.approvals} waiting for your OK in the Inbox` };
  if (g.waitBaseline) return { kind: "baseline", tone: "wait", on, label: "Waiting for golden baseline", line: "Starts after the next install passes its checks and the baseline backup is taken." };
  if (st && PIPELINE.has(st)) return { kind: "pipeline", tone: "wait", on, label: stateText(st), line: task || "The update pipeline is running." };
  if (st === "working") return { kind: "working", tone: "on", on, label: "Working", line: task || "The worker is on a task." };
  return { kind: "idle", tone: "on", on, label: st && st !== "idle" ? stateText(st) : "On", line: task || (g.rootFound ? "Waiting for the next task." : "The worker hasn't run yet.") };
}

/** Turning it off asks first only in the middle of an install. */
export const confirmOff = (g: Glance | null) => !!g && !g.stopped && INSTALL_STATES.has(g.status?.state ?? "");

/** Expand / collapse. `pinned` = opened by a click (stays until clicked again, Esc or Hide). */
export interface Ex { open: boolean; pinned: boolean }
export type ExEvent = "click" | "hover" | "leave" | "close" | "ask";
export function expandNext(s: Ex, e: ExEvent): Ex {
  switch (e) {
    case "click": return s.open && s.pinned ? { open: false, pinned: false } : { open: true, pinned: true };
    case "hover": return s.open ? s : { open: true, pinned: false };
    case "leave": return s.pinned ? s : { open: false, pinned: false };
    case "ask": return { open: true, pinned: true }; // a confirm needs the card to stay
    case "close": return { open: false, pinned: false };
  }
}

/** The window's size for what is drawn: the pill, or the card (its measured height, capped). */
export function fitSize(open: boolean, cardH: number): { w: number; h: number } {
  if (!open) return { w: PILL.w, h: PILL.h };
  const h = Number.isFinite(cardH) && cardH > 0 ? Math.ceil(cardH) : 260;
  return { w: CARD_W, h: Math.min(CARD_MAX_H, Math.max(PILL.h, h)) };
}
