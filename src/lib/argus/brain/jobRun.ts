// Argus JARVIS brain: goals and background jobs, the running part (jobs.ts has the rules). A goal gets a short spoken
// plan from the local model, starts after ~3 s unless the owner objects, then runs on the loop with the smart brain and
// its own HUD panel while Argus stays free to talk. Risky steps still ask (the check-ins). A spoken report when done;
// the next waiting job starts.
import { invoke } from "@tauri-apps/api/core";
import { showPanel } from "../talk/panels";
import { addr, rt, type ConvoHost } from "../../convo/live";
import type { BrainSettings } from "./settings";
import { allAbilities } from "./generated";
import { bestByWords, pickAbilities } from "./pick";
import { runBrain } from "./loop";
import { ollamaModel } from "./model";
import { progressLine } from "./persona";
import { isGoal, JobBoard, objects, parsePlan, PLAN_FORMAT, PLAN_SYSTEM, planHint, planLine, usesOf, type Job } from "./jobs";
import { makeCtx } from "./take";

export { isGoal };
const board = new JobBoard();
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export const jobStatus = () => board.status();
export function cancelJobs(): string {
  const n = board.cancelAll();
  return n ? `Stopped ${n} job${n > 1 ? "s" : ""}.` : "No jobs were running.";
}

function panel(j: Job) {
  const mark = j.state === "done" ? " ✓" : j.state === "failed" ? " ✗" : j.state === "queued" ? " (waiting)" : "";
  showPanel({ id: `job-${j.id}`, title: `Job: ${clip(j.said, 34)}${mark}`, lines: j.lines.slice(-6), ttlMs: j.state === "running" || j.state === "queued" ? 0 : 30_000 });
}

/** Plans a goal out loud and starts it as a background job (true: taken). */
export async function startGoal(text: string, h: ConvoHost, s: BrainSettings, fast: string, smart: string, raw: Record<string, string>): Promise<boolean> {
  const sir = addr();
  const all = allAbilities();
  const list = pickAbilities(text, all).map((a) => `- ${a.name}: ${a.description}`).join("\n");
  const r = await invoke<{ content: string }>("argus_intent", { model: fast, system: `${PLAN_SYSTEM.join("\n")}\n${list}\nAnswer JSON only: {"steps":["…"]}`, text, format: PLAN_FORMAT, tools: null, maxTokens: 200 }).catch(() => null);
  const plan = parsePlan(r?.content ?? null) ?? [text];
  rt.mem.add({ who: "owner", text, at: Date.now(), intent: "goal" });
  const heard = h.ui?.heard;
  await h.speak(planLine(plan, sir), false, undefined, true);
  void h.idle(true);
  // About 3 s to object ("no", "wait"); anything else and it goes ahead.
  await sleep(3000);
  const now = h.ui?.heard ?? "";
  if (now !== heard && objects(now)) return true;
  const job = board.add(text, plan, usesOf(plan.map((p) => bestByWords(p, all)?.name)), Date.now());
  if (!board.canStart(job)) {
    panel(job);
    void h.speak(`I'll start that as soon as the current job is done${sir}.`, false, undefined, true);
  }
  pump(h, s, fast, smart, raw);
  return true;
}

function pump(h: ConvoHost, s: BrainSettings, fast: string, smart: string, raw: Record<string, string>) {
  for (const j of board.startable()) void runJob(j, h, s, fast, smart, raw);
}

async function runJob(j: Job, h: ConvoHost, s: BrainSettings, fast: string, smart: string, raw: Record<string, string>) {
  j.state = "running";
  panel(j);
  const sir = addr();
  const { ctx, persona } = await makeCtx(j.said, h as never, s, fast, smart, raw, { hint: planHint(j.plan), still: () => j.state === "running" });
  const steps: string[] = [];
  try {
    for await (const e of runBrain(j.said, { ...ctx, startSmart: ctx.smart, maxSteps: 16, stepMs: 60_000 }, ollamaModel({ fast, smart: ctx.smart ? smart : "" }))) {
      if (e.kind === "step") {
        steps[e.n - 1] = `${e.state === "done" ? "✓" : e.state === "failed" ? "✗" : "…"} ${e.label}`;
        j.lines = [...steps];
        panel(j);
        if (s.narrate === "voice" && e.state === "start") void h.speak(progressLine(e.label, e.n, persona, sir), false, undefined, true);
      } else if (e.kind === "panel") showPanel({ id: e.panel.id, title: e.panel.title, lines: e.panel.lines, ttlMs: 30_000 });
      else if (e.kind === "done" && (j.state as string) !== "cancelled") {
        j.state = e.steps.some((x) => !x.ok) && !e.steps.some((x) => x.ok) ? "failed" : "done";
        panel(j);
        if (e.text) await h.speak(`About “${clip(j.said, 40)}”${sir}: ${e.text}`, false, undefined, true);
      } else if (e.kind === "error") {
        j.state = "failed";
        panel(j);
        await h.speak(`The job “${clip(j.said, 40)}” ran into trouble${sir}.`, false, undefined, true);
      }
    }
  } finally {
    if (j.state === "running") j.state = "done";
    pump(h, s, fast, smart, raw);
  }
}
