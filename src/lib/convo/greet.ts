// Smarter conversation: Argus's time-of-day greeting (owner's answer 18, 2026-12-27) when the owner comes back to
// the PC after 20 minutes or more, at most once every three hours, through the proactivity setting (never with
// "only when asked"), never in quiet hours or a full-screen game, and not when the morning briefing is about to
// greet anyway. Lines held while the owner was away come with it ("Welcome back, sir. While you were away: …").
// The camera's sit-down greeting uses camGreeting() so the two never double up.
import { invoke } from "@tauri-apps/api/core";
import { morningDue } from "../argus/talk/briefing";
import { line } from "../argus/talk/personality";
import { talk } from "../argus/talk/state";
import { quietNow } from "../voice/v3/quiet";
import { ownerName, persona, rt } from "./live";
import { greetDue, timeGreeting } from "./signature";

let timer = 0;
let awaySince = 0;

/** The greeting for now, or null (and notes that it greeted). */
function greetingNow(awayMs: number, now = Date.now()): string | null {
  const argus = persona() === "argus" && talk.argus;
  if (!greetDue({ argus, on: rt.s.signature, proactivity: rt.s.proactivity, awayMs, lastGreet: rt.lastGreet, now, quiet: quietNow(now), fullscreen: talk.fullscreen })) return null;
  if (morningDue(rt.s.briefMorning, now, talk.briefDone, true)) return null;
  rt.lastGreet = now;
  return timeGreeting(new Date(now).getHours(), { address: rt.s.address, name: ownerName() }, Math.random());
}

/** The camera saw the owner sit down: Argus's greeting replaces the generic hi (null = use the usual one). */
export function camGreeting(): string | null {
  if (persona() !== "argus" || !rt.s.signature || rt.s.proactivity === "asked") return null;
  return greetingNow(Number.POSITIVE_INFINITY);
}

async function tick() {
  const i = await invoke<{ idleSecs: number; gameMode: boolean }>("voice3_idle").catch(() => null);
  if (!i) return;
  const now = Date.now();
  if (i.idleSecs >= 20 * 60) {
    awaySince ||= now - i.idleSecs * 1000;
    return;
  }
  if (!awaySince || i.idleSecs > 30) return;
  const away = now - awaySince;
  awaySince = 0;
  const hi = greetingNow(away, now);
  if (!hi) return;
  const held = await import("../argus/talk/say").then((m) => m.heldLines()).catch(() => [] as string[]);
  const extra = held.length ? ` ${line("welcomeBack", talk.style, {}, Math.random())} ${held.slice(-3).join(" ")}` : "";
  const { speakText } = await import("../argus/talk/talkAnswer");
  void import("../companion/chat/say").then((m) => m.bubble(hi + extra)).catch(() => {});
  await speakText(hi + extra).catch(() => {});
}

export function startGreeter() {
  if (timer || typeof window === "undefined") return;
  timer = window.setInterval(() => void tick(), 30_000);
}
