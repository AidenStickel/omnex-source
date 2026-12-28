// Conditions plain code can judge better than a small model (Argus Brain 2, step 2.5): "hotter than 80", "over 90
// percent", "free at 4", "it rains". Null = not that kind of
// condition, so the model judges; "unclear" = that kind, but the results don't show it, so nothing is done.
// Pure: tests/ui/argusAgent.test.mjs.
import { numberWordsToDigits } from "../../voice/everyday.ts";
import { normalize } from "../../voice/text.ts";
import type { StepLog, Verdict } from "./loop.ts";

const MORE = "(?:more|over|above|hotter|higher|warmer|bigger|greater|fuller|longer|later)(?: than)?|exceeds?|at least|passes|past";
const LESS = "(?:less|under|below|colder|cooler|lower|fewer|smaller|shorter)(?: than)?|at most|drops? (?:under|below)";
const COMPARE = new RegExp(`\\b(${MORE}|${LESS}) (\\d+(?:\\.\\d+)?) ?(percent|degrees|minutes?|hours?|gigabytes?|gigs?|gb)?`);

/** "3 pm", "3:30 PM", "15:00" → minutes. A bare "4" in a plan means the afternoon up to 7, the morning after. */
function minutes(h: number, m: number, half?: string): number {
  if (half) return ((h % 12) + (half.toLowerCase().startsWith("p") ? 12 : 0)) * 60 + m;
  return (h >= 1 && h <= 7 ? h + 12 : h) * 60 + m;
}
const CLOCK = /\b(\d{1,2})(?::(\d{2}))? ?([ap])\.? ?m\b/gi;

