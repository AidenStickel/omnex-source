// The welcome-home routine, pure parts (owner's answers of 2026-12-27). "Wake up, daddy's home" any time:
//   1. Argus says "Welcome home, sir." (waits until the line is finished),
//   2. the song kicks in with the boot-up celebration on his rings and a cyan sweep on the SignalRGB lights,
//   3. a ~30 s intro, then a 3 s fade,
//   4. a short "Here's what happened while you were away" (2–4 sentences).
// The song ducks to 25% while Argus listens or speaks. One song, changeable, at 60% by default (both settings are
// this computer's own). welcomeRun.ts wires it up; tests: tests/ui/welcomeHome.test.mjs.

export const SONG_KEY = "device.argus.welcomeSong";
export const VOLUME_KEY = "device.argus.welcomeVolume";

export const WELCOME = {
  /** The intro that plays before the fade, ms. */
  introMs: 30_000,
  fadeMs: 3_000,
  fadeSteps: 30,
  /** The song's level while Argus listens or speaks (share of the set volume). */
  duck: 0.25,
  /** Medium volume, percent. */
  volume: 60,
  /** No song set (or it failed): the briefing follows this soon after the line. */
  noSongMs: 1_500,
  /** How often the routine checks whether the song ended or was stopped, ms. */
  pollMs: 250,
} as const;

/** The volume setting (0–100), 60 when unset or unreadable. */
export function parseVolume(raw: string | undefined): number {
  const t = (raw ?? "").trim();
  const n = Number(t);
  if (!t || !Number.isFinite(n)) return WELCOME.volume;
  return Math.round(Math.max(0, Math.min(100, n)));
}

/** The song's file name for the settings card ("" when none). */
export function songName(path: string): string {
  const p = path.trim();
  return p ? (p.split(/[\\/]/).pop() ?? p) : "";
}

/** The voice controller fields that decide ducking. */
export interface DuckUi {
  phase: string;
  status: string;
  partial: string;
}

const BUSY = new Set(["working", "confirm", "slot", "ask", "speaking"]);

/** Duck the song now? While Argus speaks, works on what was said or asks something, and while the owner talks to
 *  him ("Hey Argus" or a clap opened listening, or live words are coming in). Quiet follow-up listening and
 *  waiting for the wake phrase don't duck, so the song isn't cut down the moment it starts. */
export function duckNow(ui: DuckUi, speaking: boolean): boolean {
  if (speaking || BUSY.has(ui.phase)) return true;
  if (ui.phase === "command") return !!ui.partial.trim() || /speak now/i.test(ui.status);
  return false;
}

/** The song's element volume (0..1): the set volume, ducked, times the fade. */
export function songGain(volumePct: number, ducked: boolean, fade = 1): number {
  const v = Math.max(0, Math.min(100, volumePct)) / 100;
  const g = v * (ducked ? WELCOME.duck : 1) * Math.max(0, Math.min(1, fade));
  return Math.round(g * 1000) / 1000;
}

/** Eases the element volume toward the target: ducking takes ~150 ms, coming back ~400 ms. */
export function easeGain(cur: number, target: number, dtMs: number): number {
  const tau = target < cur ? 150 : 400;
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tau);
  const next = cur + (target - cur) * k;
  return Math.abs(next - target) < 0.002 ? target : next;
}

const SENT = /\S.*?[.!?]+["”’)]*(?=\s|$)|\S.*$/g;
const sentences = (t: string) => (t.match(SENT) ?? []).map((s) => s.trim()).filter(Boolean);

/** "Here's what happened while you were away." plus what happened (the same "While you were away" text as
 *  "I'm back": downloads, reminders, the Guardian) and lines Argus held back while you were gone; at most four
 *  sentences in all. */
export function awayBriefing(away: string, held: string[]): string {
  const body = away.replace(/^While you were away:\s*/i, "").trim();
  const items = [...(body && !/^Nothing much happened/i.test(body) ? sentences(body) : []), ...held.slice(-2).map((h) => h.trim()).filter(Boolean)];
  if (!items.length) return "Nothing much happened while you were away.";
  return ["Here's what happened while you were away.", ...items].slice(0, 4).join(" ");
}

/** What the routine needs from the app; every step is injected so the order and timing can be tested. */
export interface WelcomeDeps {
  /** The welcome line, spoken; resolves when it has been said (or was stopped). */
  say(text: string): Promise<void>;
  /** Starts the song; "" when it plays, else what went wrong. */
  play(path: string): Promise<string>;
  /** The song is still playing (false once it ended by itself or was stopped). */
  playing(): boolean;
  /** The fade, 1 → 0. */
  setFade(f: number): void;
  stop(): void;
  /** The boot-up celebration on his rings. */
  celebrate(): void;
  /** The cyan lights sweep (skips itself quietly without SignalRGB). Not waited for. */
  lights(): Promise<unknown>;
  /** "Here's what happened while you were away." */
  brief(): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
  /** A newer routine started, or "stop the song". */
  cancelled(): boolean;
  log?(step: string, at: number): void;
  /** Popup cards beside Argus (cardsRt.ts WelcomeCards): the welcome card with the line, now playing when the song
   *  starts, system status and while you were away right after, now playing goes when the song stops. */
  card?(step: WelcomeCardStep): void;
}

export type WelcomeCardStep = "welcome" | "nowPlaying" | "status" | "songEnd";

/** The routine, step by step. Resolves with how it ended. */
export async function runWelcome(d: WelcomeDeps, line: string, song: string): Promise<"done" | "cancelled"> {
  const note = (s: string) => d.log?.(s, d.now());
  d.card?.("welcome");
  note("line");
  await d.say(line);
  if (d.cancelled()) return "cancelled";
  const err = song.trim() ? await d.play(song) : "no song";
  if (err) note(`song: ${err}`);
  else (note("song"), d.card?.("nowPlaying"));
  d.card?.("status");
  d.celebrate();
  note("celebrate");
  void d.lights().catch(() => {});
  note("lights");
  if (err) await d.sleep(WELCOME.noSongMs);
  else {
    const t0 = d.now();
    while (d.playing() && !d.cancelled() && d.now() - t0 < WELCOME.introMs) await d.sleep(Math.min(WELCOME.pollMs, WELCOME.introMs - (d.now() - t0)));
    if (d.cancelled()) return "cancelled";
    if (d.playing()) {
      note("fade");
      for (let i = 1; i <= WELCOME.fadeSteps; i++) {
        await d.sleep(WELCOME.fadeMs / WELCOME.fadeSteps);
        if (d.cancelled()) return "cancelled";
        d.setFade(1 - i / WELCOME.fadeSteps);
      }
    }
    d.stop();
    d.card?.("songEnd");
    note("stopped");
  }
  if (d.cancelled()) return "cancelled";
  note("brief");
  await d.brief();
  note("done");
  return "done";
}
