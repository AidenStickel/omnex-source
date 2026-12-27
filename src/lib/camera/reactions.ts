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
import { itemOf } from "./gestureCfg";
import { routeAll } from "./gestureRun";
import { pickSlots } from "./hub/acts";
import "./hub/recorder";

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
  // Face shortcuts: nod / smile = yes, shake / frown = no, raised eyebrows = tell me more (and custom ones). Gestures
  // hub: a face gesture can be turned off or given a list of actions ("expr:nod"); its default is the face shortcut.
  // They go through the gesture runner like every gesture (Try-it reports them, mouse mode and guests pause them).
  const ask = await import("./showAsk");
  const fid = `expr:${e}`;
  const fit = itemOf(cur.g, fid);
  const fctx = { asking: await asking(), details: ask.detailsWaiting() };
  const def = () => {
    const c = faceShortcut(plus, mapOf(plus.faceMap), e, fctx);
    return c ? `say:${c}` : null;
  };
  const picked = !fit.on || fit.hidden ? [] : fit.acts.length ? pickSlots(fit, await (await import("./hub/ctxNow")).gestureCtx()).map((a) => (a === "" ? def() : a)) : [def()];
  const list = [...new Set(picked.filter((a): a is string => !!a && a !== "none"))];
  const r = REACTIONS[e];
  const ran: string[] = [];
  if (list.length && routeAll(fid, list, (a) => void ran.push(a))) {
    if (r) botAnim(r.anim, r.fallback);
    for (const a of ran) {
      if (a.startsWith("say:")) await runCommand(a.slice(4));
      else await (await import("./actions")).runAction(a, s, plus);
    }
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
