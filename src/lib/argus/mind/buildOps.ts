// Argus Mind voice work, part 3: "build me …" (a Code mode session in a new project folder), "fix my PC problem"
// (diagnose, propose, run each step only after the owner's OK), own skills (drafted, tested, approved) and the
// self-improvement job (argus.selfImprove). Loaded on first use (voiceOps.ts and the Argus mind card).
import { invoke } from "@tauri-apps/api/core";
import { NAVIGATE } from "../../api";
import { loadMind, mindApi, rawGet, rawSet } from "./api.ts";
import { buildPrompt, FIX_SYSTEM, fixPrompt, freeName, parseFixPlan, planLine, projectName } from "./builder.ts";
import { afterTest, due, noteMiss, parseState, pendingLine, skillName, skillTargets, STATE_KEY, type ImproveState } from "./improve.ts";
import { changed, mind } from "./state.ts";
import type { Said } from "./ops.ts";

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "something went wrong");
const codeCall = <T>(action: Record<string, unknown>) => invoke<T>("code_call", { action });
const split = (key: string) => {
  const [p, m] = key.split("::");
  return { providerId: p, model: m };
};

// ---------------------------------------------------------------- build me …

async function projectsRoot(dir: string): Promise<string> {
  if (dir) return dir;
  const { documentDir, join } = await import("@tauri-apps/api/path");
  const docs = await documentDir();
  const root = await join(docs, "Omnex Projects");
  await codeCall({ type: "folderCreate", parent: docs, name: "Omnex Projects" }).catch(() => {}); // already there is fine
  return root;
}

export async function build(what: string): Promise<Said> {
  const w = what.trim();
  if (!w) return { say: "What should I build?" };
  const { s } = await loadMind();
  const root = await projectsRoot(s.projectsDir);
  const state = await codeCall<{ envs: { name: string; folders: string[] }[] }>({ type: "state" }).catch(() => ({ envs: [] }));
  const name = freeName(projectName(w), state.envs.map((e) => e.name));
  const made = await codeCall<{ path: string }>({ type: "folderCreate", parent: root, name }).catch((e) => ({ path: "", err: errText(e) }));
  if (!made.path) return { say: `I couldn't make the project folder: ${(made as { err?: string }).err ?? "unknown error"}.` };
  const env = await codeCall<{ id: string }>({ type: "envSave", env: { id: "", name, folders: [made.path], vars: [], pinned: false, source: "omnex", keepSync: false, worktrees: false, createdAt: Date.now(), lastUsed: Date.now() } });
  await codeCall<{ id: string }>({ type: "start", envId: env.id, prompt: buildPrompt(w), agent: s.buildAgent, mode: s.buildMode, title: name, worktree: false });
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "code" }));
  return { say: `Started building ${name} in Code mode, in ${made.path}. I'll keep it going there; check the Code page for progress and approvals.` };
}

// ---------------------------------------------------------------- fix my PC problem

export async function diagnose(problem: string): Promise<Said> {
  const p = problem.trim() || "the PC feels slow or something is failing";
  const { s } = await loadMind();
  const d = await mindApi.diagnose();
  const ans = await mindApi.ask(s.localModel, "local", FIX_SYSTEM, fixPrompt(p, d.events, d.facts), 700);
  const plan = parseFixPlan(ans);
  if (!plan) return { say: "I read the logs but couldn't form a clear fix. The Argus mind card has the error list." };
  mind.fix = { ...plan, problem: p, done: [] };
  changed();
  return { say: planLine(plan) };
}

/** Runs one approved step (the card's Approve button, or a spoken yes for "run step 1"). */
export async function runFixStep(i: number, confirmed: boolean): Promise<Said> {
  const f = mind.fix;
  const step = f?.steps[i];
  if (!f || !step) return { say: "There's no fix step with that number." };
  if (!confirmed) return { say: `Step ${i + 1}: ${step.describe} Approve it to run.` };
  try {
    const out = await mindApi.fixRun(step.command, true);
    f.done.push(i);
    changed();
    return { say: `Step ${i + 1} done.${out.trim() ? ` ${out.trim().split("\n").slice(-1)[0].slice(0, 160)}` : ""}` };
  } catch (e) {
    return { say: errText(e) };
  }
}

