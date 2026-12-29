// Phone voice update: one "Hey Omnex" turn from the phone, run through the same voice pipeline as the
// desktop (built-in commands first, then the AI, the same refusals and confirm rules). The PC side
// (src-tauri/src/phone_voice.rs) hears the phone's recording and speaks the reply; this decides and
// does. Pure apart from the injected `run` and `ai` (tests: tests/ui/phoneVoice.test.mjs).
import { describeStep, isForbidden, needsConfirm, parseAiActions, type Step } from "./commands.ts";
import { formatDuration } from "./everyday.ts";
import { remember, understand, type Macro, type VoiceMemory } from "./smart.ts";
import { matchWake } from "./text.ts";
import type { RunCtx, RunResult } from "./registry.ts";

export interface PhoneTurnIn {
  text: string;
  confirmId?: string | null;
  yes?: boolean | null;
}

/** What goes back to Rust (phone_voice::Turn). */
export interface PhoneTurn {
  status: "done" | "confirm" | "ask" | "nothing" | "error";
  reply: string;
  actions: string[];
  phoneActions: { kind: string; [k: string]: unknown }[];
  confirmId?: string;
  via: string;
}

export interface PhoneDeps {
  wakePhrase: string;
  macros: Macro[];
  /** Runs one step on the PC. `phone` collects steps for the phone and text to read aloud. */
  run: (st: Step, confirmed: boolean, phone: PhoneSide) => Promise<RunResult>;
  /** The AI's raw action plan for text the built-in commands don't know; null when AI understanding is off. */
  ai: ((text: string) => Promise<string>) | null;
  newId?: () => string;
  now?: () => number;
}

/** Steps for the phone itself and text to read aloud there. */
export interface PhoneSide {
  actions: PhoneTurn["phoneActions"];
  spoken: string[];
}

/** A risky step waits this long for the phone's "confirm". */
export const CONFIRM_TTL_MS = 60_000;
/** Actions that need the PC's screen in front of you. */
const SCREEN_ONLY = new Set(["press", "read_screen"]);

interface Pending {
  steps: Step[];
  say: string;
  at: number;
}

export class PhoneVoice {
  memory: VoiceMemory = {};
  private pending = new Map<string, Pending>();
  private deps: PhoneDeps;
  constructor(deps: PhoneDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? Date.now();
  }

  async turn(req: PhoneTurnIn): Promise<PhoneTurn> {
    const now = this.now();
    for (const [k, p] of this.pending) if (now - p.at > CONFIRM_TTL_MS) this.pending.delete(k);
    if (req.confirmId) {
      const p = this.pending.get(req.confirmId);
      this.pending.delete(req.confirmId);
      if (!p) return out("error", "That question has expired, so nothing was done. Ask again.");
      if (!req.yes) return out("done", "Cancelled. Nothing was done.");
      return this.execute(p.steps, p.say, true, "confirmed");
    }
    let text = (req.text ?? "").trim();
    const w = matchWake(text, this.deps.wakePhrase);
    if (w.matched) text = w.rest.trim();
    if (!text) return out("nothing", "Yes? Say a command after the wake phrase.");
    const u = understand(text, this.memory, this.deps.macros, now);
    let steps = u.steps;
    let say = "";
    let via = u.source === "none" ? "" : u.source === "macro" ? `your command “${u.macro}”` : "built-in";
    if (!steps.length) {
      if (!this.deps.ai) return out("nothing", "I didn't understand that. Try “open notes”, or turn on Local AI for voice control on the PC.");
      let raw: string;
      try {
        raw = await this.deps.ai(text);
      } catch (e) {
        return out("error", `I couldn't ask the AI: ${e instanceof Error ? e.message : String(e)}`);
      }
      const parsed = parseAiActions(raw);
      if (!parsed.ok) return out("nothing", "I didn't understand that.");
      via = "AI";
      if (!parsed.steps.length) return { ...out("done", parsed.say || "I can't do that yet."), via };
      steps = parsed.steps;
      say = parsed.say;
    }
    const bad = steps.find(isForbidden);
    if (bad) return { ...out("done", bad.action.includes("press") ? "I don't press buy, pay or send-money buttons. Please do that yourself." : "I don't type passwords or card numbers. Please type that yourself."), via };
    const screen = steps.find((s) => SCREEN_ONLY.has(s.action));
    if (screen) return { ...out("done", "That needs the PC's screen in front of you. Do it on the PC."), via };
    const missing = steps.find((s) => s.missing);
    if (missing) return { ...out("ask", missing.ask ?? "Which one? Say the whole command again with that detail."), via };
    if (steps.some(needsConfirm)) {
      const id = this.deps.newId?.() ?? `c${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      this.pending.set(id, { steps, say, at: now });
      const plan = steps.map(describeStep);
      return { status: "confirm", reply: `This will ${plan.join(", then ").replace(/^./, (c) => c.toLowerCase())}. Say confirm or cancel.`, actions: plan, phoneActions: [], confirmId: id, via };
    }
    return this.execute(steps, say, false, via);
  }

  private async execute(steps: Step[], aiSay: string, confirmed: boolean, via: string): Promise<PhoneTurn> {
    const side: PhoneSide = { actions: [], spoken: [] };
    const said: string[] = [];
    const done: string[] = [];
    for (const st of steps) {
      let r: RunResult;
      try {
        r = await this.deps.run(st, confirmed, side);
      } catch (e) {
        r = { say: `That didn't work: ${e instanceof Error ? e.message : String(e)}` };
      }
      done.push(describeStep(st));
      if (r.say) said.push(r.say);
    }
    this.memory = remember(this.memory, steps, this.now());
    const reply = [...said, ...side.spoken].join(" ").trim() || aiSay || "Done.";
    return { status: "done", reply, actions: done, phoneActions: side.actions, via };
  }
}

function out(status: PhoneTurn["status"], reply: string): PhoneTurn {
  return { status, reply, actions: [], phoneActions: [], via: "" };
}

/** The run context for a phone turn: no screen panel, no PC speaker; timers go to the phone's Clock. */
export function phoneCtx(host: Pick<RunCtx, "page" | "settings" | "setSetting">, macros: Macro[], confirmed: boolean, side: PhoneSide): RunCtx {
  return {
    ...host,
    confirmed,
    speak: async (t: string) => {
      side.spoken.push(t);
    },
    stopSpeaking: () => {},
    sleep: () => {},
    showHelp: () => {
      side.spoken.push("The command list is on the PC: say help there, or open the Voice screen's examples.");
    },
    voice: async () => "Change the voice on the PC, in Settings → General → Voice control.",
    library: async () => ({ say: "Pick voices in the Voice Library on the PC." }),
    undo: async () => "Undo that on the PC.",
    macros: {
      list: () => macros,
      add: () => "Teach custom commands on the PC.",
      rename: () => "Rename custom commands on the PC.",
      remove: () => "Remove custom commands on the PC.",
    },
    timers: {
      start: (seconds: number, label: string, text?: string) => {
        side.actions.push({ kind: "timer", seconds, label: text ?? label });
        return text ? `Okay, your phone will remind you in ${formatDuration(seconds)}.` : `Timer set for ${formatDuration(seconds)} on your phone.`;
      },
      cancel: () => 0,
      status: () => "Timers from your phone run in its Clock app.",
    },
  };
}
