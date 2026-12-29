// Companion Part 1c (AI status), the pure part: one snapshot of the cloud plans (every saved account), code
// sessions, automation jobs, Improve / Build itself, the home AI, money and router stats (statusData.ts fills it
// from Omnex's own commands), and the words and card made from it. Times read plainly ("at 3:40 PM, in 2 h"),
// accounts go by nickname ("Claude · Work") and never by email: scrub() is the last step of every line.
// Tests: tests/ui/companionStatus.test.mjs.

export interface PlanWin { kind: string; label: string; percent: number; resetsAt: number | null }
export interface Acct { providerId: string; id: string | null; label: string; active: boolean; signedIn: boolean; windows: PlanWin[] }
export type JobKind = "code" | "agent" | "task" | "improve" | "build";
export type JobState = "run" | "need" | "queued" | "paused" | "done" | "fail" | "idle";
export interface Job { id: string; kind: JobKind; ai: string; title: string; state: JobState; pct: number | null; since: number; at: number; error?: string; finished?: string }
export interface Money { apiToday: number; planValueToday: number; tokensToday: number; savedToday: number; savedWeek: number; savedMonth: number }
export interface HomeAi { model: string | null; onGpu: boolean | null; pcMode: string | null; tokPerS: number | null; vramUsedMb: number | null; vramTotalMb: number | null; ramFree: number | null; ramTotal: number | null; answering: number; waiting: number; up: boolean }
export interface RouterPick { best: string | null; bestRate: number | null; cheapest: string | null; busiest: string | null; busiestN: number }
export interface Snap { at: number; accounts: Acct[]; pace: { ai: string; kind: string; fullAt: number | null }[]; jobs: Job[]; money: Money | null; home: HomeAi | null; router: RouterPick | null; automationOn: boolean }

export const emptySnap = (at = Date.now()): Snap => ({ at, accounts: [], pace: [], jobs: [], money: null, home: null, router: null, automationOn: true });

// ---------- privacy and plain words ----------

