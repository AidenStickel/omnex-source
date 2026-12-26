// Camera Part 2 (main window): CRT Bot reacts to your expressions. Light ones he copies (with "Mirror me" on),
// stronger ones he answers like a friend, and a mood that lasts minutes gets a check-in, a suggestion or a calmer
// companion (a setting). Also the face shortcuts, the private mood log (daily counts only, this PC only, never
// synced) and a cloud double-check of an unsure expression when the setting allows it. Paused during camera games.
import { onCam, type CamEvent } from "./camEvents";
import { botAnim, botLine, runCommand, asking, sinceSpoke } from "./botKit";
import { EXPR_LABEL, type Expr } from "./face";
import { mapOf } from "./plus";
import { Cooldown, dayOf, faceShortcut, lineMode, logMood, LongMoodTracker, longMoodPlan, pickLine, REACTIONS, type MoodLog } from "./reactPlan";
import { tell } from "../companion/cmdKit";
import { live as companion } from "../companion/live";
import type { LoopLink } from "./loopLink";

export const MOOD_KEY = "omnex.camera.moodLog";
const cool = new Cooldown("smart");
const moods = new LongMoodTracker();
let lastLine = "";
let started = false;

/** Today's and earlier counts (the Camera page shows them). */
export function readMoodLog(): MoodLog {
  try {
    return JSON.parse(localStorage.getItem(MOOD_KEY) ?? "{}") as MoodLog;
  } catch {
    return {};
  }
}
export function clearMoodLog() {
  try {
    localStorage.removeItem(MOOD_KEY);
  } catch {
    // private mode
  }
}

let link: LoopLink | null = null;

async function onExpr(e: Expr, fromCloud = false) {
  const cur = link?.settings();
  if (!cur || !cur.f.expressions || cur.f.game) return;
  const { s, plus } = cur;
  if (plus.moodLog) {
    try {
      localStorage.setItem(MOOD_KEY, JSON.stringify(logMood(readMoodLog(), dayOf(new Date()), e)));
    } catch {
      // private mode: no log
    }
  }
  // Emotions: your face moves his mood (mirror or respond, Tune everything "mood.cam.style"; companion/moodRt.ts).
  if (companion.on) tell("feel", `cam:${e}`);
  // A mood that lasts minutes.
  const long = moods.update(e, Date.now());
  if (long) {
    const plan = longMoodPlan(plus.longMood, long);
    if (plan?.calm && companion.on) tell("cammood", "calm");
    if (plan?.line) {
      botAnim(long === "tired" ? "yawnback" : "comfort", long === "tired" ? "yawn" : "pet");
      await botLine(plan.line, plus.speak === "never" ? "none" : plus.speak === "bubble" ? "bubble" : "voice");
      return;
    }
  }
  // Face shortcuts: nod / smile = yes, shake / frown = no, raised eyebrows = tell me more (and custom ones).
  const ask = await import("./showAsk");
  const cmd = faceShortcut(plus, mapOf(plus.faceMap), e, { asking: await asking(), details: ask.detailsWaiting() });
  const r = REACTIONS[e];
  if (cmd) {
    if (r) botAnim(r.anim, r.fallback);
    await runCommand(cmd);
    return;
  }
  if (!r || (r.kind === "mirror" && !s.mirror)) return;
  cool.often = plus.often;
  if (!fromCloud && !cool.ok(e, Date.now())) return;
  botAnim(r.anim, r.fallback);
  const line = pickLine(r.lines, lastLine, Math.random());
  lastLine = line;
  await botLine(line, lineMode(plus.speak, Math.random(), sinceSpoke()));
}

async function onUnsure(e: Expr) {
  const cur = link?.settings();
  if (!cur || !cur.f.expressions || cur.f.game || !REACTIONS[e]) return;
  const feature = cur.f.call ? "calls" : "expressions";
  const c = await import("./cloudCheck");
  if (await c.checkExpr(link?.video() ?? null, cur.s.where[feature], EXPR_LABEL[e], feature)) await onExpr(e, true);
}

/** Starts listening to the camera's expression events (once). */
export function startReactions(l: LoopLink) {
  link = l;
  if (started) return;
  started = true;
  onCam((ev: CamEvent) => {
    if (ev.kind === "expr") void onExpr(ev.id as Expr).catch(() => {});
    else if (ev.kind === "unsure") void onUnsure(ev.id as Expr).catch(() => {});
  });
}
