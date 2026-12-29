// Voice extras, goal 13: the Self-improve autopilot (owner approved 2026-12-25; one switch, off until turned on;
// when on it replaces "practice only when I say"). It works only while the PC is idle (10 minutes without input,
// not in Game mode) and pauses the moment the owner is back.
// - Nightly: quick practice (with the day's fixes) and a retrain of the small model.
// - Weekly: full practice (self-tuning included) and the self-made commands pass.
// - Monthly: the hearing, thinking and voice benchmarks (a winner is switched only through its slot test, with an
//   Inbox note), and at most one better model download that fits this PC, up to the size limit (10 GB default).
//   Owner's autonomy rule (2026-12-28): one of up to 5 GB downloads by itself; a bigger one asks first (an Inbox
//   note "needs your OK" with where to download it), never downloading on its own.
// New wordings don't wait for review: the safety net decides. Every result goes in the self-change log, which
// the weekly Inbox recap lists. Also runs the owner's practice schedule (practicePrefs.ts).
// Pure parts are tested with fakes in tests/ui/voiceAutopilot.test.mjs; startAutopilot() wires the real calls.
import type { Board, SlotKey } from "../modelSlots";
import { dueSchedule, parseSchedule, SCHEDULE_KEY, type PracticeKind } from "./practicePrefs.ts";
import type { BenchKind } from "./bench.ts";
import { stopTrain } from "./trainControl.ts";

export const AUTOPILOT_KEY = "device.voice.autopilot";
export const MAX_GB_KEY = "device.voice.autopilotMaxGb";
export const STATE_KEY = "device.voice.autopilotState";
export const DEFAULT_MAX_GB = 10;
/** The biggest download that goes ahead without asking, GB (owner, 2026-12-28: "downloads ≤ 5 GB from known
 *  sources are automatic; bigger ones ask"). */
export const AUTO_DOWNLOAD_GB = 5;
/** Does this download need the owner's OK first? */
export const needsOk = (sizeMb: number) => !(sizeMb > 0) || sizeMb > AUTO_DOWNLOAD_GB * 1024;
/** The Inbox note for a download that waits for the owner. */
export function askText(p: { name: string; slot: string; sizeMb: number }): string {
  return `${p.name} (${(p.sizeMb / 1024).toFixed(1)} GB) would make ${p.slot} better. Downloads over ${AUTO_DOWNLOAD_GB} GB wait for your OK: to get it, open Voice → Models and press Download on it.`;
}
/** Idle this long before anything starts. */
export const IDLE_SECS = 600;
/** Input this recent means the owner is back. */
export const BACK_SECS = 30;
const H = 3_600_000;
const DAY = 24 * H;

export interface ApState { nightly: number; weekly: number; monthly: number; schedule: number }
export type ApJob = "nightly" | "weekly" | "monthly";
export interface Idle { idleSecs: number; gameMode: boolean }

export function parseApState(raw: string | undefined | null): ApState {
  try {
    const v = JSON.parse(raw || "{}") ?? {};
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
    return { nightly: n(v.nightly), weekly: n(v.weekly), monthly: n(v.monthly), schedule: n(v.schedule) };
  } catch {
    return { nightly: 0, weekly: 0, monthly: 0, schedule: 0 };
  }
}

export const parseMaxGb = (v: string | undefined) => {
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 1 && n <= 200 ? n : DEFAULT_MAX_GB;
};

/** Turned on: the first nightly run comes the next night, the first weekly in a week, the benchmarks in a month. */
export const turnOnState = (now = Date.now()): ApState => ({ nightly: now - 20 * H, weekly: now, monthly: now, schedule: 0 });

/** What is due, most important first. Weekly practice covers that night's practice. */
export function dueJobs(s: ApState, now = Date.now()): ApJob[] {
  const out: ApJob[] = [];
  if (now - s.monthly >= 30 * DAY) out.push("monthly");
  if (now - s.weekly >= 7 * DAY) out.push("weekly");
  const since = now - s.nightly;
  const night = new Date(now).getHours() < 7;
  if (!out.includes("weekly") && since >= 20 * H && (night || since >= 36 * H)) out.push("nightly");
  return out;
}

export const idleOk = (i: Idle, training: boolean) => !training && !i.gameMode && i.idleSecs >= IDLE_SECS;

/** One look while a job runs: pause when the owner is back (or Game mode starts), resume once idle a minute. */
export function superviseStep(i: Idle, ctl: { pause: () => void; resume: () => void; isPaused: () => boolean }) {
  const back = i.gameMode || i.idleSecs < BACK_SECS;
  if (back && !ctl.isPaused()) ctl.pause();
  else if (!back && ctl.isPaused() && i.idleSecs >= 60) ctl.resume();
}