/** Never an email in speech or on the card. */
export const scrub = (t: string) => t.replace(/[^\s"“”'(<]+@[^\s"“”')>,;]+/g, "an account");
export const brand = (providerId: string) => (/codex|openai|chatgpt/i.test(providerId) ? "ChatGPT" : /claude|anthropic/i.test(providerId) ? "Claude" : providerId.replace(/-cli$/, ""));

/** "Claude · Work": the account's own nickname, "Main" for this computer's sign-in, "Account 2" when the saved name is an email. */
export function nick(a: Pick<Acct, "providerId" | "id" | "label">, index = 0): string {
  const raw = (a.label ?? "").trim();
  const name = a.id === null || /this computer/i.test(raw) || !raw ? "Main" : raw.includes("@") ? `Account ${index + 1}` : raw.slice(0, 24);
  return `${brand(a.providerId)} · ${name}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "3:40 PM" (fixed format, so it never depends on the machine's language). */
export function clock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`;
}
/** "in 25 min", "in 2 h", "in 3 h 20 min". */
export function inText(ms: number, now: number): string {
  const m = Math.max(1, Math.round((ms - now) / 60000));
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r >= 5 ? `in ${h} h ${r} min` : `in ${h} h`;
}
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayKey = (ms: number) => new Date(ms).toDateString();
/** "at 3:40 PM, in 2 h" today; "tomorrow at 9:00 AM"; "on Monday at 9:00 AM". */
export function whenText(ms: number, now: number): string {
  if (ms <= now) return "any moment now";
  if (dayKey(ms) === dayKey(now) || ms - now < 6 * 3600000) return `at ${clock(ms)}, ${inText(ms, now)}`;
  if (dayKey(ms) === dayKey(now + 86400000)) return `tomorrow at ${clock(ms)}`;
  return `on ${DAYS[new Date(ms).getDay()]} at ${clock(ms)}`;
}
/** "12 min", "2 h 5 min". */
export function took(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}
export const usd = (v: number) => (v >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`);
export const pct = (v: number) => `${Math.round(Math.max(0, v))}%`;

// ---------- plans ----------

export const isWeekly = (w: Pick<PlanWin, "kind" | "label">) => /week|seven|secondary/i.test(`${w.kind} ${w.label}`);
export const winLabel = (w: Pick<PlanWin, "kind" | "label">) => (isWeekly(w) ? "weekly" : /5|five|session|primary/i.test(`${w.kind} ${w.label}`) ? "5-hour" : w.label.toLowerCase());
const top = (a: Acct) => Math.max(0, ...a.windows.map((w) => w.percent));
const PROVIDERS = ["claude-cli", "codex-cli"];

export interface ProviderSum { providerId: string; brand: string; n: number; inUse: Acct | null; inUseNick: string; best: { nick: string; pct: number; acct: Acct } | null; five: PlanWin | null; week: PlanWin | null }

/** Every account of each AI summed up: how many, the one in use and the best one (most room left). */
export function sums(accts: Acct[]): ProviderSum[] {
  const out: ProviderSum[] = [];
  for (const p of [...new Set([...PROVIDERS.filter((x) => accts.some((a) => a.providerId === x)), ...accts.map((a) => a.providerId)])]) {
    const all = accts.filter((a) => a.providerId === p);
    const ready = all.filter((a) => a.signedIn && a.windows.length);
    if (!ready.length) continue;
    const inUse = all.find((a) => a.active) ?? null;
    const b = [...ready].sort((x, y) => top(x) - top(y))[0];
    const w = inUse?.windows ?? [];
    out.push({ providerId: p, brand: brand(p), n: all.filter((a) => a.signedIn).length, inUse, inUseNick: inUse ? nick(inUse, all.indexOf(inUse)) : "", best: b ? { nick: nick(b, all.indexOf(b)), pct: top(b), acct: b } : null, five: w.find((x) => !isWeekly(x)) ?? null, week: w.find(isWeekly) ?? null });
  }
  return out;
}

/** "Claude: 3 accounts, best one 12% used. ChatGPT: 40% of the week." */
export function usageShort(s: Snap): string {
  const list = sums(s.accounts);
  if (!list.length) return "I can't see any plan usage yet. Sign in to Claude or ChatGPT on the Accounts page.";
  return scrub(list.map((p) => {
    if (p.n > 1 && p.best) return `${p.brand}: ${p.n} accounts, best one ${pct(p.best.pct)} used`;
    const parts = [p.five ? `${pct(p.five.percent)} of the 5 hours` : "", p.week ? `${pct(p.week.percent)} of the week` : ""].filter(Boolean);
    return `${p.brand}: ${parts.join(", ") || "no reading yet"}`;
  }).join(". ") + ".");
}

/** Every account, its windows and resets. */
export function usageFull(s: Snap): string {
  const lines: string[] = [];
  for (const p of sums(s.accounts)) {
    const all = s.accounts.filter((a) => a.providerId === p.providerId && a.signedIn);
    for (const a of all) {
      const w = a.windows.map((x) => `${winLabel(x)} ${pct(x.percent)}${x.resetsAt ? `, resets ${whenText(x.resetsAt, s.at)}` : ""}`).join("; ");
      lines.push(`${nick(a, s.accounts.filter((x) => x.providerId === p.providerId).indexOf(a))}${a.active ? " (in use)" : ""}: ${w || "no reading yet"}`);
    }
  }
  const f = forecastLine(s);
  return scrub([...lines, f].filter(Boolean).join(". ") + ".");
}

/** "Claude's 5-hour limit resets at 3:40 PM, in 2 h; weekly on Monday at 9:00 AM." */
export function resetsLine(s: Snap): string {
  const out = sums(s.accounts).map((p) => {
    const w = [p.five, p.week].filter((x): x is PlanWin => !!x?.resetsAt);
    if (!w.length) return "";
    return `${p.brand}'s ${w.map((x, i) => `${winLabel(x)}${i ? "" : " limit"} resets ${whenText(x.resetsAt!, s.at)}`).join("; ")}`;
  }).filter(Boolean);
  return out.length ? scrub(`${out.join(". ")}.`) : "I don't have reset times yet. Open Usage & Stats to check.";
}

// ---------- forecast ----------

