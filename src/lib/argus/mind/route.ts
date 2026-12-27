// Argus Mind (answer 15): local first, the cloud for hard questions, and Argus says so ("I asked Claude for that").
// Hardness is plain code (zero tokens): length, steps, proofs, code, long-form writing, comparisons with many parts.
// The local model is the measured default (qwen4:35b-a3b); the cloud model is Claude or ChatGPT through the plan
// sign-in (claude-cli / codex-cli), never an API key. Tests: tests/ui/argusMind.test.mjs.
import { modelLabel, type MindSettings } from "./settings.ts";

/** 0–10: how hard a question looks. 6 or more counts as hard. */
export function hardness(q: string): number {
  const t = q.toLowerCase();
  const words = t.split(/\s+/).filter(Boolean).length;
  let s = 0;
  if (words > 40) s += 3;
  else if (words > 20) s += 1;
  if (/\b(prove|proof|derive|theorem|formally)\b/.test(t)) s += 4;
  if (/\b(write|refactor|debug|implement)\b.*\b(code|function|program|script|class|regex|sql|algorithm)\b/.test(t)) s += 4;
  if (/\b(step[- ]by[- ]step|in detail|detailed|thorough|comprehensive|essay|report|plan for|strategy)\b/.test(t)) s += 3;
  if (/\b(compare|trade-?offs?|pros and cons|versus|vs\.?)\b/.test(t)) s += 2;
  if (/\b(why|explain how|how does|what would happen)\b/.test(t)) s += 1;
  if (/\b(legal|medical|diagnos|tax|contract|lawsuit)\w*/.test(t)) s += 2;
  if (/[=∫∑√^]|\d+\s*[*/^]\s*\d+.*[*/^]/.test(t)) s += 2;
  if (/\b(hard|tricky|complex|complicated|difficult)\b/.test(t)) s += 1;
  return Math.min(10, s);
}

export const HARD = 6;

export interface Route { where: "local" | "cloud" | "ask"; model: string; why: string }

/** Where a question goes. "ask the cloud" / "ask Claude" forces the cloud; "locally" / "offline" keeps it here. */
export function routeFor(s: Pick<MindSettings, "cloud" | "localModel" | "cloudModel">, q: string, offline = false): Route {
  const t = q.toLowerCase();
  const local: Route = { where: "local", model: s.localModel, why: "local first" };
  if (offline || s.cloud === "never" || /\b(locally|offline|on this pc|without the cloud)\b/.test(t)) return { ...local, why: offline ? "offline mode" : s.cloud === "never" ? "cloud is off" : "you asked for local" };
  if (/\b(ask|use) (the cloud|claude|chatgpt)\b/.test(t)) {
    const model = /chatgpt/.test(t) ? "codex-cli::default" : /claude/.test(t) ? "claude-cli::sonnet" : s.cloudModel;
    return { where: "cloud", model, why: "you asked" };
  }
  if (hardness(q) < HARD) return local;
  return s.cloud === "ask" ? { where: "ask", model: s.cloudModel, why: "hard question" } : { where: "cloud", model: s.cloudModel, why: "hard question" };
}

/** What Argus says before a cloud answer. */
export const cloudNote = (model: string) => `I asked ${modelLabel(model)} for that.`;

/** The question with the routing words taken off ("ask Claude what …" → "what …"). */
export const cleanQuestion = (q: string) => q.replace(/^(please )?(ask|use) (the cloud|claude|chatgpt)( to| about| for| what| how)?\s*/i, (_m, _a, _b, _c, d) => (d && /what|how/i.test(d) ? `${d.trim()} ` : "")).replace(/\s+(locally|offline|on this pc)$/i, "").trim();
