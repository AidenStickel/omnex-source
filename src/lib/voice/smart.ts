// Voice control: the "smarter" layer, still zero tokens (tests: tests/ui/voiceSmart.test.mjs).
// - Several commands in one sentence ("take a note X and then open notes").
// - Follow-ups that use what you just did ("open it", "close it", "do the same for Godot", "again").
// - Custom commands you teach ("when I say work mode, open VS Code and Chrome"), saved per computer.
// - Asking one short question when a detail is missing, then carrying on with the answer.
import { matchCommand, type ArgValue, type Step } from "./commands.ts";
import { parseDuration } from "./everyday.ts";
import { cleanTranscript, confirmReply, normalize, similarity } from "./text.ts";
import { switchOn } from "./v3/switches.ts";

/** What the last command acted on stays usable for this long. */
export const FOLLOW_MS = 5 * 60_000;

export interface Macro {
  phrase: string;
  commands: string[];
}

export interface VoiceMemory {
  last?: { step: Step; at: number };
  /** The app, site, chat or folder the last command acted on. */
  target?: { action: string; slot: string; value: string; at: number };
  /** The custom command made most recently (for "call it X instead"). */
  lastMacro?: string;
}

export interface Understood {
  steps: Step[];
  source: "single" | "multi" | "macro" | "followup" | "none";
  macro?: string;
}

/** The detail each action is "about", used by follow-ups. */
const MAIN_SLOT: Record<string, string> = {
  open_app: "name", switch_app: "name", window: "name", open_website: "target", new_tab: "target", web_search: "query", search: "query",
  open_folder: "place", open_file: "name", open_chat: "query", open_project: "query", code_open_session: "query", code_stop: "query",
  new_note: "text", send_message: "text", type_text: "text", open_page: "page", switch_model: "query",
};

const SEPARATORS = /\s*(?:,?\s*and then\s+|,?\s*then\s+|;\s*|,\s*and\s+|,\s+)\s*/i;

/** Splits a sentence into command-sized parts. " and " splits only where both sides are commands. */
/** The whole sentence is exactly one fixed command (no free-text blanks: its only argument is the companion op),
 *  e.g. "wake up, daddy's home": it isn't split at the comma into "wake up" + "daddy's home" (2026-12-27). */
function oneFixedCommand(text: string): boolean {
  const st = matchCommand(text);
  return !!st && Object.keys(st.args ?? {}).every((k) => k === "op");
}

export function splitParts(text: string): string[] {
  if (oneFixedCommand(text)) return [text];
  const coarse = text.split(SEPARATORS).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const part of coarse) {
    const bits = part.split(/\s+and\s+/i);
    if (bits.length > 1 && bits.every((b) => matchCommand(b))) out.push(...bits);
    else out.push(part);
  }
  return out;
}

/** Fixes a step using the step before it ("open youtube and search lofi" searches YouTube). */
function withContext(st: Step, prev: Step | undefined): Step {
  if (!prev) return st;
  const browsing = prev.action === "open_website" || prev.action === "new_tab" || prev.action === "web_search";
  if (st.action === "search" && browsing) {
    const yt = String(prev.args.target ?? prev.args.engine ?? "").includes("youtube");
    return { action: "web_search", args: yt ? { query: st.args.query, engine: "youtube" } : { query: st.args.query, ...(prev.args.browser ? { browser: prev.args.browser } : {}) } };
  }
  if ((st.action === "open_website" || st.action === "new_tab" || st.action === "web_search") && !st.args.browser && prev.action === "open_app" && /chrome|edge|firefox|brave/.test(String(prev.args.name))) {
    const b = String(prev.args.name).match(/chrome|edge|firefox|brave/)![0];
    return { ...st, args: { ...st.args, browser: b } };
  }
  return st;
}

const fresh = (at: number | undefined, now: number) => at !== undefined && now - at < FOLLOW_MS;

/** "open it", "close it", "do the same for godot", "again". */
function followUp(n: string, mem: VoiceMemory, now: number): Step | null {
  const t = mem.target && fresh(mem.target.at, now) ? mem.target : null;
  const last = mem.last && fresh(mem.last.at, now) ? mem.last.step : null;
  if (/^(open|launch|start|show) (it|that|that one|this)( again)?$/.test(n) && t) {
    if (t.action === "open_website" || t.action === "new_tab") return { action: "open_website", args: { target: t.value } };
    if (t.action === "open_folder") return { action: "open_folder", args: { place: t.value } };
    if (t.action === "open_file") return { action: "open_file", args: { name: t.value } };
    if (t.action === "open_chat") return { action: "open_chat", args: { query: t.value } };
    return { action: "open_app", args: { name: t.value } };
  }
  const win = n.match(/^(close|quit|minimize|maximize|restore) (it|that|that one|this)$/);
  if (win && t && (t.action === "open_app" || t.action === "switch_app" || t.action === "window")) {
    const op = win[1] === "quit" ? "close" : win[1];
    return { action: "window", args: { op, name: t.value } };
  }
  const same = n.match(/^(?:do |now )?(?:the )?same (?:thing )?(?:for|with) (.+)$|^(?:now|and|also) (?:for|with) (.+)$/);
  if (same && last && MAIN_SLOT[last.action]) {
    const value = (same[1] ?? same[2]).trim();
    return { action: last.action, args: { ...last.args, [MAIN_SLOT[last.action]]: value } };
  }
  return null;
}

