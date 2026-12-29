// Smart pick (owner, 2026-12-28): the default AI of the Home ask box and of new chats, all on this PC. Each message
// goes to the quick local model (Argus → Mind "Quick model", default qwen3:4b) or the smart local model (Argus → Mind
// "Local model", default qwen4:35b-a3b) by a fixed rule with no AI call:
//   hard when the message has files, code, math, is long (over 30 words or 280 characters), asks several questions,
//   or asks to explain, compare, plan, analyze, summarize, debug, prove or write something long; quick otherwise.
// Pure, so it can be tested: tests/ui/smartPick.test.mjs. The live lookup of installed models is smartPickRt.ts.

// The model key and chip label: smartPickKey.ts.

export type SmartRoute = "quick" | "hard";

const CODE = /```|`[^`\n]+`|=>|\w\([^)]*\)\s*[{;]|\b(def|function|class|const|let|var)\s+\w+\s*[=({:]|\bimport\s+[\w{*]|\bselect\s.+\sfrom\b|\b(stack ?trace|traceback|segfault|regex|code)\b|[{};]\s*$/im;
const MATH = /\d\s*[-+*/^%=×÷]\s*\d|\b(integral|derivative|equation|algebra|calculus|probability|sqrt|logarithm|percent of|solve for)\b/i;
const HARD = /\b(why|explain|compare|comparison|difference|differences|versus|vs\.?|pros and cons|trade-?offs?|step[- ]by[- ]step|plan|strategy|analy[sz]e|analysis|summari[sz]e|review|debug|refactor|prove|proof|derive|design|architecture|recommend|evaluate|critique|essay|report|outline|translate)\b/i;

/** Quick or hard for one message, and the reason in a few words (shown under the answer). */
export function smartRoute(text: string, attachments = 0): { route: SmartRoute; reason: string } {
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (attachments > 0) return { route: "hard", reason: "it has files" };
  if (CODE.test(t)) return { route: "hard", reason: "it has code" };
  if (MATH.test(t)) return { route: "hard", reason: "it has math" };
  if (words > 30 || t.length > 280) return { route: "hard", reason: "it is long" };
  if ((t.match(/\?/g) ?? []).length > 1) return { route: "hard", reason: "it asks several things" };
  if (HARD.test(t)) return { route: "hard", reason: "it needs reasoning" };
  return { route: "quick", reason: "it is short and simple" };
}

/** Billions of parameters read from a model name ("qwen4:35b-a3b" → 35, "llama3.2:1b" → 1); null when unknown. */
export function sizeOf(key: string): number | null {
  const m = /(\d+(?:\.\d+)?)b\b/i.exec(key.split("::")[1] ?? key);
  return m ? Number(m[1]) : null;
}

const same = (have: string, want: string) => have === want || have.replace(/:latest$/, "") === want.replace(/:latest$/, "");

/** The installed local model ("provider::model") that answers: the route's pick, else the other pick, else the
 *  smallest (quick) or biggest (hard) installed model by name, else the first one; null when nothing is installed. */
export function smartModel(route: SmartRoute, local: string[], quick: string, smart: string): string | null {
  if (!local.length) return null;
  for (const want of route === "hard" ? [smart, quick] : [quick, smart]) {
    const hit = local.find((k) => same(k, want));
    if (hit) return hit;
  }
  const sized = local.filter((k) => sizeOf(k) !== null).sort((a, b) => sizeOf(a)! - sizeOf(b)!);
  if (sized.length) return route === "hard" ? sized[sized.length - 1] : sized[0];
  return local[0];
}
