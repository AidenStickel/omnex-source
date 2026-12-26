// Companion Part 1c: one status snapshot from Omnex's own commands (nothing new is measured here). Plans and every
// saved account (ai_accounts; emails are dropped at once), the forecast (plan_pace), code sessions (Code page and
// Claude Code / Codex outside Omnex), the automation queue, Improve and Build itself, money (usage_report,
// plan_value, live_usage), the home AI (local_live, local_hardware, home_ai_queue, gpu_mode_get, LM Studio's
// loaded models) and the router's results (router_learned). Each part fails on its own. Main window, lazy.
import { invoke } from "@tauri-apps/api/core";
import type { Acct, HomeAi, Job, JobState, Money, RouterPick, Snap } from "./statusFmt";

export type Part = "plans" | "jobs" | "money" | "home" | "router";
const ALL: Part[] = ["plans", "jobs", "money", "home", "router"];

const ask = <T>(cmd: string, args: Record<string, unknown> = {}, ms = 6000): Promise<T | null> =>
  Promise.race([invoke<T>(cmd, args).catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);
export const dayStart = (now = Date.now()) => new Date(new Date(now).toDateString()).getTime();

interface RawAcct { providerId: string; id: string | null; label: string; active: boolean; signedIn: boolean; usage: { windows: { kind: string; label: string; percent: number; resetsAt: number | null }[] } }
async function plans(): Promise<Pick<Snap, "accounts" | "pace">> {
  const [list, pace] = await Promise.all([ask<RawAcct[]>("ai_accounts", { force: false }, 12000), ask<{ ai: string; kind: string; fullAt: number | null }[]>("plan_pace")]);
  // Only what the card and the words need: never the email, name or organization.
  const accounts: Acct[] = (list ?? []).map((a) => ({ providerId: a.providerId, id: a.id, label: a.label, active: a.active, signedIn: a.signedIn, windows: (a.usage?.windows ?? []).map((w) => ({ kind: w.kind, label: w.label, percent: w.percent, resetsAt: w.resetsAt })) }));
  return { accounts, pace: (pace ?? []).map((p) => ({ ai: p.ai, kind: p.kind, fullAt: p.fullAt })) };
}

interface CodeSession { id: string; title: string; agent: string; status: string; planPct?: number | null; createdAt: number; updatedAt: number; error?: string | null; finished?: string | null; waiting?: string | null }
interface Agent { sessionId: string; ai: string; project: string | null; status: string; detail: string | null; startedAt?: number; updatedAt: number }
interface Task { id: string; title: string; providerId: string; state: string; updatedAt: number; completedAt: number | null; lastError: string | null }
const CODE_STATE: Record<string, JobState> = { running: "run", starting: "run", waiting: "need", queued: "queued", failed: "fail", limited: "fail", finished: "done", idle: "idle", stopped: "idle" };
const AGENT_STATE: Record<string, JobState> = { working: "run", tool: "run", waiting: "need", finished: "done", idle: "idle" };
const TASK_STATE: Record<string, JobState> = { running: "run", submitting: "run", queued: "queued", ready: "queued", waiting_limit: "queued", paused: "paused", blocked: "paused", failed: "fail", unknown_submission: "fail", completed: "done", cancelled: "idle" };

async function jobs(now: number): Promise<Pick<Snap, "jobs" | "automationOn">> {
  const [code, agents, tasks, auto, imp, build] = await Promise.all([
    ask<{ sessions: CodeSession[] }>("code_call", { action: { type: "state" } }),
    ask<Agent[]>("agents_live"),
    ask<Task[]>("task_list"),
    ask<{ enabled: boolean }>("automation_status"),
    ask<{ running: boolean; working: string; since: number }>("improve_status"),
    ask<{ running: boolean; now: string; onSince: number }>("selfbuild_status"),
  ]);
  const out: Job[] = [];
  const recent = (at: number) => now - at < 24 * 3600000;
  for (const s of code?.sessions ?? []) {
    const state = CODE_STATE[s.status] ?? "idle";
    if (state === "idle" && !recent(s.updatedAt)) continue;
    out.push({ id: s.id, kind: "code", ai: s.agent || "claude", title: s.title || "a code session", state: s.finished && state === "idle" ? "done" : state, pct: s.planPct ?? null, since: s.createdAt, at: s.updatedAt, error: s.error ?? undefined, finished: s.finished ?? undefined });
  }
  for (const a of agents ?? []) {
    if (!recent(a.updatedAt)) continue;
    out.push({ id: a.sessionId, kind: "agent", ai: a.ai || "claude", title: a.detail || a.project || "a session", state: AGENT_STATE[a.status] ?? "idle", pct: null, since: a.startedAt ?? a.updatedAt, at: a.updatedAt });
  }
  for (const t of tasks ?? []) {
    const state = TASK_STATE[t.state] ?? "idle";
    const at = t.completedAt ?? t.updatedAt;
    if ((state === "done" || state === "fail" || state === "idle") && !recent(at)) continue;
    out.push({ id: t.id, kind: "task", ai: t.providerId, title: t.title || "a task", state, pct: null, since: t.updatedAt, at, error: t.lastError ?? undefined });
  }
  if (imp?.running) out.push({ id: "improve", kind: "improve", ai: "local", title: imp.working || "Improve", state: "run", pct: null, since: imp.since || now, at: now });
  if (build?.running) out.push({ id: "build", kind: "build", ai: "claude", title: build.now || "Build itself", state: "run", pct: null, since: build.onSince || now, at: now });
  const order: Record<JobState, number> = { run: 0, need: 1, fail: 2, queued: 3, paused: 4, done: 5, idle: 6 };
  out.sort((a, b) => order[a.state] - order[b.state] || b.at - a.at);
  return { jobs: out, automationOn: auto?.enabled ?? true };
}

interface Report { costUsd: number; inputTokens: number; outputTokens: number; savings: { savedUsd: number }; models: { providerId: string; model: string; requests: number; costUsd: number; unpriced: number }[] }
async function money(now: number): Promise<{ money: Money | null; today: Report | null }> {
  const from = dayStart(now);
  const [today, week, month, value, live] = await Promise.all([
    ask<Report>("usage_report", { rangeKind: "custom", from, to: now + 1 }),
    ask<Report>("usage_report", { rangeKind: "7d" }),
    ask<Report>("usage_report", { rangeKind: "month" }),
    ask<{ usd: number | null }[]>("plan_value", { from }),
    ask<{ today: { total: number } }[]>("live_usage"),
  ]);
  if (!today && !value && !live) return { money: null, today };
  const sub = (live ?? []).reduce((n, l) => n + (l.today?.total ?? 0), 0);
  return {
    today,
    money: { apiToday: today?.costUsd ?? 0, planValueToday: (value ?? []).reduce((n, r) => n + (r.usd ?? 0), 0), tokensToday: sub + (today ? today.inputTokens + today.outputTokens : 0), savedToday: today?.savings.savedUsd ?? 0, savedWeek: week?.savings.savedUsd ?? 0, savedMonth: month?.savings.savedUsd ?? 0 },
  };
}

interface LocalLive { gpu: { usedMb: number | null; totalMb: number | null } | null; ollamaRunning: boolean; models: { name: string; sizeVramMb: number }[]; tokPerS: number | null }
interface LmModel { label: string; id: string; instances: string[]; gpuBytes: number | null }
async function home(): Promise<HomeAi | null> {
  const [l, hw, q, mode, lm] = await Promise.all([
    ask<LocalLive>("local_live"),
    ask<{ availableRam: number; totalRam: number }>("local_hardware"),
    ask<{ running: string[]; waiting: string[] }>("home_ai_queue"),
    ask<{ mode: string }>("gpu_mode_get"),
    ask<LmModel[]>("local_models", { provider: "lmstudio" }, 3000),
  ]);
  const loaded = (lm ?? []).find((m) => m.instances?.length);
  const ol = l?.models?.[0];
  const up = !!loaded || !!l?.ollamaRunning || !!lm;
  return {
    model: loaded ? loaded.label || loaded.id : ol?.name ?? null,
    onGpu: loaded ? (loaded.gpuBytes ?? 0) > 0 : ol ? ol.sizeVramMb > 0 : null,
    pcMode: mode?.mode ? mode.mode.replace(/^./, (c) => c.toUpperCase()) : null,
    tokPerS: l?.tokPerS ?? null,
    vramUsedMb: l?.gpu?.usedMb ?? null,
    vramTotalMb: l?.gpu?.totalMb ?? null,
    ramFree: hw?.availableRam ?? null,
    ramTotal: hw?.totalRam ?? null,
    answering: q?.running?.length ?? 0,
    waiting: q?.waiting?.length ?? 0,
    up,
  };
}

interface Learned { rows: { key: string; total: number; lower: number; failing: boolean }[] }
const modelOf = (key: string) => (key.includes("::") ? key.slice(key.indexOf("::") + 2) : key);
async function router(today: Report | null): Promise<RouterPick | null> {
  const l = await ask<Learned>("router_learned");
  const best = (l?.rows ?? []).filter((r) => r.total >= 5 && !r.failing).sort((a, b) => b.lower - a.lower)[0];
  const used = (today?.models ?? []).filter((m) => m.requests > 0);
  const busiest = [...used].sort((a, b) => b.requests - a.requests)[0];
  const cheapest = used.filter((m) => !m.unpriced).sort((a, b) => a.costUsd / a.requests - b.costUsd / b.requests)[0];
  if (!best && !busiest) return null;
  return { best: best ? modelOf(best.key) : null, bestRate: best?.lower ?? null, cheapest: cheapest && used.length > 1 ? cheapest.model : null, busiest: busiest?.model ?? null, busiestN: busiest?.requests ?? 0 };
}

/** A snapshot of the parts asked for (all by default). */
export async function gather(parts: Part[] = ALL, now = Date.now()): Promise<Snap> {
  const want = new Set(parts);
  const [p, j, m, h] = await Promise.all([
    want.has("plans") ? plans() : null,
    want.has("jobs") ? jobs(now) : null,
    want.has("money") || want.has("router") ? money(now) : null,
    want.has("home") ? home() : null,
  ]);
  const r = want.has("router") ? await router(m?.today ?? null) : null;
  return { at: now, accounts: p?.accounts ?? [], pace: p?.pace ?? [], jobs: j?.jobs ?? [], money: m?.money ?? null, home: h, router: r, automationOn: j?.automationOn ?? true };
}
