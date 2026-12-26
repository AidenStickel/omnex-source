// Camera Part 3 (main window): hand signs and body moves outside games. Sign and move commands (a few built in plus
// custom ones, a setting) and the pose uses, each only when turned on: posture reminders, stretch breaks (a 1-minute
// guided stretch he checks), away / back (pause music and voice when you leave, a "welcome back" recap when you
// return) and dancing along when music plays. Paused during camera games.
import { invoke } from "@tauri-apps/api/core";
import { camId, onCam, type CamEvent } from "./camEvents";
import { asking, botAnim, botLine, nowPlaying, runCommand } from "./botKit";
import { mapOf } from "./plus";
import { moveCommand } from "./moveCmds";
import { tune, tuneLine } from "../companion/tune.ts";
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
  // Sign and move commands.
  const signsOk = cur.f.gestures || ev.kind === "pose" || ev.kind === "head";
  if (signsOk && now - lastCmd >= tune("cam.moveCooldownMs") && ["sign", "count", "head", "pose"].includes(ev.kind)) {
    const id = ev.kind === "count" ? "count" : camId(ev);
    const cmd = moveCommand(plus.signCmds, mapOf(plus.signMap), id, { asking: await asking(), count: ev.level });
    if (cmd) {
      lastCmd = now;
      botAnim("thumbsup", "happy");
      await runCommand(cmd);
      return;
    }
  }
  if (ev.kind !== "pose" && !(ev.kind === "head" && ev.id === "bob")) return;
  // Posture reminders (at most every 20 minutes by default).
  if (ev.id === "slouch" && plus.posture && now - lastPosture > tune("cam.postureGapMs")) {
    lastPosture = now;
    botAnim("posturetip", "pointing");
    await botLine(tuneLine("cam.say.posture"), talk(plus));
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
    const items = rang.slice(0, tune("cam.recapCount"));
    const recap = items.length ? " " + tuneLine("cam.say.recap").split("{list}").join(items.join("; ")) : "";
    const time = `${mins} minute${mins === 1 ? "" : "s"}`;
    await botLine(tuneLine("cam.say.welcomeBack").split("{time}").join(time).split("{recap}").join(recap), talk(plus));
  }
  // Dance along when music plays.
  if ((ev.id === "dance" || ev.id === "bob") && plus.danceAlong && now - lastDance > tune("cam.danceGapMs") && (await nowPlaying())) {
    lastDance = now;
    botAnim("dancealong", "excited");
    await botLine(tuneLine("cam.say.dance"), talk(plus) === "voice" ? "bubble" : talk(plus));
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