/** Percent per hour from (time, percent) readings (at least 10 minutes apart and rising), like insights.rs. */
export function pacePerHour(points: [number, number][]): number | null {
  if (points.length < 2) return null;
  const [t0, p0] = points[0];
  const [t1, p1] = points[points.length - 1];
  if (t1 - t0 < 10 * 60000 || p1 < p0) return null;
  return (p1 - p0) / ((t1 - t0) / 3600000);
}
/** When a window reaches 100% at this pace, if that comes before it resets. */
export function fullAt(now: number, percent: number, perHour: number | null, resetsAt: number | null): number | null {
  if (!perHour || perHour <= 0.01 || percent >= 100) return null;
  const at = now + ((100 - percent) / perHour) * 3600000;
  return resetsAt && at >= resetsAt ? null : Math.round(at);
}
/** "At this pace you'll hit the Claude 5-hour limit around 4:10 PM." ("" when no limit is in sight.) */
export function forecastLine(s: Snap): string {
  const hits = s.pace.filter((p) => p.fullAt && p.fullAt > s.at).sort((a, b) => a.fullAt! - b.fullAt!);
  const h = hits[0];
  if (!h) return "";
  return `At this pace you'll hit the ${brand(h.ai)} ${winLabel({ kind: h.kind, label: h.kind })} limit around ${clock(h.fullAt!)}`;
}

/** "When should I start a big job?": now when there's room, else right after the next reset (or another account). */
export function bestTime(s: Snap): string {
  const list = sums(s.accounts);
  if (!list.length) return "I can't see your plans yet, so any time is as good as another.";
  const p = list[0];
  const five = p.five?.percent ?? 0;
  const week = p.week?.percent ?? 0;
  const roomy = list.find((x) => x.best && x.best.pct < 50 && x.best.acct !== x.inUse);
  if (week >= 90 && roomy?.best) return scrub(`${p.brand}'s week is nearly used up. Switch to ${roomy.best.nick} (${pct(roomy.best.pct)} used) for a big job.`);
  if (week >= 90 && p.week?.resetsAt) return `Your ${p.brand} week is nearly used up: start big jobs after it resets ${whenText(p.week.resetsAt, s.at)}.`;
  if (five < 50) return `Now is good: ${p.brand} is at ${pct(five)} of its 5 hours${forecastLine(s) ? "" : " and nothing is close to a limit"}.`;
  if (p.five?.resetsAt) return `Right after the ${clock(p.five.resetsAt)} reset (${inText(p.five.resetsAt, s.at)}). ${p.brand} is at ${pct(five)} now.`;
  return `${p.brand} is at ${pct(five)}. Start it when the 5-hour window resets.`;
}

// ---------- jobs ----------

export const running = (j: Job) => j.state === "run";
const JOB_WORD: Record<JobKind, string> = { code: "code session", agent: "session", task: "task", improve: "Improve", build: "Build itself" };
const jobName = (j: Job) => (j.kind === "improve" || j.kind === "build" ? JOB_WORD[j.kind] : `“${j.title.slice(0, 60)}”`);
const progress = (j: Job, now: number) => [j.pct !== null ? `${Math.round(j.pct)}% done` : "", j.since ? `running ${took(now - j.since)}` : ""].filter(Boolean).join(", ");

/** "What's running?": every job that runs or waits. */
export function runningLine(s: Snap): string {
  const run = s.jobs.filter(running);
  const need = s.jobs.filter((j) => j.state === "need");
  const queued = s.jobs.filter((j) => j.state === "queued");
  if (!run.length && !need.length && !queued.length) return `Nothing is running right now.${s.automationOn ? "" : " Automation is paused."}`;
  const parts = run.slice(0, 3).map((j) => `${jobName(j)} (${brand(j.ai)}${progress(j, s.at) ? `, ${progress(j, s.at)}` : ""})`);
  const head = run.length ? `${run.length} running: ${parts.join("; ")}${run.length > 3 ? ` and ${run.length - 3} more` : ""}.` : "Nothing is running.";
  const tail = [need.length ? `${need.length} ${need.length === 1 ? "needs" : "need"} you` : "", queued.length ? `${queued.length} waiting in the queue` : ""].filter(Boolean).join(", ");
  return scrub(`${head}${tail ? ` ${tail.replace(/^./, (c) => c.toUpperCase())}.` : ""}${s.automationOn ? "" : " Automation is paused."}`);
}