const HUNT: SlotKey[] = ["hearing", "thinking", "speaking"];

/** At most one model to download: fits this PC (green), within the limit, better than the one in use. */
export function pickDownloads(b: Pick<Board, "slots" | "jobs">, maxGb: number): { slot: SlotKey; model: string; name: string; sizeMb: number }[] {
  if ((b.jobs ?? []).some((j) => j.stage === "downloading" || j.stage === "checking" || j.stage === "testing")) return [];
  const cands: { slot: SlotKey; model: string; name: string; sizeMb: number; gain: number }[] = [];
  for (const v of b.slots) {
    const now = v.recs.find((r) => r.current);
    // A slot with nothing in use is one the owner doesn't use: nothing is downloaded for it.
    if (!HUNT.includes(v.slot) || !now) continue;
    const cur = now.score;
    for (const r of v.recs) {
      if (r.model.installed || r.fit.color !== "green" || r.model.sizeMb <= 0 || r.model.sizeMb > maxGb * 1024 || r.score <= cur * 1.05) continue;
      cands.push({ slot: v.slot, model: r.model.id, name: r.model.name, sizeMb: r.model.sizeMb, gain: r.score - cur });
    }
  }
  const best = cands.sort((a, z) => z.gain - a.gain)[0];
  return best ? [{ slot: best.slot, model: best.model, name: best.name, sizeMb: best.sizeMb }] : [];
}

export interface JobDeps {
  practice: (kind: PracticeKind) => Promise<string>;
  retrain: () => Promise<string>;
  selfMade?: () => Promise<string | null>;
  bench?: (kind: BenchKind) => Promise<{ note: string | null; switched: boolean }>;
  downloads?: () => Promise<string | null>;
  /** Conversation (answer 19): nightly, move kinds of questions with bad ratings to the strong model. */
  chatTune?: () => Promise<string | null>;
  /** Conversation (answer 19): the weekly report of misunderstood phrases (also sent to the Inbox). */
  chatReport?: () => Promise<string | null>;
  /** Saves a line in the self-change log (the weekly recap reads it). */
  log: (line: string) => void;
}

const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs one job; each step's result is a line (a failed step says so and the next still runs). */
export async function runJob(job: ApJob, d: JobDeps): Promise<string[]> {
  const lines: string[] = [];
  const step = async (label: string, f: () => Promise<string | null | undefined>) => {
    try {
      const r = await f();
      if (r) lines.push(r);
    } catch (e) {
      if (e && typeof e === "object" && (e as Error).name === "ApStopped") throw e;
      lines.push(`${label} didn't work: ${err(e)}`);
    }
  };
  if (job === "nightly") {
    await step("Practice", () => d.practice("quick"));
    await step("Retraining", d.retrain);
    if (d.chatTune) await step("Tuning conversation", d.chatTune);
  } else if (job === "weekly") {
    await step("Practice", () => d.practice("full"));
    if (d.selfMade) await step("Making commands", d.selfMade);
    if (d.chatTune) await step("Tuning conversation", d.chatTune);
    if (d.chatReport) await step("Conversation report", d.chatReport);
  } else {
    for (const k of ["hearing", "thinking", "voice"] as BenchKind[]) if (d.bench) await step(`The ${k} benchmark`, async () => (await d.bench!(k)).note);
    if (d.downloads) await step("Looking for better models", d.downloads);
  }
  for (const l of lines) d.log(l);
  return lines;
}

// ---------- the real thing (loaded by VoiceControl only when the autopilot or the schedule is on) ----------

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
let paused = false;
let stopped = false;
/** Thrown at a gate after the owner turned the autopilot off. */
class ApStopped extends Error {
  name = "ApStopped";
}

/** Starts the minute ticker once; it stops itself when both the autopilot and the schedule are off. */
export function startAutopilot() {
  if (timer || typeof window === "undefined") return;
  timer = setInterval(() => void tick().catch(() => {}), 60_000);
  void tick().catch(() => {});
}

export const autopilotBusy = () => running;

