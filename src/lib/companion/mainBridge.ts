// Companion: the main window's side. One voice controller lives in the main window; this forwards its state to
// the companion window over Tauri events (phase, mic level, what was heard, the reply, speaking and its level,
// gesture cues) and runs what the companion window asks for (listen, typed text). It also sets the character's
// name as an extra wake phrase and tells the voice pill whether the companion is showing. Loaded lazily.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../api";
import type { VoiceController, VoiceUi } from "../voice/controller";
import { onCues } from "../voice/v3/cues";
import { quietNow } from "../voice/v3/quiet";
import { isSpeaking, speechLevel } from "../voice/v3/speechMeter";
import { setExtraWakes } from "../voice/v3/wake";
import { character } from "./characters";
import type { Moods } from "./brain";
import { CMD_EVENT, COMPANION_SHOWING, CUES_EVENT, STATE_EVENT, TELL_EVENT, VISIBLE_EVENT, VOICE_EVENT, type VoicePayload } from "./events";
import { followMs, live } from "./live";
import { COMPANION_SETTINGS_EVENT, decodeCompanion } from "./settings";
import { setTalkLevel } from "./talk";
import { setSilentCompanion } from "../voice/v3/quiet";
import { heardOp } from "./voicePlan";
import { shouldResume } from "./listen";
import { screenFlags } from "./screenHelp";

export function payload(ui: VoiceUi, now = Date.now()): VoicePayload {
  return { phase: ui.phase, level: ui.level, heard: ui.heard, partial: ui.partial, reply: ui.reply, error: ui.error, speaking: isSpeaking(), speakLevel: speechLevel(), quiet: quietNow(), at: now };
}

let running: (() => void) | null = null;
/** The companion window says when it shows (Omnex is then usually behind other windows). */
let companionShowing = false;
let state: { moods: Moods; why: string; asleep: boolean } = { moods: { energy: 0.75, boredom: 0.2, happiness: 0.6 }, why: "", asleep: false };
/** The companion window's latest moods (for "how are you feeling?"). */
export const companionState = () => state;

type Ctl = Pick<VoiceController, "subscribe" | "ui" | "listen" | "handleTyped" | "escape"> & { followOverride?: number | null; resumeWake?: () => void; pausedByUser?: boolean; speak?: (text: string) => Promise<void> };
let alwaysListen = false;
let ctlRef: Ctl | null = null;

/** Applies the companion settings to the main window: its names as wake phrases, follow-up listening. */
async function applySettings() {
  const s = decodeCompanion(await api.settingsAll().catch(() => ({})));
  const names = [...character(s.character).wakeNames, ...(s.name ? [s.name] : [])];
  setExtraWakes(s.on && s.callWake ? names.map((n) => `Hey ${n}`) : []);
  Object.assign(live, { on: s.on, name: s.name.toLowerCase(), mode: s.mode });
  screenFlags.help = s.screenAware === "help";
  alwaysListen = s.on && s.alwaysListen;
  // "How much it talks": Silent keeps every answer in the bubble; Some keeps its own remarks there (talk.ts).
  setTalkLevel(s.on ? s.talk : 2);
  setSilentCompanion(s.on && s.talk <= 0);
  if (ctlRef && "followOverride" in ctlRef) ctlRef.followOverride = followMs(s);
  // Part 1d: the local clap / laugh / whistle reactions listen in the voice microphone while the setting is on.
  const c = ctlRef;
  if (c) void import("./bridge1d").then((m) => m.sounds(s.on && s.micReact, c)).catch(() => {});
  return s;
}

