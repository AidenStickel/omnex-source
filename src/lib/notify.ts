// Notification center (4.7.0): typed wrappers and helpers.

import { invoke } from "@tauri-apps/api/core";

export type NotificationKind = "update" | "usage_low" | "usage_out" | "usage_reset" | "task" | "sync" | "info" | "agent_waiting" | "agent_done" | "pace" | "context" | "spike" | "weekly" | "reset" | "server"
  // 5.12: kinds the backend already pushed (USE-01).
  | "usage_fast" | "scheduled" | "report" | "heat" | "chrome" | "chrome_wait" | "chrome_watch" | "handoff" | "files" | "reimport" | "budget"
  // One-press local AI setup: finished, or better models found (asks first).
  | "models"
  // Autonomy: the 24/7 worker's every-change notes (quiet) and approvals / problems (needs you).
  | "auto" | "auto_needs";

export interface OmnexNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  providerId: string | null;
  resetAt: number | null;
  createdAt: number;
  read: boolean;
}

export const NOTIFICATION_EVENT = "omnex://notification";
/**
 * 5.12 (USE-03): a task waits on you only while it is blocked for an approval (the approval
 * gate or its cost cap). Finished tasks never match, even after "approved" resets per send.
 */
export function awaitingApproval(t: { state: string; approved: boolean; statusNote: string | null }) {
  return t.state === "blocked" && !t.approved && (t.statusNote ?? "").startsWith("Waiting for your approval");
}

/** 5.12: emitted after mark-read or clear so the bell and the Inbox stay in step. */
export const NOTIFICATIONS_CHANGED_EVENT = "omnex://notifications-changed";

export const notifications = {
  list: (limit = 200) => invoke<OmnexNotification[]>("notifications_list", { limit }),
  unread: () => invoke<number>("notifications_unread"),
  markRead: (id: string | null) => invoke<void>("notifications_mark_read", { id }),
  clear: () => invoke<void>("notifications_clear"),
  add: (kind: "update" | "info", title: string, body: string) => invoke<void>("notification_add", { kind, title, body }),
};

export const KIND_ICON: Record<NotificationKind, string> = {
  update: "⬆",
  usage_low: "◔",
  usage_out: "⛔",
  usage_reset: "✓",
  task: "⟳",
  sync: "⇅",
  info: "ℹ",
  agent_waiting: "✋",
  agent_done: "✓",
  pace: "↗",
  context: "◑",
  spike: "⚡",
  weekly: "▥",
  reset: "⏰",
  server: "🛡",
  usage_fast: "↗",
  scheduled: "⏱",
  report: "▥",
  heat: "🌡",
  chrome: "🌐",
  chrome_wait: "✋",
  chrome_watch: "👁",
  handoff: "📱",
  files: "📎",
  reimport: "⟲",
  budget: "$",
  models: "◆",
  auto: "⟲",
  auto_needs: "✋",
};

/** Days / hours / minutes / seconds until `ms` (all zero once passed). */
export function splitCountdown(ms: number, now = Date.now()) {
  let s = Math.max(0, Math.floor((ms - now) / 1000));
  const days = Math.floor(s / 86400);
  s -= days * 86400;
  const hours = Math.floor(s / 3600);
  s -= hours * 3600;
  const minutes = Math.floor(s / 60);
  const seconds = s - minutes * 60;
  return { days, hours, minutes, seconds, done: ms <= now };
}

export function timeAgo(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}