function expandMacro(n: string, macros: Macro[]): Macro | null {
  let best: { m: Macro; s: number } | null = null;
  for (const m of macros) {
    const s = similarity(n, normalize(m.phrase));
    if (s >= 0.85 && (!best || s > best.s)) best = { m, s };
  }
  return best?.m ?? null;
}

/** The steps for what was said: custom commands, follow-ups, several commands, or one. */
export function understand(said: string, mem: VoiceMemory, macros: Macro[], now = Date.now()): Understood {
  const clean = cleanTranscript(said);
  const n = normalize(clean);
  if (!n) return { steps: [], source: "none" };
  const macro = expandMacro(n, macros);
  if (macro) {
    const steps: Step[] = [];
    for (const c of macro.commands) {
      const st = matchCommand(c);
      if (st) steps.push(withContext(st, steps[steps.length - 1]));
    }
    return { steps, source: "macro", macro: macro.phrase };
  }
  const fu = followUp(n, mem, now);
  if (fu) return { steps: [fu], source: "followup" };
  if (/^when i say /i.test(clean)) {
    const st = matchCommand(clean);
    return st ? { steps: [st], source: "single" } : { steps: [], source: "none" };
  }
  const parts = splitParts(clean);
  if (parts.length > 1) {
    const steps: Step[] = [];
    for (const p of parts) {
      const st = followUp(normalize(p), mem, now) ?? matchCommand(p);
      if (!st) {
        steps.length = 0;
        break;
      }
      steps.push(withContext(st, steps[steps.length - 1]));
    }
    if (steps.length) return { steps, source: "multi" };
  }
  const one = matchCommand(clean);
  if (one?.action === "repeat" && mem.last && fresh(mem.last.at, now)) return { steps: [{ ...mem.last.step, meta: undefined }], source: "followup" };
  return one ? { steps: [one], source: "single" } : { steps: [], source: "none" };
}

/** Remembers what was done, for follow-ups. "undo" and "repeat" don't replace the memory. */
export function remember(mem: VoiceMemory, steps: Step[], now = Date.now()): VoiceMemory {
  if (!switchOn("memory")) return mem;
  const real = steps.filter((s) => !["undo", "repeat", "help", "stop", "greet"].includes(s.action));
  if (!real.length) return mem;
  const last = real[real.length - 1];
  const next: VoiceMemory = { ...mem, last: { step: last, at: now } };
  for (let i = real.length - 1; i >= 0; i--) {
    const slot = MAIN_SLOT[real[i].action];
    const value = slot ? real[i].args[slot] : undefined;
    if (typeof value === "string" && value && !["send_message", "type_text", "new_note"].includes(real[i].action)) {
      next.target = { action: real[i].action, slot, value, at: now };
      break;
    }
  }
  const made = real.find((s) => s.action === "macro_create");
  if (made) next.lastMacro = String(made.args.phrase);
  return next;
}

/** Fills the missing detail from the spoken answer. null = cancelled or still missing. */
export function fillSlot(st: Step, answer: string): Step | null {
  const a = cleanTranscript(answer).replace(/[.!?]+$/, "").trim();
  if (!a || confirmReply(a) === "no") return null;
  const slot = st.missing;
  if (!slot) return st;
  if (slot === "duration" && !parseDuration(a)) return null;
  const value: ArgValue = slot === "level" ? String(Math.min(100, Number(a.replace(/\D+/g, "")) || 0)) : slot === "name" || slot === "query" ? normalize(a) : a;
  if (slot === "level" && !/\d/.test(a)) return null;
  return { action: st.action, args: { ...st.args, [slot]: value } };
}

/** A custom command from a macro_create step: its phrase and the commands it runs (only ones that work). */
export function macroFrom(st: Step): Macro | null {
  const phrase = normalize(String(st.args.phrase ?? ""));
  const commands = splitParts(String(st.args.commands ?? "")).filter((c) => matchCommand(c));
  if (!phrase || !commands.length || phrase.split(" ").length > 6) return null;
  return { phrase, commands };
}

export function parseMacros(raw: string | undefined): Macro[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((m) => m && typeof m.phrase === "string" && Array.isArray(m.commands)).map((m) => ({ phrase: String(m.phrase), commands: m.commands.map(String).slice(0, 10) })).slice(0, 100) : [];
  } catch {
    return [];
  }
}

/** Heard text that is mostly the reply Omnex was just saying (the speakers into the mic) is not a command. */
export function isEcho(heard: string, spoken: string): boolean {
  const h = normalize(heard).split(" ").filter(Boolean);
  const s = new Set(normalize(spoken).split(" ").filter(Boolean));
  if (!h.length || !s.size) return false;
  const shared = h.filter((w) => s.has(w)).length;
  return shared / h.length >= 0.6;
}
