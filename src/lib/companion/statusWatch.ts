// Companion Part 1c: the background watcher in the main window (started with the companion bridge, loaded lazily).
// Every ~45 s it reads plans and jobs from Omnex's own commands and: raises alerts (statusAlerts.ts) with a chime per
// level or voice only, the 98% question and the handoff offer; sets the companion's mood from usage (relaxed /
// worried / sweating, cheer at a reset); holds the progress sign while a job runs; shows the working animation
// while a code session or agent runs; check-ins (every hour / when you come back) and the daily recap at a set
// time. Quiet hours: alerts wait (shown when quiet ends), except 98% and "needs you", which show without sound.
import { invoke } from "@tauri-apps/api/core";
import { onAiAccountSwitched } from "../accountSwitch";
import { quietNow } from "../voice/v3/quiet";
import { bubble, loadCompanion, tell, voiceCtl } from "./cmdKit";
import { chatterAloud } from "./talk";
import { live } from "./live";
import { selfSwitchAt, showCard, waitFor } from "./ops1c";
import { checkInDue, deliver, moodFor, newWatch, parseNear, recapDue, watchStep, type Alert } from "./statusAlerts";
import { dayStart, gather } from "./statusData";
import { brand, nick, recapLine, runningLine, scrub, usageShort, type Snap } from "./statusFmt";
import { progressSign, workingNow } from "./statusLook";
import type { CompanionSettings } from "./settings";

export const WATCH_MS = 45000;
let timer = 0;
let state = newWatch();
let lastMood = "";
let lastCheck = Date.now();
let idleWas = 0;
let recapDay = "";
let sign = "";
let working = false;
let held: string[] = [];
let offSwitch: (() => void) | null = null;

export function startWatch() {
  if (timer) return;
  timer = window.setInterval(() => void tick().catch(() => {}), WATCH_MS);
  window.setTimeout(() => void tick().catch(() => {}), 8000);
  offSwitch = onAiAccountSwitched((d) => {
    if (!live.on || Date.now() - selfSwitchAt < 15000) return;
    const text = `Switched ${brand(d.provider)} to ${nick({ providerId: d.provider, id: d.id, label: d.label ?? "" }).split(" · ")[1]}.`;
    if (quietNow()) held.push(text);
    else void speakOut(text, ["play", "surprised"]);
  });
}

export function stopWatch() {
  window.clearInterval(timer);
  timer = 0;
  offSwitch?.();
  offSwitch = null;
  state = newWatch();
  lastMood = "";
  if (sign) tell("progressoff");
  if (working) tell("working", "0");
  sign = "";
  working = false;
}

async function speakOut(text: string, react?: [string, string?], chime = 0) {
  bubble(scrub(text));
  if (react) tell(react[0], react[1] ?? "");
  if (chime) tell("chime", String(chime));
  if (chatterAloud()) await (await voiceCtl()).speak(scrub(text)).catch(() => {});
}

async function tick() {
  if (!live.on) return;
  const set = await loadCompanion();
  const now = Date.now();
  const snap = await gather(["plans", "jobs"], now);
  const th = parseNear(set.nearAt);
  const r = watchStep(state, snap, th);
  state = r.state;
  const mood = moodFor(snap, th);
  if (mood !== lastMood) tell("usagemood", mood);
  lastMood = mood;
  const p = progressSign(snap);
  const key = p ? JSON.stringify(p) : "";
  if (key !== sign) tell(p ? "progress" : "progressoff", key);
  sign = key;
  const w = workingNow(snap);
  if (w !== working) tell("working", w ? "1" : "0");
  working = w;
  const quiet = quietNow(now);
  if (!quiet && held.length) {
    bubble(`While it was quiet: ${held.slice(-4).join(" ")}`);
    held = [];
  }
  for (const a of r.alerts) await raise(a, quiet, set, snap);
  const sense = await invoke<{ idleSecs: number }>("companion_sense").catch(() => null);
  const idle = sense?.idleSecs ?? 0;
  if (!quiet && !r.alerts.length && checkInDue(set.checkIns, lastCheck, idleWas, idle, now)) {
    lastCheck = now;
    await speakOut(`${set.checkIns === "back" ? "Welcome back! " : ""}${usageShort(snap)} ${runningLine(snap)}`, ["wave"]);
  }
  idleWas = idle;
  if (set.recap === "time" && !quiet && recapDue(set.recapAt, recapDay, now)) {
    recapDay = new Date(now).toDateString();
    const full = await gather(["plans", "jobs", "money"], now);
    await speakOut(recapLine(full, dayStart(now)), ["play", "happy"]);
  }
}

// The mood itself follows usage each check ("usagemood"); an alert adds its one-off reaction. A reset goes through
// the brain (limitReset → cheer).
const REACT: Record<Alert["react"], [string, string?]> = { worried: ["play", "worried"], sweat: ["play", "worried"], cheer: ["cheer"], happy: ["play", "happy"], sorry: ["play", "sorry"] };
const reactOf = (a: Alert): [string, string?] => (a.kind === "reset" ? ["usagemood", "cheer"] : REACT[a.react]);

/** Puts one alert out: bubble (and the card when it has buttons), the reaction, a chime, the voice, a question. */
async function raise(a: Alert, quiet: boolean, set: CompanionSettings, snap: Snap) {
  // The phone's check-in lists his alerts too (companion/phone.rs; off with "Alerts on the phone").
  if (set.phoneAlerts) void invoke("companion_phone_alert", { kind: a.kind, say: scrub(a.say), urgent: a.urgent }).catch(() => {});
  const d = deliver(a, quiet, set.alertSound);
  if (!d.show) {
    held.push(a.say);
    return;
  }
  if (a.actions.length) showCard(snap, false, { text: a.say, actions: a.actions });
  if (a.ask) await waitFor(a.ask.kind, a.ask.op, a.ask.arg, 30000);
  if (!d.speak) {
    bubble(a.say);
    tell(...reactOf(a));
    return;
  }
  await speakOut(a.say, reactOf(a), d.chime);
  // A question listens for the answer right away (no wake word needed).
  if (a.ask) void voiceCtl().then((c) => c.listen()).catch(() => {});
}
