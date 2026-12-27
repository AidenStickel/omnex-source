// Gestures hub: the context right now for gestures (main window). Reads the owner's lock and the active profile
// (cached a few seconds), the companion's lesson / quiz and game flags, and whether something is playing (cached a
// few seconds), then asks hub/context.ts. A slideshow isn't detected on its own yet: the Presenting profile or the
// lock says so.
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { live as companion } from "../../companion/live";
import type { GCtx } from "../gestureCfg";
import { resolveContext, type CtxSignals, type Force } from "./context";
import { decodeProfiles, profileCtx } from "./profiles";

let prof = { at: 0, force: "" as Force, hint: "" as GCtx | "" };
let music = { at: 0, v: false };
let lastSignals: CtxSignals = {};

/** Settings changed (a profile switch, the lock): read them again next time. */
export const invalidateCtx = () => void (prof.at = 0);

async function playing(): Promise<boolean> {
  if (Date.now() - music.at < 3000) return music.v;
  const v = await invoke<unknown>("voice3_pc", { op: "now_playing" }).catch(() => null);
  const title = typeof v === "string" ? v : v && typeof v === "object" && "title" in v ? String((v as { title: unknown }).title ?? "") : "";
  music = { at: Date.now(), v: !!title };
  return music.v;
}

/** What gestures should act on now. */
export async function gestureCtx(): Promise<GCtx> {
  if (Date.now() - prof.at > 3000) {
    const st = decodeProfiles(await api.settingsAll().catch(() => ({})));
    prof = { at: Date.now(), force: st.force, hint: profileCtx(st) };
  }
  const base: CtxSignals = { force: prof.force, hint: prof.hint, game: !!companion.game, lesson: !!companion.lesson };
  // Only ask the PC what's playing when it could matter.
  const needMusic = !base.force && !base.game && !base.hint && !base.lesson;
  lastSignals = { ...base, music: needMusic ? await playing() : false };
  return resolveContext(lastSignals);
}
/** The last signals read (the hub shows the context without asking the PC again). */
export const lastCtxSignals = () => lastSignals;
