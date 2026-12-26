// Calibration framework: CRT Bot guides it (owner's answer 3). For each step he plays the step's animation and
// shows the instruction in his bubble (TELL_EVENT "play" / "say", the companion's own paths) and says it with
// Omnex's voice when "How much it talks" allows (Silent keeps it in the bubble). "Nice!" is bubble and
// animation only, so nothing talks over the next recording. The window shows every step too, so with the
// companion off it still works. Speaking goes through the voice controller passed in (it is silent when voice
// control is off).
import type { CalStep } from "./types";

export interface Guide {
  /** Demonstrates and says the step; resolves when he has finished talking (then the step may listen). */
  step(step: CalStep): Promise<void>;
  /** "Nice!" or "Let's try that again". */
  cheer(ok: boolean): void;
  say(text: string, anim?: string): Promise<void>;
  stop(): void;
}

const NICE = ["Nice!", "Got it!", "Perfect!", "Great!", "That's it!"];

export function crtGuide(deps: { speak?: (text: string) => Promise<void>; stopSpeaking?: () => void; settings?: Record<string, string> }): Guide {
  const raw = deps.settings ?? {};
  const companionOn = raw["companion.on"] === "1";
  const talk = Number.isFinite(Number(raw["companion.talk"])) && raw["companion.talk"] !== undefined ? Number(raw["companion.talk"]) : 2;
  let stopped = false;
  const tell = (op: string, arg = "") => {
    if (!companionOn || stopped) return;
    void import("@tauri-apps/api/event")
      .then(async (ev) => ev.emit((await import("../companion/events")).TELL_EVENT, arg ? { op, arg } : { op }))
      .catch(() => {});
  };
  const say = async (text: string, anim?: string) => {
    if (stopped || !text) return;
    if (anim) tell("play", anim);
    tell("say", text);
    if (talk >= 1 && deps.speak) await deps.speak(text).catch(() => {});
  };
  return {
    step: (s) => say(s.say || s.title, s.anim),
    cheer(ok) {
      tell("play", ok ? "happy" : "worried");
      tell("say", ok ? NICE[Math.floor(Math.random() * NICE.length)] : "Let's try that one again.");
    },
    say,
    stop() {
      stopped = true;
      deps.stopSpeaking?.();
    },
  };
}
