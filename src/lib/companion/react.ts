// Companion Part 1b: its reactions to other voice commands (registry.ts tells it about every step that ran).
// A screenshot flashes, a timer becomes a countdown sign it holds, music makes it dance, a hot PC makes it
// sweat, "stop listening" makes it nap. reactionFor is pure (tests: tests/ui/companionReact.test.mjs).
import type { Step } from "../voice/commands";
import type { RunResult } from "../voice/registry";
import { parseDuration } from "../voice/everyday.ts";
import { live } from "./live.ts";
import { tune } from "./tune.ts";

export type Tell = { op: string; arg?: string };

/** "The processor is at 95 percent, … 84 degrees" → hot. */
export function isHot(say: string): boolean {
  const cpu = Number(say.match(/processor is at (\d+)/)?.[1] ?? 0);
  const temp = Number(say.match(/(\d+) degrees/)?.[1] ?? 0);
  return cpu >= tune("brain.hotCpuPct") || temp >= tune("brain.hotTempC");
}

/** What the companion does after a step ran, and a timer to remember (seconds, text), if any. */
export function reactionFor(st: Step, r: RunResult, now = Date.now()): { tells: Tell[]; rang?: { secs: number; text: string }; userName?: string } {
  const a = st.args;
  const failed = /^(That didn't work|I couldn't|There's no)/.test(r.say);
  if (failed) return { tells: [{ op: "play", arg: "worried" }] };
  switch (st.action) {
    case "screenshot": return { tells: [{ op: "flash" }, { op: "play", arg: "happy" }] };
    case "timer": {
      const secs = parseDuration(String(a.duration ?? "")) ?? 0;
      if (!secs) return { tells: [] };
      return { tells: [{ op: "sign", arg: JSON.stringify({ endsAt: now + secs * 1000, label: "Timer" }) }], rang: { secs, text: "timer" } };
    }
    case "reminder": {
      const secs = parseDuration(String(a.duration ?? "")) ?? 0;
      return { tells: [{ op: "play", arg: "happy" }], rang: secs ? { secs, text: String(a.text ?? "reminder") } : undefined };
    }
    case "timers_cancel": return { tells: [{ op: "signoff" }] };
    case "media": {
      const op = String(a.op ?? "");
      if (op === "play") return { tells: [{ op: live.mode === "party" ? "dance" : "play", arg: live.mode === "party" ? undefined : "happy" }] };
      if (op === "next" || op === "previous") return { tells: [{ op: "play", arg: "surprised" }] };
      return { tells: [{ op: "play", arg: "happy" }] };
    }
    case "play_media": return { tells: [{ op: "dance" }] };
    case "volume": return { tells: [{ op: "play", arg: a.op === "up" ? "excited" : "happy" }] };
    case "pc_status": return { tells: [isHot(r.say) ? { op: "sweat" } : { op: "play", arg: "happy" }] };
    case "new_note": return { tells: [{ op: "flash" }] };
    case "voice_sleep": return { tells: [{ op: "sleep" }] };
    case "copy_last_answer": return { tells: [{ op: "play", arg: "happy" }] };
    case "remember_fact": return { tells: [{ op: "play", arg: "happy" }], userName: /^my name$/i.test(String(a.key ?? "")) ? String(a.value ?? "") : undefined };
    default: return { tells: [] };
  }
}

export async function reactTo(st: Step, r: RunResult) {
  if (st.action === "companion") return;
  const x = reactionFor(st, r);
  if (!x.tells.length && !x.rang && !x.userName) return;
  const { tell, saveCompanion } = await import("./cmdKit");
  const gap = tune("brain.reactGapMs");
  x.tells.forEach((t, i) => tell(t.op, t.arg ?? "", i * gap));
  if (x.rang) (await import("./ops1bMore")).scheduleRang(x.rang.secs, x.rang.text);
  if (x.userName) await saveCompanion({ userName: x.userName.replace(/\b\w/g, (c) => c.toUpperCase()) });
}
