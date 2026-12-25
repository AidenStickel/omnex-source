// What runs a command besides saying it: its keyboard shortcut, its schedule, an event (a game starts, Omnex
// starts), or the Test button in Settings. Also keeps what was said (for commands Omnex makes by itself),
// counts uses, and passes on the news when Omnex made new commands. Started once by VoiceControl.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../api";
import { hasSlots, scheduleDue } from "./custom";
import { VOICE_PREFS_CHANGED } from "./engines";
import { emptyStore, onLearnedUsed, type LearnedStore } from "./learned";
import { loadLearned } from "./learnedDb";

/** Window event: run a command as if it was said ({ text }). Used by Settings' Test button. */
export const VOICE_RUN = "omnex:voice-run";
/** Rust event: a command's shortcut was pressed (the phrase). */
export const HOTKEY_EVENT = "omnex://voice-command-hotkey";
/** Setting: what Omnex says the next time voice is used, about commands it made. */
export const NEWS_KEY = "device.voice.autoNews";

export interface UiLike { heard: string; plan: string[]; suggestions: string[]; reply: string }

/** Turns the voice panel's changes into "what was said, did it work, what did it do" (one record per request). */
export function historyWatcher(save: (heard: string, ok: boolean, plan: string[]) => void) {
  let cur: { heard: string; done: boolean } | null = null;
  return (ui: UiLike) => {
    if (ui.heard && (!cur || cur.heard !== ui.heard)) cur = { heard: ui.heard, done: false };
    if (!cur || cur.done) return;
    const failed = ui.suggestions.length > 0 || /^I (didn't understand|can't do)/.test(ui.reply);
    if (ui.plan.length || failed) {
      cur.done = true;
      save(cur.heard, !failed && ui.plan.length > 0, ui.plan);
    }
  };
}

export interface TriggerHost {
  /** Runs a command as if it was said (with the usual confirms). */
  run: (text: string) => void;
  /** Shows and says the news about commands Omnex made. */
  news: (text: string) => void;
}

/** Starts shortcuts, schedules, events and usage counting. Returns the stop function and the panel watcher. */
export function startTriggers(host: TriggerHost): { stop: () => void; watch: (ui: UiLike) => void } {
  let store: LearnedStore = emptyStore();
  const lastRun = new Map<string, number>();
  let started = false;
  const runnable = () => store.commands.filter((c) => c.on && !hasSlots(c.phrase));
  const fire = (event: string) => runnable().filter((c) => c.event === event).forEach((c) => host.run(c.phrase));
  const load = async () => {
    store = await loadLearned().catch(() => store);
    const list = runnable().filter((c) => c.hotkey).map((c) => [c.hotkey, c.phrase]);
    void invoke("voice_hotkeys_apply", { list }).catch(() => {});
    if (!started) {
      started = true;
      fire("omnex_start");
    }
  };
  void load();
  window.addEventListener(VOICE_PREFS_CHANGED, load);
  const tick = window.setInterval(() => {
    const now = new Date();
    for (const c of runnable()) {
      if (scheduleDue(c.schedule, now, lastRun.get(c.phrase))) {
        lastRun.set(c.phrase, now.getTime());
        host.run(c.phrase);
      }
    }
  }, 20_000);
  const onRun = (e: Event) => {
    const t = (e as CustomEvent<{ text?: string }>).detail?.text;
    if (t) host.run(t);
  };
  window.addEventListener(VOICE_RUN, onRun);
  const unHot = listen<string>(HOTKEY_EVENT, (e) => e.payload && host.run(e.payload));
  const unGame = listen<{ mode?: string; from?: string }>("gpu-mode-changed", (e) => e.payload?.mode === "game" && e.payload.from !== "game" && fire("game_start"));
  onLearnedUsed((phrase) => void invoke("voice_learned_used", { phrase }).catch(() => {}));
  const record = historyWatcher((heard, ok, plan) => {
    void invoke("voice_history_add", { heard, ok, plan }).catch(() => {});
    // The next time voice is used after Omnex made commands: say so once.
    void api.settingsAll().then((raw) => {
      const news = raw[NEWS_KEY];
      if (news) {
        host.news(news);
        void api.settingsSet(NEWS_KEY, "").catch(() => {});
      }
    }).catch(() => {});
  });
  return {
    watch: record,
    stop: () => {
      window.removeEventListener(VOICE_PREFS_CHANGED, load);
      window.removeEventListener(VOICE_RUN, onRun);
      window.clearInterval(tick);
      void unHot.then((f) => f());
      void unGame.then((f) => f());
      onLearnedUsed(null);
    },
  };
}
