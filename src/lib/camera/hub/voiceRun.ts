// Gestures hub by voice: does what voiceParse.ts read ("make thumbs up pause the music", "turn off swipe for
// windows", "switch gestures to gaming"…) on the same settings the Camera page edits, and says what changed.
import type { RunResult } from "../../voice/registry";
import { itemOf, type GCtx, type GestureCfg } from "../gestureCfg";
import { actionText, capital, doesText } from "../gestureList";
import { CTX_SHORT } from "./context";
import { hubCatalog } from "./guide";
import { applyChange } from "./voiceApply";
import { findProfile, listProfiles, profileName, saveAsProfile, switchProfile } from "./profiles";
import type { HubCmd } from "./voiceParse";
import type { Gesture } from "../gestures";
import { loadHub, saveHub, taughtNames } from "./store";
import { hubVoice } from "../../voice/gestureCommands";

/** Opens the Camera page's gestures hub (practice for a gesture, or the guide). */
export function openHub(view: string) {
  void import("../../api").then(({ NAVIGATE }) => {
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "camera" }));
    window.setTimeout(() => void import("../events").then(({ CAMERA_TAB }) => window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: `hub:${view}` }))), 400);
  });
}

export async function hubVoiceOp(arg: string): Promise<RunResult> {
  let cmd: HubCmd;
  try {
    cmd = JSON.parse(arg) as HubCmd;
  } catch {
    return { say: "I didn't catch which gesture." };
  }
  const customs = await taughtNames();
  hubVoice.customs = customs.map(({ id, name }) => ({ id, name }));
  const label = (id: string) => hubCatalog(customs).find((d) => d.id === id)?.label ?? id;
  const names = (ids: string[]) => (ids.length === 2 && /^(swipe|point)Left$/.test(ids[0]) ? label(ids[0]).replace(/ left$/i, "") : ids.map(label).join(" and "));
  const cmdOf = (id: string) => customs.find((c) => `sign:custom:${c.id}` === id)?.cmd ?? "";
  if (cmd.op === "menu") {
    await (await import("./quick")).openQuickMenu();
    return { say: "Here are your gestures.", quiet: false };
  }
  // Gesture doctor: "practice my gestures" opens it too (owner, 2026-12-27).
  if (cmd.op === "doctor" || (cmd.op === "practice" && !cmd.ids.length)) {
    openHub("doctor");
    return { say: "Here's the gesture doctor. The practice takes about three minutes, worst gestures first." };
  }
  if (cmd.op === "practice") {
    openHub(`practice:${cmd.ids[0]}`);
    return { say: `Let's practice ${names(cmd.ids)}. Do it five times.` };
  }
  if (cmd.op === "miss") {
    if (cmd.ids.length !== 1) return { say: `Was that a ${names(cmd.ids).toLowerCase()} to the left or to the right?` };
    const r = (await import("../doctor/run")).captureMiss(cmd.ids[0] as Gesture);
    return { say: r.ok ? `Got it, I saved that as a ${label(cmd.ids[0]).toLowerCase()} and I'll learn from it. ${r.text.replace(/^[^:]+: /, "Why it missed: ")}` : r.text };
  }
  const { cfg, prof } = await loadHub();
  if (cmd.op === "profile") {
    const id = findProfile(prof, cmd.name);
    if (!id) return { say: `I don't have a gesture profile called ${cmd.name}. You have ${listProfiles(prof).map((p) => p.name).join(", ")}.` };
    if (id === prof.active) return { say: `${profileName(prof, id)} is already on.` };
    const r = switchProfile(prof, cfg, id);
    if (!r) return { say: "I couldn't switch that." };
    await saveHub({ cfg: r.cfg, prof: r.st });
    return { say: `Okay, ${profileName(r.st, id)} gestures are on.` };
  }
  if (cmd.op === "save") {
    const r = saveAsProfile(prof, cfg, cmd.name);
    if (!r) return { say: "What should I call it?" };
    await saveHub({ cfg, prof: r.st });
    return { say: `Saved your gestures as ${profileName(r.st, r.id)}.` };
  }
  if (cmd.op === "what") {
    const lines = cmd.ids.map((id) => {
      const t = doesText(cfg, id, cmdOf(id));
      return `${label(id)}: ${t || (itemOf(cfg, id).on ? "nothing yet" : "off")}`;
    });
    return { say: `${lines.join(". ")}.` };
  }
  const next: GestureCfg = applyChange(cfg, cmd);
  const who = names(cmd.ids);
  const w: GCtx | undefined = "when" in cmd ? cmd.when : undefined;
  const when = w ? ` ${w === "music" ? "while music plays" : w === "desktop" ? "on the desktop" : `during ${CTX_SHORT[w].toLowerCase()}`}` : "";
  let say = "";
  if (cmd.op === "on" || cmd.op === "off") say = `${capital(who)} ${cmd.op === "on" ? "is on" : "is off"}.`;
  else if (cmd.op === "set" || cmd.op === "add") {
    const what = cmd.a === "" ? "do its default" : cmd.a === "none" ? "do nothing" : actionText(cmd.a);
    say = cmd.op === "set" ? `Okay, ${who} will ${what}${when}.` : `Okay, ${who} will also ${what}${when}.`;
  } else {
    if (next === cfg) return { say: `${capital(who)} doesn't do that right now.` };
    say = w ? `Okay, ${who} won't do anything${when}.` : `Okay, ${who} won't do that anymore.`;
  }
  await saveHub({ cfg: next });
  return { say };
}