// ---------------------------------------------------------------- own skills and self-improvement

const ls = async () => (await import("../../localSkills")).ls;

async function state(): Promise<ImproveState> {
  return parseState(await rawGet(STATE_KEY));
}
async function save(st: ImproveState) {
  await rawSet(STATE_KEY, JSON.stringify(st));
  changed();
}

/** Something Argus couldn't do: noted for the next improvement run. */
export async function noteCant(request: string) {
  const { s } = await loadMind();
  if (!s.ownSkills) return;
  await save(noteMiss(await state(), request));
}

/** Drafts a local skill for one request, tests it with the local model, and leaves it off until approved. */
export async function draftSkill(request: string, mode: "overnight" | "auto" | "asked"): Promise<string> {
  const { s } = await loadMind();
  const { providerId, model } = split(s.localModel);
  const l = await ls();
  const d = await l.draft(`A skill so Argus (the desktop assistant) can do this when asked: ${request}`, null, providerId, model);
  const name = skillName(request);
  await l.save(name, d.description, d.body, ["argus"], true);
  await l.set(name, { enabled: false });
  const t = await l.test(name, providerId, model).catch(() => ({ result: "no" }));
  const st = await state();
  if (afterTest(mode, t.result) === "enable") {
    await l.set(name, { enabled: true });
    await save({ ...st, misses: st.misses.filter((m) => m.text !== request) });
    return `${name} (on, passed its test)`;
  }
  await save({ ...st, misses: st.misses.filter((m) => m.text !== request), pending: [{ name, description: d.description, from: request, test: (t.result as "yes" | "partly" | "no") ?? "", at: Date.now() }, ...st.pending.filter((p) => p.name !== name)].slice(0, 20) });
  return `${name} (waiting for your OK)`;
}

export async function approveSkill(name: string, ok: boolean): Promise<Said> {
  const st = await state();
  const p = st.pending.find((x) => x.name === name) ?? (name ? null : st.pending[0]);
  if (!p) return { say: "No skill is waiting." };
  if (ok) await (await ls()).set(p.name, { enabled: true });
  await save({ ...st, pending: st.pending.filter((x) => x !== p) });
  return { say: ok ? `Turned on ${p.name.replace(/^argus-/, "").replace(/-/g, " ")}.` : `Left ${p.name} off. It stays in Skills if you change your mind.` };
}

export async function pendingSkills(): Promise<Said> {
  return { say: pendingLine((await state()).pending) };
}

let running = false;
/** One improvement run: tidy misses, re-check waiting skills, draft skills for repeated misses. */
export async function improveRun(askedNow = false): Promise<Said> {
  if (running) return { say: "I'm already improving myself." };
  const { s } = await loadMind();
  running = true;
  try {
    const st = await state();
    const targets = skillTargets(st, askedNow);
    const made: string[] = [];
    if (s.ownSkills) for (const m of targets) made.push(await draftSkill(m.text, s.selfImprove).catch((e) => `none for “${m.text}” (${errText(e)})`));
    await save({ ...(await state()), lastRun: Date.now() });
    return { say: made.length ? `Done. New skills: ${made.join("; ")}.` : "Done. Nothing new to learn right now." };
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Every 10 minutes: runs the job when its setting says it's due (overnight / auto at night while idle). */
export function startImprove() {
  if (timer || typeof window === "undefined") return;
  timer = setInterval(() => void (async () => {
    const { s } = await loadMind();
    const [st, idle, ap] = await Promise.all([state(), mindApi.idle().catch(() => ({ idleSecs: 0, gameMode: true })), import("../../voice/v3/autopilot")]);
    if (!ap.autopilotBusy() && due(s.selfImprove, st, idle)) await improveRun(false);
  })().catch(() => {}), 10 * 60_000);
}
