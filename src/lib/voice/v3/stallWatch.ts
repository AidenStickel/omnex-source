// Fast Brain step 1, Task 2: always warm, and back within seconds after Ollama restarts or the microphone stops
// sending sound (seen 2026-12-28 18:30: voice stalled after an Ollama restart). Every 2 s it checks the microphone;
// every 20 s it asks Ollama which models are loaded and warms the fast brain again when it's gone (restarted, or
// unloaded to make room). Pure checks first (tests/ui/voiceStall.test.mjs); the watcher is started lazily by fastBoot.ts.

/** No sound frames for this long while the microphone should be open means it stalled. */
export const STALL_MS = 6000;

export interface StallState { now: number; lastFrameAt: number; micOpen: boolean; phase: string }

/** "restart-mic" when the mic is open and listening (waiting for the wake phrase or a command) but sent nothing. */
export function stallWatch(s: StallState): "ok" | "restart-mic" {
  if (!s.micOpen || !["wake", "command", "ask", "confirm", "slot"].includes(s.phase)) return "ok";
  return s.lastFrameAt > 0 && s.now - s.lastFrameAt >= STALL_MS ? "restart-mic" : "ok";
}

/** The fast brain needs warming: Ollama answers, and the model isn't among the loaded ones. `loaded` null = Ollama
 *  didn't answer (nothing to do until it's back). */
export function needsWarm(fast: string, loaded: string[] | null): boolean {
  if (!fast || !loaded) return false;
  const base = (m: string) => m.replace(/:latest$/, "");
  return !loaded.some((m) => base(m) === base(fast));
}

/** The voice controller parts the watcher reads (private there). */
interface Watched { ui: { phase: string; muted: boolean }; mic: unknown; lastLevelAt: number; closeMic(): void; idle(followUp?: boolean): Promise<void> }

let timers: number[] = [];

/** Starts both checks (once); `fast` gives the fast brain's Ollama model name now. */
export function startStallWatch(ctl: unknown, fast: () => string, warm: () => void): void {
  if (timers.length) return;
  const c = ctl as Watched;
  timers.push(window.setInterval(() => {
    if (c.ui.muted || stallWatch({ now: performance.now(), lastFrameAt: c.lastLevelAt, micOpen: !!c.mic, phase: c.ui.phase }) === "ok") return;
    console.debug("[voice] the microphone stopped sending sound: reopening it");
    c.lastLevelAt = 0;
    c.closeMic();
    void c.idle();
  }, 2000));
  timers.push(window.setInterval(() => void check(fast(), warm), 20000));
}

async function check(fast: string, warm: () => void) {
  const { invoke } = await import("@tauri-apps/api/core");
  const loaded = await invoke<string[]>("argus_loaded").catch(() => null);
  if (needsWarm(fast, loaded)) warm();
}

export function stopStallWatch(): void {
  timers.forEach((t) => window.clearInterval(t));
  timers = [];
}
