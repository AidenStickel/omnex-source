// Live status for the Orbit chips and the Workbench status bar / bottom panel:
// queued automation tasks, the next usage-limit reset, cloud sync and budget.
// Every call fails soft so the shell renders without a backend (browser preview).

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, automation, center, countdown, onAutomationChanged, type BudgetStatus, type Task } from "./api";
import { account, SYNC_CHANGED, type AuthStatus } from "./account";

export interface ShellStatus {
  queued: number;
  /** Earliest future usage-limit reset (ms epoch), if any provider is limited. */
  limitResetAt: number | null;
  limitLabel: string | null;
  sync: { label: string; ok: boolean; title: string };
  budget: BudgetStatus | null;
  tasks: Task[];
}

const WAITING = ["queued", "ready", "waiting_limit", "submitting", "running"];

function syncInfo(a: AuthStatus | null): ShellStatus["sync"] {
  if (!a || !a.signedIn) return { label: "Local only", ok: true, title: "Not signed in: data stays on this computer." };
  if (a.localAccount) return { label: "Local account", ok: true, title: "Account stored only on this computer." };
  switch (a.sync.state) {
    case "syncing":
      return { label: "Syncing", ok: true, title: "Sync in progress." };
    case "error":
      return { label: "Sync error", ok: false, title: a.sync.lastError ?? "Sync failed." };
    case "offline":
      return { label: "Sync paused", ok: false, title: "Offline: sync resumes when you go online." };
    case "off":
      return { label: "Sync off", ok: false, title: "Cloud sync is off." };
    default:
      if (a.sync.notice) return { label: "Sync warning", ok: false, title: a.sync.notice };
      return {
        label: a.sync.pending > 0 ? `${a.sync.pending} to sync` : "Synced",
        ok: true,
        title: a.sync.lastSyncAt ? `Last synced ${new Date(a.sync.lastSyncAt).toLocaleString()}` : "Synced",
      };
  }
}

export function useShellStatus(opts: { tasks?: boolean } = {}): ShellStatus {
  const [queued, setQueued] = useState(0);
  const [limit, setLimit] = useState<{ at: number; label: string } | null>(null);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [, setTick] = useState(0);
  const wantTasks = !!opts.tasks;

  useEffect(() => {
    const loadAuto = () => {
      automation
        .status()
        .then((s) => setQueued(WAITING.reduce((n, k) => n + (s.counts[k] ?? 0), 0)))
        .catch(() => {});
      if (wantTasks) automation.tasks().then(setTasks).catch(() => {});
    };
    const loadUsage = () => {
      center
        .usageMeter()
        .then((rows) => {
          const now = Date.now();
          const next = rows
            .filter((r) => r.limit && r.limit.resetAt > now)
            .sort((a, b) => a.limit!.resetAt - b.limit!.resetAt)[0];
          setLimit(next ? { at: next.limit!.resetAt, label: next.label } : null);
        })
        .catch(() => {});
      api
        .usageSummary()
        .then((u) => setBudget(u.budget))
        .catch(() => {});
    };
    const loadAuth = () => void account.status().then(setAuth).catch(() => {});
    loadAuto();
    loadUsage();
    loadAuth();
    const unAuto = onAutomationChanged(loadAuto).catch(() => null);
    const unSync = listen(SYNC_CHANGED, loadAuth).catch(() => null);
    window.addEventListener("omnex:auth-changed", loadAuth);
    const slow = window.setInterval(() => {
      loadAuto();
      loadUsage();
    }, 20000);
    const tick = window.setInterval(() => setTick((t) => t + 1), 30000); // countdown text
    return () => {
      void unAuto.then((f) => f?.());
      void unSync.then((f) => f?.());
      window.removeEventListener("omnex:auth-changed", loadAuth);
      window.clearInterval(slow);
      window.clearInterval(tick);
    };
  }, [wantTasks]);

  const live = limit && limit.at > Date.now() ? limit : null;
  return {
    queued,
    limitResetAt: live?.at ?? null,
    limitLabel: live?.label ?? null,
    sync: syncInfo(auth),
    budget,
    tasks,
  };
}

/** "3 queued · limit resets 1h 12m" style summary. */
export function queueSummary(s: ShellStatus): string {
  const q = `${s.queued} queued`;
  return s.limitResetAt ? `${q} · limit resets ${countdown(s.limitResetAt)}` : `${q} · no limits`;
}
