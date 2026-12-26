// CRT Bot on the phone, the pure part (row 9 of docs/superpowers/specs/2026-12-26-camera-companion-next.md): what the
// companion window reports for the phone's check-in (src-tauri/src/companion/phone.rs), how he acts out a poke, wave
// or "hi" from the phone, and when he comes back from the phone. The window side is src/companion/phoneLink.ts.
// Tests: tests/ui/phoneCompanion.test.mjs.

/** What the phone may send (the Rust side accepts only these). */
export type PhoneOp = "poke" | "wave" | "hi" | "handoff" | "back";
export const PHONE_OPS: readonly PhoneOp[] = ["poke", "wave", "hi", "handoff", "back"];

/** A phone camera game "linked to the PC" mirrors its moves here (the same list as phone.rs GAME_ANIMS). */
export const GAME_ANIMS = ["countdown", "rps_rock", "rps_paper", "rps_scissors", "windance", "soreloser", "tiegame", "simonpoint", "trophy", "thumbsup", "facepalm", "clap", "shrug", "victory", "pointing"] as const;
export type GameAnim = (typeof GAME_ANIMS)[number];

/** "play:rps_rock" → "rps_rock"; anything else → null (pure). */
export function playAnim(arg: string): GameAnim | null {
  const a = arg.startsWith("play:") ? arg.slice(5) : "";
  return (GAME_ANIMS as readonly string[]).includes(a) ? (a as GameAnim) : null;
}

/** How long he walks toward the screen's edge before he's gone to the phone (ms). */
export const WALK_OFF_MS = 2600;
/** He comes back from the phone once you have used the PC for this long (keyboard or mouse, seconds idle ≤ 2)… */
export const BACK_ACTIVE_SECS = 2;
/** …but not in the first seconds after he left (you may still be putting the mouse down). */
export const BACK_GRACE_MS = 20000;
/** The window reports at least this often, and at once when his animation changes. */
export const REPORT_MS = 3000;

/** How he acts out something from the phone: the animation, a bubble line and a mood nudge. */
export interface PokePlan {
  state: "poke" | "waving";
  say: string;
}

/** A poke, a wave or "hi" from the phone. `name` is what he calls you (empty: no name). */
export function pokePlan(op: string, name = ""): PokePlan | null {
  const you = name.trim() ? `, ${name.trim()}` : "";
  switch (op) {
    case "poke": return { state: "poke", say: "Hey! A poke from your phone." };
    case "wave": return { state: "waving", say: "*waves back at your phone*" };
    case "hi": return { state: "waving", say: `Hi${you}! I see you on your phone.` };
    default: return null;
  }
}

/** Whether he comes back from the phone now: you're using the PC again (pure). */
export function returnDue(onPhone: boolean, idleSecs: number, sinceMs: number): boolean {
  return onPhone && sinceMs >= BACK_GRACE_MS && idleSecs <= BACK_ACTIVE_SECS;
}

const DOING: [RegExp, string][] = [
  [/^typing$/, "Typing along while you work"],
  [/^(sleeping|yawn)$/, "Napping"],
  [/^wake$/, "Waking up"],
  [/^moving$/, "Walking around"],
  [/^(listening)$/, "Listening to you"],
  [/^thinking$/, "Thinking"],
  [/^talking$/, "Talking"],
  [/^(rps_|countdown|windance|soreloser|tiegame)/, "Playing rock paper scissors"],
  [/^simonpoint$/, "Playing Simon says"],
  [/^(staredown|wateryeyes)$/, "In a staring contest"],
  [/^(peeksearch|peekfound|copyme|flashready|guessing|drawguess|trophy)$/, "Playing a camera game"],
  [/^(headphones|robodance|dancealong)$/, "Grooving to music"],
  [/^(drag|thrown|drop)$/, "Being carried around"],
  [/^(poke|pet)$/, "Getting some attention"],
  [/^(waving)$/, "Waving"],
  [/^(coffee)$/, "Having a coffee"],
  [/^(reading)$/, "Reading"],
  [/^(loadbar|clockface|save|download)$/, "Watching a job run"],
  [/^emo_/, "Having a moment"],
  [/^watch$/, "Watching you"],
];

/** A short line for what he's doing, from his animation (pure). */
export function doingLine(state: string, asleep: boolean, visible: boolean, onPhone: boolean): string {
  if (onPhone) return "With you on your phone";
  if (asleep) return "Napping";
  if (!visible) return "Hiding off screen";
  for (const [re, line] of DOING) if (re.test(state)) return line;
  return "Hanging out on your desktop";
}

/** The report for companion_phone_report (camelCase, matches phone.rs Report). */
export interface PhoneReport {
  state: string;
  emo: string | null;
  k: number;
  asleep: boolean;
  visible: boolean;
  onPhone: boolean;
  seenAt: number;
  doing: string;
  mode: string;
}

export function buildReport(i: { state: string; emo: string | null; k: number; asleep: boolean; visible: boolean; onPhone: boolean; seenAt: number; mode: string }): PhoneReport {
  return { ...i, k: Math.round(i.k * 100) / 100, doing: doingLine(i.state, i.asleep, i.visible, i.onPhone) };
}

/** Send now? His animation, mood, or where he is changed, or the regular report is due (pure). */
export function reportDue(last: { key: string; at: number }, key: string, now: number): boolean {
  return key !== last.key || now - last.at >= REPORT_MS;
}
