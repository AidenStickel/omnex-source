// Companion chat (Part 1d): doing the work. Omnex commands run through voice control (its confirms ask before
// risky steps), coding requests start or continue a Code session, and each long job sits in the job list with
// step lines; the companion tells you when one finishes (bubble, voice and a reaction, the Part 1c alert path).
import { codeCall, type Session, type Snapshot } from "../../code";
import { bubble, tell, voiceCtl } from "./say";
import { codeJobStatus, pickEnv } from "./agentSteps";
import { finishLine, jobs, setJobAlert, type Job } from "./jobs";
import { chatterAloud } from "../talk";

/** Quick commands finish without a word; a job that ran this long (or needs you) is announced. */
const ANNOUNCE_MS = 8000;

function alertJob(j: Job) {
  if (j.status !== "needs" && (j.endedAt ?? 0) - j.startedAt < ANNOUNCE_MS) return;
  const line = finishLine(j);
  bubble(line);
  tell("play", j.status === "done" ? "happy" : j.status === "needs" ? "pointing" : "sorry");
  if (chatterAloud()) void voiceCtl().then((c) => c.speak(line)).catch(() => {});
}

setJobAlert(alertJob);

export type LineFn = (line: string) => void;

/** Runs a request through voice control and reports its step lines. Resolves when it is done (or waits for you). */
export async function runAgent(text: string, onLine: LineFn, ms = 120_000): Promise<{ ok: boolean; reply: string }> {
  const ctl = await voiceCtl();
  return new Promise((res) => {
    let started = false;
    let status = "";
    let reply = "";
    let unsub: (() => void) | null = null;
    let over = false;
    const end = (ok: boolean) => {
      if (over) return;
      over = true;
      window.clearTimeout(t);
      window.setTimeout(() => unsub?.(), 0);
      res({ ok, reply });
    };
    const t = window.setTimeout(() => end(true), ms);
    unsub = ctl.subscribe((ui) => {
      if (ui.status && ui.status !== status && started) onLine((status = ui.status));
      if (ui.reply && ui.reply !== reply) onLine((reply = ui.reply));
      if (ui.phase === "working" || ui.phase === "confirm" || ui.phase === "ask" || ui.phase === "slot") started = true;
      if (ui.phase === "confirm" || ui.phase === "ask") onLine(ui.ask?.question ?? "Waiting for your yes (say it, or click it in the voice panel).");
      else if (started && ui.phase !== "working" && ui.phase !== "slot") end(!ui.error);
    });
    void ctl.handleTyped(text).catch((e) => {
      onLine(String(e));
      end(false);
    });
  });
}

export interface CodePick {
  text: string;
  project: string | null;
  tool: "claude" | "codex";
}

/** Starts (or continues) a Code session for a coding request and follows it in the job list. */
export async function runCode(p: CodePick, onLine: LineFn): Promise<string> {
  const snap = await codeCall<Snapshot>({ type: "state" });
  const env = pickEnv(snap.envs, p.project);
  if (!env) throw new Error("There's no project on the Code page yet. Add one there (New environment), then ask again.");
  const open = snap.sessions.filter((s) => s.envId === env.id && ["running", "idle", "waiting"].includes(s.status) && (s.agent === p.tool || !p.project)).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  let id: string;
  let line: string;
  if (open) {
    await codeCall({ type: "send", id: open.id, text: p.text });
    id = open.id;
    line = `Sent to the Code session “${open.title}” in ${env.name}.`;
  } else {
    const s = await codeCall<Session>({ type: "start", envId: env.id, prompt: p.text, agent: p.tool, mode: "ask" });
    id = s.id;
    line = `Started a ${p.tool === "codex" ? "Codex" : "Claude Code"} session in ${env.name}.`;
  }
  onLine(line);
  const job = jobs.add({ title: p.text.slice(0, 80), kind: "code", ref: id, line });
  void follow(job, id);
  return line;
}

/** Watches a Code session until it ends (every 5 s, up to 3 hours). */
async function follow(job: string, id: string) {
  let saw = false;
  for (let i = 0; i < 2160; i++) {
    await new Promise((r) => window.setTimeout(r, 5000));
    const s = (await codeCall<Snapshot>({ type: "state" }).catch(() => null))?.sessions.find((x) => x.id === id);
    if (!s) return jobs.finish(job, "stopped", "The session is gone.");
    if (s.status === "running" || s.status === "starting" || s.status === "queued") {
      saw = true;
      jobs.update(job, { status: "running", line: (s.lastText ?? "").slice(0, 140) || "Working…" });
      continue;
    }
    const st = codeJobStatus(s.status);
    if (st === "needs") jobs.update(job, { status: "needs", line: s.waiting ?? "It has a question for you." });
    else if (st && (saw || st !== "done")) return jobs.finish(job, st, st === "failed" ? (s.error ?? s.limit ?? "It stopped with an error.") : (s.finished ?? "").slice(0, 160));
  }
}