/** "What's Claude doing?" */
export function doingLine(s: Snap, ai = "claude"): string {
  const mine = s.jobs.filter((j) => j.ai.toLowerCase().includes(ai) && (j.state === "run" || j.state === "need"));
  const b = ai === "claude" ? "Claude" : brand(ai);
  if (!mine.length) return `${b} isn't working on anything right now.`;
  const j = mine[0];
  const what = j.state === "need" ? `is waiting for you on ${jobName(j)}` : `is working on ${jobName(j)}${progress(j, s.at) ? `, ${progress(j, s.at)}` : ""}`;
  return scrub(`${b} ${what}.${mine.length > 1 ? ` ${mine.length - 1} more ${mine.length === 2 ? "session" : "sessions"} too.` : ""}`);
}

/** "How are my code sessions?" */
export function codeLine(s: Snap): string {
  const code = s.jobs.filter((j) => j.kind === "code" || j.kind === "agent");
  if (!code.length) return "No code sessions right now.";
  const n = (st: JobState) => code.filter((j) => j.state === st).length;
  const counts = [["run", "running"], ["need", "need you"], ["fail", "failed"], ["done", "done"]].map(([k, w]) => (n(k as JobState) ? `${n(k as JobState)} ${w}` : "")).filter(Boolean).join(", ");
  const r = code.find(running);
  return scrub(`Code sessions: ${counts || `${code.length} idle`}.${r ? ` ${jobName(r)} is ${progress(r, s.at) || "running"}.` : ""}`);
}

/** "What did Claude finish?": short (2–3 lines) or detailed; off says so. */
export function finishedLine(s: Snap, detail: "short" | "detailed" | "off", since: number): string {
  if (detail === "off") return "Summaries are off. Turn them on in the Companion page's Status settings.";
  const done = s.jobs.filter((j) => j.state === "done" && j.at >= since).sort((a, b) => b.at - a.at);
  if (!done.length) return "Nothing finished since this morning.";
  const lines = done.slice(0, detail === "short" ? 3 : 8).map((j) => `${jobName(j)}${detail === "detailed" && j.finished ? `: ${j.finished.replace(/\s+/g, " ").slice(0, 160).replace(/[.\s]+$/, "")}` : ""}`);
  return scrub(`${done.length} finished: ${lines.join("; ")}${done.length > lines.length ? ` and ${done.length - lines.length} more` : ""}.`);
}

/** A failure in plain words, with what to do. */
export function failLine(j: Job): string {
  const e = (j.error ?? "").toLowerCase();
  const why = /limit|quota|429|rate/.test(e) ? "it hit a usage limit" : /auth|sign|login|401|403|token expired/.test(e) ? "it isn't signed in any more" : /timeout|timed out|network|connect|offline|dns/.test(e) ? "the connection dropped" : /test|assert|check/.test(e) ? "its checks failed" : /cancel/.test(e) ? "it was cancelled" : e ? "something went wrong" : "it stopped without saying why";
  const fix = /usage limit/.test(why) ? "Switch account or wait for the reset, then retry." : /signed in/.test(why) ? "Sign in again on the Accounts page, then retry." : /connection/.test(why) ? "Check the internet, then retry." : "Open it to see what happened, or retry.";
  return scrub(`${jobName(j)} failed: ${why}. ${fix}`);
}

// ---------- job control and switching (they ask first) ----------

/** "Stop the job": the running code session, else a task that can be cancelled, else Improve; and the question. */
export function stopPlan(jobs: Job[]): { ref: string; question: string } | null {
  const t = jobs.find((j) => j.kind === "code" && j.state === "run") ?? jobs.find((j) => j.kind === "task" && ["queued", "paused", "fail"].includes(j.state)) ?? jobs.find((j) => j.kind === "improve");
  if (!t) return null;
  const what = t.kind === "improve" ? "Improve" : `the ${t.kind === "code" ? "code session" : "task"} “${t.title.slice(0, 50)}”`;
  return { ref: `${t.kind}:${t.id}`, question: scrub(`Stop ${what}? Yes or no.`) };
}