/** Starts forwarding (idempotent). Returns a stop function. */
export function startBridge(ctl: Ctl): () => void {
  if (running) return running;
  ctlRef = ctl;
  void import("./tuneLive").then((m) => m.startTuneLive()).catch(() => {}); // Tune everything, live in this window
  let last = "";
  let lastHeard = "";
  let helpShown = false;
  const send = (ui: VoiceUi) => {
    // "Help" opens the command list in Omnex's voice panel; with the companion out, Omnex is usually behind other
    // windows (live 2026-12-26: "Here's what you can say." and nothing to see), so bring Omnex to the front.
    if (ui.help && !helpShown && companionShowing) void invoke("app_show_main", { page: null }).catch(() => {});
    helpShown = ui.help;
    const p = payload(ui);
    const key = JSON.stringify({ ...p, at: 0, level: Math.round(p.level * 20), speakLevel: Math.round(p.speakLevel * 20) });
    if (key === last) return;
    last = key;
    void emit(VOICE_EVENT, p).catch(() => {});
    if (ui.heard && ui.heard !== lastHeard) {
      lastHeard = ui.heard;
      const op = heardOp(ui.heard);
      if (op) void emit(TELL_EVENT, { op }).catch(() => {});
    }
    if (ui.reply) live.lastSaid = ui.reply;
  };
  const unsub = ctl.subscribe(send);
  // Levels change between controller updates: send them ~15 times a second while it listens or speaks.
  const tick = window.setInterval(() => {
    if (isSpeaking() || ctl.ui.phase === "command") send(ctl.ui);
  }, 66);
  // Always listen: every 10 s, a pause that wasn't the owner's (a mic error, "I'm leaving") is undone.
  const keepOn = window.setInterval(() => {
    if (shouldResume(ctl.ui, !!ctl.pausedByUser, alwaysListen)) ctl.resumeWake?.();
  }, 10000);
  const unCues = onCues((c) => void emit(CUES_EVENT, c).catch(() => {}));
  // Part 1d: spoken chat requests and the typed box land in the companion chat's one thread.
  const link = import("./chat/link");
  void link.then((m) => m.startLink()).catch(() => {});
  const uns = [
    listen<{ op: string; text?: string }>(CMD_EVENT, (e) => {
      const { op, text } = e.payload ?? { op: "" };
      if (op === "listen") void ctl.listen();
      // Part 1d: the typed box goes to the companion chat's thread (its full agent) while that's on.
      else if (op === "typed" && text?.trim()) void link.then((m) => void (m.deskTyped(text.trim()) || ctl.handleTyped(text.trim())));
      else if (op === "stop") ctl.escape();
      else if (op === "chat") void import("./chat/hub").then((m) => m.openChat(true));
      else if (op === "hello") {
        last = "";
        send(ctl.ui);
      }
      // Part 1d: a rough-handling line in the instant cached voice, a file dropped on the companion.
      else if (op === "speak" || op === "file") void import("./bridge1d").then((m) => m.onCmd(op, text ?? "", ctl)).catch(() => {});
      // Part 1c: the status card's buttons.
      else if (op === "status" && text) void import("./ops1c").then((m) => m.cardAction(text)).catch(() => {});
      // Thrown awake: wake-word listening comes back if sleep had paused it, then it listens (as a click does).
      else if (op === "wakeup") {
        if (ctl.ui.wakePaused) ctl.resumeWake?.();
        if (text === "listen") void ctl.listen();
      }
    }),
    listen<boolean>(VISIBLE_EVENT, (e) => {
      companionShowing = !!e.payload;
      window.dispatchEvent(new CustomEvent(COMPANION_SHOWING, { detail: companionShowing }));
    }),
    listen(COMPANION_SETTINGS_EVENT, () => void applySettings()),
    listen<typeof state>(STATE_EVENT, (e) => void (e.payload?.moods && (state = e.payload))),
  ];
  void applySettings();
  send(ctl.ui);
  // Part 1c: the AI status watcher (alerts, moods, the progress sign), loaded after start-up.
  const watch = import("./statusWatch");
  void watch.then((m) => m.startWatch()).catch(() => {});
  // Memory of you (owner's 7th answer): routines and moments, this PC only (memory/learn.ts).
  const mem = import("./memory/learn");
  void mem.then((m) => m.startLearn()).catch(() => {});
  running = () => {
    void watch.then((m) => m.stopWatch()).catch(() => {});
    void mem.then((m) => m.stopLearn()).catch(() => {});
    void link.then((m) => m.stopLink()).catch(() => {});
    unsub();
    unCues();
    window.clearInterval(tick);
    window.clearInterval(keepOn);
    uns.forEach((u) => void u.then((f) => f()));
    setExtraWakes([]);
    void import("./bridge1d").then((m) => m.sounds(false, ctl)).catch(() => {});
    if (ctlRef && "followOverride" in ctlRef) ctlRef.followOverride = null;
    ctlRef = null;
    live.on = false;
    window.dispatchEvent(new CustomEvent(COMPANION_SHOWING, { detail: false }));
    running = null;
  };
  return running;
}

export const bridgeRunning = () => running !== null;

/** Stops forwarding (the companion was switched off). */
export const stopBridge = () => running?.();
