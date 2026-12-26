// Camera Part 3 (main window): hand signs and body moves outside games. Sign and move commands (a few built in plus
// custom ones, a setting) and the pose uses, each only when turned on: posture reminders, stretch breaks (a 1-minute
// guided stretch he checks), away / back (pause music and voice when you leave, a "welcome back" recap when you
// return) and dancing along when music plays. Paused during camera games.
import { invoke } from "@tauri-apps/api/core";
import { camId, onCam, type CamEvent } from "./camEvents";
import { asking, botAnim, botLine, nowPlaying, runCommand } from "./botKit";
import { MOVE_COOLDOWN_MS } from "./moveCmds";
import { customKey, isCustom, signGate } from "./gestureCfg";
import { countId, moveAction, route, tryOn } from "./gestureRun";
import { live as companion } from "../companion/live";
import { voiceCtl } from "../companion/cmdKit";
import type { LoopLink } from "./loopLink";

let started = false;
let lastCmd = 0;
let lastPosture = 0;
let lastDance = 0;
let awayAt = 0;
let pausedMusic = false;
let stretchTimer = 0;
let lastStretch = Date.now();

let link: LoopLink | null = null;
const talk = (p: { speak: string }) => (p.speak === "never" ? "none" : p.speak === "bubble" ? "bubble" : "voice") as "voice" | "bubble" | "none";
const media = (op: string) => invoke("pc_action", { kind: "media", args: { op }, confirmed: true }).catch(() => {});

async function onMove(ev: CamEvent) {
  const cur = link?.settings();
  if (!cur || cur.f.game) return;
  const { plus } = cur;
  const now = Date.now();
  // Sign and move commands (Part 6: as the gesture manager says; Try-it only reports what would run).
  const signsOk = cur.f.gestures || ev.kind === "pose" || ev.kind === "head";
  const id = ev.kind === "count" ? countId(ev.level) : ["sign", "head", "pose"].includes(ev.kind) ? camId(ev) : null;
  const trying = tryOn();
  if (signsOk && id && (trying || now - lastCmd >= MOVE_COOLDOWN_MS)) {
    // A sign's or finger count's sensitivity: how sure the reading must be (taught gestures use their hold time).
    const lv = link?.live();
    const conf = ev.kind === "count" ? lv?.countConf ?? 1 : lv?.signConf ?? 1;
    const gateOk = isCustom(id) || (ev.kind !== "sign" && ev.kind !== "count") || conf >= signGate(cur.g, id);
    const customCmd = isCustom(id) ? (await import("./track/smart")).customGestures().find((c) => customKey(c.id) === id)?.cmd : undefined;
    const act = gateOk ? moveAction(cur.g, id, { asking: await asking(), customCmd }) : null;
    let chosen = "";
    if (route(id, act, (a) => void (chosen = a))) {
      lastCmd = now;
      botAnim("thumbsup", "happy");
      if (chosen.startsWith("say:")) await runCommand(chosen.slice(4));
      else await (await import("./actions")).runAction(chosen, cur.s, plus);
      return;
    }
  }
  if (ev.kind !== "pose" && !(ev.kind === "head" && ev.id === "bob")) return;
  // Posture reminders (at most every 20 minutes).
  if (ev.id === "slouch" && plus.posture && now - lastPosture > 20 * 60000) {
    lastPosture = now;
    botAnim("posturetip", "pointing");
    await botLine("Sit up tall for a second. Your back will thank you!", talk(plus));
  }
  // Away / back.
  if (ev.id === "away" && plus.awayBack) {
    awayAt = now;
    pausedMusic = !!(await nowPlaying());
    if (pausedMusic) void media("pause");
    void voiceCtl().then((c) => c.escape()).catch(() => {});
  }
  if (ev.id === "back" && plus.awayBack && awayAt) {
    const mins = Math.max(1, Math.round((now - awayAt) / 60000));
    const rang = companion.rang.filter((r) => r.at >= awayAt).map((r) => r.text);
    awayAt = 0;
    if (pausedMusic) void media("play");
    pausedMusic = false;
    botAnim("waving", "waving");
    const recap = rang.length ? ` While you were gone: ${rang.slice(0, 3).join("; ")}.` : "";
    await botLine(`Welcome back! You were away about ${mins} minute${mins === 1 ? "" : "s"}.${recap}`, talk(plus));
  }
  // Dance along when music plays.
  if ((ev.id === "dance" || ev.id === "bob") && plus.danceAlong && now - lastDance > 60000 && (await nowPlaying())) {
    lastDance = now;
    botAnim("dancealong", "excited");
    await botLine("Nice moves! I'm in.", talk(plus) === "voice" ? "bubble" : talk(plus));
  }
}

/** Stretch breaks: every N minutes while you're there, he offers a 1-minute guided stretch. */
async function stretchTick() {
  const cur = link?.settings();
  if (!cur || !cur.plus.stretch || cur.f.game || !link) return;
  const live = link.live();
  if (!live.present && !live.body) return;
  if (Date.now() - lastStretch < cur.plus.stretchMins * 60000) return;
  lastStretch = Date.now();
  await (await import("./stretch")).runStretch(cur.plus);
}

/** Starts listening to sign, head and body events (once), and the stretch-break timer. */
export function startMoves(l: LoopLink) {
  link = l;
  if (started) return;
  started = true;
  onCam((ev) => void onMove(ev).catch(() => {}));
  stretchTimer = window.setInterval(() => void stretchTick().catch(() => {}), 60000);
  void stretchTimer;
}