/** "Switch to my other Claude account": the signed-in account with the most room, named by nickname, and the question. */
export function switchPlan(accts: Acct[], provider: string): { arg: string; question: string } | { none: string } {
  const p = provider || sums(accts).sort((a, b) => (b.five?.percent ?? 0) - (a.five?.percent ?? 0))[0]?.providerId || "claude-cli";
  const all = accts.filter((a) => a.providerId === p);
  const pick = all.filter((a) => a.signedIn && !a.active).sort((a, b) => top(a) - top(b))[0];
  if (!pick) return { none: `You only have one ${brand(p)} account signed in. Add another on the Accounts page.` };
  const name = nick(pick, all.indexOf(pick));
  return { arg: `${p}|${pick.id ?? ""}|${name}`, question: scrub(`Switch ${brand(p)} to ${name.split(" · ")[1]} (${pct(top(pick))} used)? Yes or no.`) };
}

// ---------- money, home AI, router ----------

/** "$0.42 of API today; your plans gave $6.60 of work. 1.2M tokens." */
export function moneyLine(m: Money | null): string {
  if (!m) return "I can't read today's spending yet.";
  const tok = m.tokensToday >= 1e6 ? `${(m.tokensToday / 1e6).toFixed(1)}M` : m.tokensToday >= 1e3 ? `${Math.round(m.tokensToday / 1e3)}k` : String(Math.round(m.tokensToday));
  return `${usd(m.apiToday)} of API today; your plans gave ${usd(m.planValueToday)} of work. ${tok} tokens so far.`;
}
export function savedLine(m: Money | null): string {
  if (!m) return "I can't work out the savings yet.";
  if (m.savedMonth <= 0) return "The home AI hasn't saved anything this month yet. Answers it gives count once it has a price to compare with.";
  return `The home AI saved about ${usd(m.savedToday)} today, ${usd(m.savedWeek)} this week and ${usd(m.savedMonth)} this month.`;
}
export const gb = (b: number) => `${(b / 1073741824).toFixed(b >= 10737418240 ? 0 : 1)} GB`;
/** "How's the home AI?": model and where it runs, speed, graphics-card and RAM use (warns when tight), the queue. */
export function homeLine(h: HomeAi | null, full = false): string {
  if (!h || !h.up) return "The home AI isn't running. Start LM Studio or Ollama on the Local AI page.";
  const where = h.onGpu === null ? "" : h.onGpu ? " on the graphics card" : " on the processor";
  const head = h.model ? `${h.model} is loaded${where}${h.pcMode ? ` (${h.pcMode} mode)` : ""}` : `No model is loaded${h.pcMode ? ` (${h.pcMode} mode)` : ""}`;
  const speed = h.tokPerS ? `, about ${Math.round(h.tokPerS)} words a second` : "";
  const vr = h.vramUsedMb !== null && h.vramTotalMb ? h.vramUsedMb / h.vramTotalMb : null;
  const ram = h.ramFree !== null && h.ramTotal ? 1 - h.ramFree / h.ramTotal : null;
  const warn = [vr !== null && vr >= 0.9 ? "graphics memory is nearly full" : "", ram !== null && ram >= 0.9 ? "RAM is nearly full" : ""].filter(Boolean);
  const mem = full || warn.length ? [vr !== null ? `graphics memory ${(h.vramUsedMb! / 1024).toFixed(1)} of ${(h.vramTotalMb! / 1024).toFixed(0)} GB` : "", ram !== null ? `RAM ${gb(h.ramTotal! - h.ramFree!)} of ${gb(h.ramTotal!)}` : ""].filter(Boolean).join(", ") : "";
  const q = h.answering || h.waiting ? ` It's answering ${h.answering}${h.waiting ? `, ${h.waiting} waiting` : ""}.` : full ? " Nobody is waiting." : "";
  return `${head}${speed}.${mem ? ` ${mem.replace(/^./, (c) => c.toUpperCase())}.` : ""}${warn.length ? ` Careful: ${warn.join(" and ")}.` : ""}${q}`;
}
/** "Which AI was best today?" from the router's results and today's usage. */
export function bestAiLine(r: RouterPick | null): string {
  if (!r || (!r.best && !r.cheapest && !r.busiest)) return "The router hasn't learned enough yet. It learns from checks and your thumbs up or down.";
  const parts = [r.best ? `${r.best} passed the most checks${r.bestRate !== null ? ` (at least ${Math.round(r.bestRate * 100)}%)` : ""}` : "", r.cheapest ? `${r.cheapest} was the cheapest` : "", r.busiest ? `${r.busiest} answered the most (${r.busiestN})` : ""].filter(Boolean);
  return `${parts.join(", ").replace(/^./, (c) => c.toUpperCase())}.`;
}

