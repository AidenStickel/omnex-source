// 5.6: "mission control" briefing at the top of Overview, plus the two magic
// buttons: Daily digest (drafts a summary request of yesterday in chat) and
// Continue where I left off (reopens your last chat). Once a day, the first
// time Omnex opens, the briefing is also shown as a desktop notification.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, automation, center, formatUsd, NAVIGATE, requestOpenConversation, type Conversation, type ProviderUsage, type Task, type UsageSummary } from "../lib/api";

export const PREFILL_COMPOSER = "omnex:prefill-composer";
const DAY = 86_400_000;

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function until(ms: number): string {
  const d = ms - Date.now();
  if (d <= 0) return "now";
  const h = Math.floor(Math.ceil(d / 60_000) / 60);
  const m = Math.ceil(d / 60_000) % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export interface Briefing {
  doneOvernight: number;
  failed: number;
  waiting: number;
  limits: { label: string; resetAt: number }[];
  spentMonth: number;
  budget: number | null;
}

export function buildBriefing(tasks: Task[], usage: ProviderUsage[], summary: UsageSummary | null, now = Date.now()): Briefing {
  const since = now - 12 * 3_600_000;
  return {
    doneOvernight: (tasks ?? []).filter((t) => t.state === "completed" && (t.completedAt ?? 0) > since).length,
    failed: tasks.filter((t) => ["failed", "blocked", "unknown_submission"].includes(t.state)).length,
    waiting: tasks.filter((t) => ["queued", "ready", "waiting_limit"].includes(t.state)).length,
    limits: (Array.isArray(usage) ? usage : []).filter((u) => u.limit).map((u) => ({ label: u.label, resetAt: u.limit!.resetAt })),
    spentMonth: summary?.budget?.spentUsd ?? 0,
    budget: summary?.budget?.limitUsd ?? null,
  };
}

export function briefingText(b: Briefing): string {
  const parts = [
    `${b.doneOvernight} task${b.doneOvernight === 1 ? "" : "s"} finished overnight`,
    b.failed ? `${b.failed} need${b.failed === 1 ? "s" : ""} you` : null,
    `${b.waiting} waiting`,
    b.limits.length ? b.limits.map((l) => `${l.label} back in ${until(l.resetAt)}`).join(", ") : "every AI available",
    `${formatUsd(b.spentMonth)} spent this month${b.budget != null ? ` of ${formatUsd(b.budget)}` : ""}`,
  ];
  return parts.filter(Boolean).join(" · ") + ".";
}

/** The prompt the Daily digest button puts in the chat box. */
export function digestPrompt(convs: Conversation[], tasks: Task[], b: Briefing, now = Date.now()): string {
  const y0 = startOfToday() - DAY,
    y1 = startOfToday();
  const chats = convs.filter((c) => c.updatedAt >= y0 && c.updatedAt < (now > y1 ? now : y1)).slice(0, 25);
  const done = tasks.filter((t) => (t.completedAt ?? 0) >= y0).slice(0, 25);
  return [
    "Write my daily digest: a short briefing of what I worked on with AI since yesterday, what got done, what still needs me, and 3 suggested next steps.",
    "",
    `Chats since yesterday (${chats.length}): ${chats.map((c) => `"${c.title}" (${c.model}, ${c.messageCount} messages)`).join("; ") || "none"}.`,
    `Tasks finished (${done.length}): ${done.map((t) => t.title || t.prompt.slice(0, 60)).join("; ") || "none"}.`,
    `Still waiting: ${b.waiting}. Need me: ${b.failed}.`,
    `Spending this month: ${formatUsd(b.spentMonth)}${b.budget != null ? ` of a ${formatUsd(b.budget)} budget` : ""}.`,
  ].join("\n");
}

export function MissionControl() {
  const [b, setB] = useState<Briefing | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);

  useEffect(() => {
    void Promise.all([
      automation.tasks().catch(() => [] as Task[]),
      center.usageMeter().catch(() => [] as ProviderUsage[]),
      api.usageSummary().catch(() => null),
      api.conversations().catch(() => [] as Conversation[]),
    ]).then(([t, u, s, c]) => {
      const brief = buildBriefing(t, u, s);
      setB(brief);
      setTasks(t);
      setConvs(c);
      // Once a day: the briefing as a desktop notification (not the phone).
      const key = "omnex.briefingDay";
      const today = new Date().toDateString();
      try {
        if (localStorage.getItem(key) !== today) {
          localStorage.setItem(key, today);
          void invoke("briefing_notify", { title: "Omnex mission control", body: briefingText(brief) }).catch(() => {});
        }
      } catch {
        /* storage unavailable */
      }
    });
  }, []);

  const last = [...convs].sort((a, z) => z.updatedAt - a.updatedAt)[0];
  const go = (p: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: p }));

  return (
    <div className="card mission">
      <div className="row">
        <h3 className="grow">Mission control</h3>
        <span className="muted small">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</span>
      </div>
      <p className="mission-line">{b ? briefingText(b) : "Checking…"}</p>
      <div className="row wrap">
        <button
          className="btn btn-sm btn-primary"
          disabled={!b}
          onClick={() => {
            go("chat");
            window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: digestPrompt(convs, tasks, b!) })), 150);
          }}
          title="Puts a digest request with yesterday's chats, tasks and spending into the chat box; pick a model and send"
        >
          ✦ Daily digest
        </button>
        <button
          className="btn btn-sm"
          disabled={!last}
          onClick={() => {
            go("chat");
            window.setTimeout(() => requestOpenConversation(last!.id), 150);
          }}
          title={last ? `Reopen "${last.title}"` : "No chats yet"}
        >
          ↺ Continue where I left off{last ? `: ${last.title.slice(0, 32)}` : ""}
        </button>
      </div>
    </div>
  );
}