async function tick() {
  if (running) return;
  const [{ api }, { invoke }] = await Promise.all([import("../../api"), import("@tauri-apps/api/core")]);
  const raw = await api.settingsAll();
  const on = raw[AUTOPILOT_KEY] === "1";
  const sched = parseSchedule(raw[SCHEDULE_KEY]);
  if (!on && !sched.on) {
    if (timer) clearInterval(timer);
    timer = null;
    return;
  }
  const teach = await import("./teach");
  const state = parseApState(raw[STATE_KEY]);
  const save = (s: ApState) => api.settingsSet(STATE_KEY, JSON.stringify(s)).catch(() => {});
  const now = Date.now();
  // The owner's schedule: at its time, whether or not the PC is idle (the owner picked the time).
  if (dueSchedule(sched, state.schedule, now) && !teach.isTraining()) {
    await save({ ...state, schedule: now });
    running = true;
    try {
      const say = await teach.runTrain(undefined, { kind: sched.kind, auto: true });
      logLine(teach, `scheduled ${sched.kind} practice: ${say}`, false);
    } finally {
      running = false;
    }
    return;
  }
  if (!on) return;
  const idle = await invoke<Idle>("voice3_idle").catch(() => ({ idleSecs: 0, gameMode: true }));
  const job = dueJobs(state, now)[0];
  if (!job || !idleOk(idle, teach.isTraining())) return;
  running = true;
  paused = false;
  stopped = false;
  const watch = setInterval(() => void invoke<Idle>("voice3_idle").then((i) => superviseStep(i, {
    pause: () => ((paused = true), teach.pauseTrain()),
    resume: () => ((paused = false), teach.resumeTrain()),
    isPaused: () => paused,
  })).catch(() => {}), 3000);
  try {
    const marks: ApState = { ...state, [job]: now, ...(job === "weekly" ? { nightly: now } : {}) };
    await save(marks);
    await runJob(job, await realDeps(teach, raw));
  } catch {
    // stopped: nothing more this time
  } finally {
    clearInterval(watch);
    running = false;
    paused = false;
  }
}

/** The autopilot was turned off while it worked: stop at the next step. */
export function stopAutopilot() {
  stopped = true;
  paused = false;
  // Only the autopilot's own run: a practice the owner started keeps going.
  if (running) stopTrain();
}

async function gate() {
  while (paused && !stopped) await new Promise((r) => setTimeout(r, 2000));
  if (stopped) throw new ApStopped();
}

type Teach = typeof import("./teach");
function logLine(teach: Teach, line: string, auto = true) {
  const h = teach.teachHost();
  if (!h) return;
  void import("./learning").then((L) => h.store.update((b) => L.teachLog(b, `${auto ? "Autopilot" : "Practice"}: ${line}`)));
}

async function realDeps(teach: Teach, raw: Record<string, string>): Promise<JobDeps> {
  const h = teach.teachHost();
  const maxGb = parseMaxGb(raw[MAX_GB_KEY]);
  return {
    practice: async (kind) => `${kind} practice: ${await teach.runTrain(undefined, { kind, auto: true })}`,
    retrain: async () => (await gate(), teach.runRetrain()),
    selfMade: async () => {
      await gate();
      const r = await (await import("../../../components/voice/autoRunner")).runAuto("idle");
      return r.skipped ? null : `made ${r.made.length} new commands by itself`;
    },
    bench: async (kind) => {
      const [{ realBench, benchAndRecommend }, ld] = await Promise.all([import("./benchReal"), import("./ladderDeps")]);
      const out = await benchAndRecommend(kind, realBench(h!.store.brain, await ld.quizNow(), gate), true);
      return { note: out.note, switched: out.switched };
    },
    downloads: async () => {
      await gate();
      const { modelSlots } = await import("../../modelSlotsApi");
      const board = await modelSlots.board();
      const pick = pickDownloads(board, maxGb)[0];
      if (!pick) return null;
      const { notifications } = await import("../../notify");
      if (needsOk(pick.sizeMb)) {
        void notifications.add("info", "Voice autopilot: needs your OK", askText(pick)).catch(() => {});
        return `asked before downloading ${pick.name} (${(pick.sizeMb / 1024).toFixed(1)} GB, over ${AUTO_DOWNLOAD_GB} GB)`;
      }
      const offer = await modelSlots.offer(pick.slot, pick.model);
      if (!offer.offer?.enoughSpace) return null;
      await modelSlots.download(pick.slot, pick.model);
      const gb = (pick.sizeMb / 1024).toFixed(1);
      const text = `Downloading ${pick.name} (${gb} GB) for ${pick.slot}. It is tested before it is used; the model you have now stays one click away in Voice → Models.`;
      void notifications.add("info", "Voice autopilot", text).catch(() => {});
      return `downloading ${pick.name} (${gb} GB) for ${pick.slot}`;
    },
    chatTune: async () => {
      if (!h) return null;
      const { tuneChat } = await import("../../convo/learn");
      let note: string | null = null;
      h.store.update((b) => {
        const r = tuneChat(b);
        note = r.note;
        return r.brain;
      });
      return note;
    },
    chatReport: async () => {
      if (!h) return null;
      const { weeklyReport } = await import("../../convo/learn");
      const text = weeklyReport(h.store.brain);
      if (!text) return null;
      const { notifications } = await import("../../notify");
      void notifications.add("info", "Conversation: weekly report", text).catch(() => {});
      return `conversation report: ${text}`;
    },
    log: (line) => logLine(teach, line),
  };
}