/** "What did my AIs do today?" */
export function recapLine(s: Snap, dayStart: number): string {
  const done = s.jobs.filter((j) => j.state === "done" && j.at >= dayStart).length;
  const failed = s.jobs.filter((j) => j.state === "fail" && j.at >= dayStart).length;
  const parts = [done ? `${done} ${done === 1 ? "job" : "jobs"} finished` : "no jobs finished", failed ? `${failed} failed` : ""].filter(Boolean).join(", ");
  const m = s.money ? ` ${moneyLine(s.money)}${s.money.savedToday > 0 ? ` Local saved ${usd(s.money.savedToday)}.` : ""}` : "";
  return scrub(`Today: ${parts}.${m} ${usageShort(s)}`);
}

// ---------- the card ----------

export interface CardBar { label: string; pct: number; reset: string }
export interface CardPlan { name: string; sub: string; bars: CardBar[]; switchTo: { provider: string; id: string | null; nick: string } | null }
export interface CardJob { id: string; kind: JobKind; title: string; state: JobState; pct: number | null; time: string }
export interface CardData { plans: CardPlan[]; forecast: string; jobs: CardJob[]; money: string; paused: boolean; at: number; alert?: { text: string; actions: { label: string; op: string; arg: string }[] } }

const short = (ms: number, now: number) => (ms - now < 86400000 ? `${clock(ms)} · ${inText(ms, now).replace(/^in /, "")}` : whenText(ms, now).replace(/^on /, ""));

/** The Neon mini dashboard: bars per plan (all accounts summed, the best one named), resets, forecast, jobs with %, money. */
export function cardData(s: Snap): CardData {
  const plans = sums(s.accounts).map((p) => {
    const bars = [p.five, p.week].filter((w): w is PlanWin => !!w).map((w) => ({ label: winLabel(w) === "weekly" ? "Week" : "5 h", pct: Math.round(Math.min(100, w.percent)), reset: w.resetsAt ? short(w.resetsAt, s.at) : "" }));
    const better = p.best && p.best.acct !== p.inUse && p.best.pct + 15 < Math.max(0, ...(p.inUse?.windows ?? []).map((w) => w.percent)) ? p.best : null;
    const sub = `${p.inUseNick.split(" · ")[1] ?? "Main"}${p.n > 1 && p.best ? ` · ${p.n} accounts · best ${p.best.nick.split(" · ")[1]} ${pct(p.best.pct)}` : ""}`;
    return { name: p.brand, sub: scrub(sub), bars, switchTo: better ? { provider: p.providerId, id: better.acct.id, nick: scrub(better.nick) } : null };
  });
  const jobs = s.jobs.filter((j) => j.state !== "done" && j.state !== "idle").slice(0, 5).map((j) => ({ id: j.id, kind: j.kind, title: scrub(j.kind === "improve" || j.kind === "build" ? JOB_WORD[j.kind] : j.title.slice(0, 40)), state: j.state, pct: j.pct === null ? null : Math.round(j.pct), time: j.state === "run" && j.since ? took(s.at - j.since) : j.state }));
  return { plans, forecast: scrub(forecastLine(s)), jobs, money: s.money ? `${usd(s.money.apiToday)} API · plans ${usd(s.money.planValueToday)} of work` : "", paused: !s.automationOn, at: s.at };
}
