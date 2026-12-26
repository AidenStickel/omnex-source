// Companion chat (Part 1d): is a typed message an Omnex command (open apps, run commands, downloads, companion
// commands…)? Voice control's built-in rules decide, spending no AI tokens: every part of the sentence must be a
// known command. Chat steps (send to the AI, retry…) never count, so a question always reaches the AI. Also the
// Code project a request belongs to. Tests in tests/ui/companionChatPlan.test.mjs.
import { describeStep, matchCommand, type Step } from "../../voice/commands.ts";
import type { PlanStep } from "./plan.ts";

/** Voice control's own split (voice/smart.ts splitParts, kept in step): "a, then b; c and d". */
const SEPARATORS = /\s*(?:,?\s*and then\s+|,?\s*then\s+|;\s*|,\s*and\s+|,\s+)\s*/i;
function splitParts(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(SEPARATORS).map((p) => p.trim()).filter(Boolean)) {
    const bits = part.split(/\s+and\s+/i);
    if (bits.length > 1 && bits.every((b) => matchCommand(b))) out.push(...bits);
    else out.push(part);
  }
  return out;
}

const CHAT_STEPS = new Set(["send_message", "new_chat", "regenerate", "read_last_answer", "copy_last_answer", "stop", "chat_rename", "chat_delete", "open_chat"]);

/** The commands a typed message runs, or null when it is for the AI. */
export function agentSteps(text: string): Step[] | null {
  const t = text.trim();
  if (!t || t.length > 300 || /\n/.test(t)) return null;
  const parts = splitParts(t);
  const steps: Step[] = [];
  for (const p of parts) {
    const s = matchCommand(p);
    if (!s || CHAT_STEPS.has(s.action)) return null;
    steps.push(s);
  }
  return steps.length ? steps : null;
}

/** Steps that ask first when they run (voice control's confirm decides; this only marks the plan line). */
const RISKY = /^(power|pc_action|run_command|shell|delete|uninstall|install|send|email|download|close_app|kill|chat_delete|delete_last_note|switchacct)/;
const riskyStep = (s: Step) => RISKY.test(s.action) || (s.action === "companion" && /^(jobs|switchacct)$/.test(String(s.args.op ?? "")) && /stop|switch/.test(String(s.args.arg ?? s.args.op)));

/** Steps as plan lines (risky ones still ask when they run). */
export const planSteps = (steps: Step[]): PlanStep[] => steps.map((s) => ({ text: describeStep(s), risky: riskyStep(s) }));

export interface EnvLite {
  id: string;
  name: string;
  lastUsed: number;
}

/** The Code environment for a request: the one named in it, else the one used last. */
export function pickEnv<E extends EnvLite>(envs: E[], project: string | null): E | null {
  if (!envs.length) return null;
  if (project) {
    const p = project.toLowerCase();
    const hit = envs.find((e) => e.name.toLowerCase() === p) ?? envs.find((e) => e.name.toLowerCase().includes(p));
    if (hit) return hit;
  }
  return [...envs].sort((a, b) => b.lastUsed - a.lastUsed)[0];
}

/** A Code session's status → the job list's (null while it simply runs). */
export function codeJobStatus(status: string): "done" | "failed" | "needs" | "stopped" | null {
  if (status === "finished" || status === "idle") return "done";
  if (status === "failed" || status === "limited") return "failed";
  if (status === "waiting") return "needs";
  if (status === "stopped") return "stopped";
  return null;
}
