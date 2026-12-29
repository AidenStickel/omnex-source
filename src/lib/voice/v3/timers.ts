// Voice control 3: timers and reminders ("5-minute timer", "remind me in 20 minutes to check the build") that
// notify, speak when due, and survive an Omnex restart (kept in the voice brain, voice3/brain.json).
import { formatDuration } from "../everyday";
import { addTimer, clearTimers, removeTimer, timersOnStart } from "./learning";
import type { BrainStore } from "./brainStore";
import { noteTimerRang } from "./context";

interface Live { id: number; label: string; text?: string; endsAt: number; handle: ReturnType<typeof setTimeout> }

export class UserTimers {
  private live: Live[] = [];
  private store: BrainStore;
  private fire: (msg: string, title: string) => void;
  constructor(store: BrainStore, fire: (msg: string, title: string) => void) {
    this.store = store;
    this.fire = fire;
  }

  private arm(id: number, label: string, text: string | undefined, endsAt: number) {
    const handle = setTimeout(() => {
      this.live = this.live.filter((t) => t.id !== id);
      this.store.update((b) => removeTimer(b, id));
      noteTimerRang();
      this.fire(text ? `Reminder: ${text}` : `${label} is done.`, text ? "Reminder" : "Timer done");
    }, Math.max(0, endsAt - Date.now()));
    this.live.push({ id, label, text, endsAt, handle });
  }

  start(seconds: number, label: string, text?: string): string {
    const endsAt = Date.now() + seconds * 1000;
    let made = 0;
    this.store.update((b) => {
      const r = addTimer(b, label, text, endsAt);
      made = r.timer.id;
      return r.brain;
    });
    this.arm(made, label, text, endsAt);
    return text ? `Okay, I'll remind you in ${formatDuration(seconds)}.` : `Timer set for ${formatDuration(seconds)}.`;
  }

  /** After a restart: timers still running start again; ones that came due while Omnex was closed are said now. */
  restore() {
    const { later, missed } = timersOnStart(this.store.brain);
    for (const t of later) if (!this.live.some((l) => l.id === t.id)) this.arm(t.id, t.label, t.text, t.endsAt);
    for (const t of missed) {
      this.store.update((b) => removeTimer(b, t.id));
      this.fire(`While Omnex was closed: ${t.text ? `reminder, ${t.text}` : `${t.label} finished`}.`, t.text ? "Reminder" : "Timer done");
    }
  }

  cancel(): number {
    const n = this.live.length;
    this.live.forEach((t) => clearTimeout(t.handle));
    this.live = [];
    this.store.update(clearTimers);
    return n;
  }

  status(): string {
    return this.live.length
      ? this.live.map((t) => `${t.text ? `“${t.text}”` : t.label}: ${formatDuration(Math.max(0, Math.round((t.endsAt - Date.now()) / 1000)))} left`).join(". ") + "."
      : "There are no timers running.";
  }
}