export function byCode(condition: string, log: StepLog[]): Verdict | null {
  const c = numberWordsToDigits(normalize(condition));
  const not = /\b(?:not|isnt|arent|doesnt|dont|wont|no)\b/.test(c);
  const say = (yes: boolean): Verdict => ((yes !== not) ? "yes" : "no");
  const of = (tool: string) => log.filter((s) => s.ok && s.tool === tool).map((s) => s.result).join(" ");

  const cmp = COMPARE.exec(c);
  const pc = of("pc");
  const sky = of("weather");
  if (cmp && (pc || sky)) {
    const more = new RegExp(`^(?:${MORE})$`).test(cmp[1]);
    const limit = Number(cmp[2]);
    const equal = /at (?:least|most)/.test(cmp[1]);
    const test = (n: number): Verdict => say(more ? n > limit || (equal && n === limit) : n < limit || (equal && n === limit));
    const unit = /percent|degrees/.exec(cmp[3] ?? "")?.[0] ?? (/\b(?:hot|hotter|warm|warmer|cold|colder|cooler|temperature)\b/.test(c) ? "degrees" : "");
    if (pc) {
      if (unit === "percent") {
        const mem = /memory (\d+(?:\.\d+)?) of (\d+)/i.exec(pc);
        if (/\b(?:memory|ram)\b/.test(c)) return mem ? test((100 * Number(mem[1])) / Number(mem[2])) : "unclear";
        const part = /\b(?:cpu|processor)\b/.test(c) ? /processor[^,;]*?(\d+(?:\.\d+)?) percent/i : /\b(?:gpu|graphics)\b/.test(c) ? /graphics card[^,;]*?(\d+(?:\.\d+)?) percent/i : null;
        const m = part?.exec(pc);
        // The battery, a disk or the volume isn't in this report.
        return m ? test(Number(m[1])) : "unclear";
      }
      if (unit !== "degrees") return "unclear";
      const gpu = /\b(?:gpu|graphics)\b/.test(c) ? /graphics card[^,;]*?(\d+(?:\.\d+)?) degrees/i.exec(pc) : null;
      const all = gpu ? [Number(gpu[1])] : [...pc.matchAll(/(\d+(?:\.\d+)?) degrees/gi)].map((m) => Number(m[1]));
      if (!all.length || !/\b(?:pc|computer|cpu|processor|gpu|graphics|it|its|hot|hotter|temperature)\b/.test(c)) return "unclear";
      return test(more ? Math.max(...all) : Math.min(...all));
    }
    if (unit === "percent") {
      const rain = /(\d+) ?(?:%|percent) chance of rain/i.exec(sky);
      return /\b(?:rain|chance)\b/.test(c) ? test(rain ? Number(rain[1]) : 0) : "unclear";
    }
    if (unit !== "degrees" && cmp[3]) return "unclear";
    // "Hotter than 80 today" is about the day's high, "below 40 tonight" about its low; "is it over 60" about now.
    const day = /\b(?:today|tonight|tomorrow|later|gets?|going to|will)\b/.test(c);
    const m = (day ? (more ? /\bhigh(?: of)? (-?\d+)/i : /\blow(?: of)? (-?\d+)/i).exec(sky) : null) ?? (day && /\btomorrow\b/.test(c) ? null : /(-?\d+) degrees/.exec(sky));
    return m ? test(Number(m[1])) : "unclear";
  }

  const cal = of("calendar");
  if (cal && /\b(?:free|available|busy)\b/.test(c)) {
    const free = /\b(?:free|available)\b/.test(c);
    if (/^nothing on your calendar\b/i.test(cal.trim()) || /: nothing on your calendar/i.test(cal)) return say(free);
    const at = /\b(?:at|by) (\d{1,2})(?: (\d{2}))?(?: ?([ap]) ?m)?\b/.exec(c);
    if (!at) return free ? "unclear" : say(true);
    const want = minutes(Number(at[1]), Number(at[2] ?? 0), at[3]);
    let sure = !/\ball day\b|\band (?:\d+ )?more\b/i.test(cal);
    let busy = false;
    for (const part of cal.replace(/^[^:]{0,20}:\s+(?=\D|\d)/, "").split(/;\s+|,\s+(?=[A-Z][^,;]* at \d)/)) {
      const t = [...part.matchAll(CLOCK)].map((m) => minutes(Number(m[1]), Number(m[2] ?? 0), m[3]));
      if (!t.length) continue;
      if (t[1] !== undefined && t[1] > t[0]) busy ||= want >= t[0] && want < t[1];
      else if (want >= t[0] && want < t[0] + 60) busy = true;
      // No end time and not long before: it may still be going on.
      else if (want > t[0] && want < t[0] + 240) sure = false;
    }
    return busy ? say(!free) : sure ? say(free) : "unclear";
  }

  const timers = of("timers");
  if (timers && /\btimers?\b/.test(c)) {
    const none = /\bno (?:timers|reminders)\b/i.test(timers);
    const name = /\b(?:the|my) (\w+) timer\b/.exec(c)?.[1];
    const has = !none && (!name || new RegExp(`\\b${name}\\b`, "i").test(timers));
    return /\b(?:done|finished|over|up|ended|went off)\b/.test(c) ? say(!has) : /\b(?:running|going|set|on|left|any|no|a)\b/.test(c) ? say(has) : "unclear";
  }

  if (sky && /\b(?:rain|rains|raining|rainy|snow|snows|snowing|wet|dry)\b/.test(c)) {
    const now = /\b(?:raining|snowing)\b/.test(c) && !/\b(?:going to|will|later|tonight|tomorrow)\b/.test(c);
    const [first, ...rest] = sky.split(/(?=\b(?:Today|Tomorrow):)/);
    const part = (now ? first : rest.length ? rest.join(" ") : first).replace(/\d+ ?(?:%|percent) chance of rain|\b(?:no|without) (?:rain|snow)\b/gi, "");
    const words = /\bsnow/.test(c) ? /\bsnow/i.test(part) : /\b(?:rain\w*|drizz\w*|shower\w*|storm\w*|thunder\w*)\b/i.test(part);
    const chance = /(\d+) ?(?:%|percent) chance of rain/i.exec(sky);
    const wet = words || (!now && !/\bsnow/.test(c) && !!chance && Number(chance[1]) >= 50);
    return say(/\bdry\b/.test(c) ? !wet : wet);
  }
  return null;
}
