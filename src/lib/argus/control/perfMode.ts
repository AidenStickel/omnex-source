// Argus Control: performance modes (owner's answers 7c and 12), on top of N176's graphics card modes.
//   Gaming: N176 Game mode (the home AI and ComfyUI unload, the queue and Improve pause), plus the Ollama models
//           on the card unload, plus (only when the owner allows it) the Orpheus voice servers Omnex started stop.
//   AI:     N176 Code mode (the home AI's text model gets the card back) and the voice servers start again.
// Auto-switch: a game starting from a Steam, Epic, Riot, EA or GOG folder switches to Gaming; when it has been
// closed for two readings in a row, it switches back. Only a switch Omnex made by itself is switched back.
// Tests: tests/ui/argusControl.test.mjs.
import type { Invoke } from "./signalrgb.ts";

export type PerfMode = "gaming" | "ai";
export const PERF_LABEL: Record<PerfMode, string> = { gaming: "Gaming", ai: "AI" };
/** The Orpheus servers Gaming may stop (API first, then its model), and the order they start again. */
export const VOICE_SERVERS = ["clone-api", "orpheus-api", "clone-model", "orpheus-model"];
const STOPPED_KEY = "omnex.argus.voiceStopped";

export interface PerfOptions { unloadOllama: boolean; pauseVoice: boolean }

let mem: string[] = [];
const keep = (keys: string[]) => {
  mem = keys;
  try {
    globalThis.localStorage?.setItem(STOPPED_KEY, JSON.stringify(keys));
  } catch {
    // remembered until Omnex closes
  }
};
const stoppedBefore = (): string[] => {
  try {
    const raw = globalThis.localStorage?.getItem(STOPPED_KEY);
    const v = raw == null ? mem : JSON.parse(raw);
    return Array.isArray(v) ? v.filter((k) => VOICE_SERVERS.includes(k)) : [];
  } catch {
    return mem;
  }
};

/** Switches the performance mode; returns what it did, in short lines. */
export async function perfSwitch(invoke: Invoke, mode: PerfMode, o: PerfOptions): Promise<string[]> {
  const lines: string[] = [];
  if (mode === "gaming") {
    await invoke("gpu_mode_set", { mode: "game" });
    lines.push("Graphics card: Game mode.");
    if (o.unloadOllama) {
      const models = await invoke<{ id: string; instances?: string[] }[]>("local_models", { provider: "ollama" }).catch(() => []);
      const loaded = (Array.isArray(models) ? models : []).filter((m) => (m.instances ?? []).length > 0);
      let n = 0;
      for (const m of loaded) if (await invoke("local_model_action", { provider: "ollama", model: m.id, action: "unload" }).then(() => true, () => false)) n++;
      if (n) lines.push(`Unloaded ${n} Ollama model${n === 1 ? "" : "s"}.`);
    }
    if (o.pauseVoice) {
      const stopped: string[] = [];
      for (const key of VOICE_SERVERS) if (await invoke("voicelab_stop", { key }).then(() => true, () => false)) stopped.push(key);
      keep([...new Set([...stoppedBefore(), ...stopped])]);
      if (stopped.length) lines.push("Paused the voice servers.");
    }
  } else {
    await invoke("gpu_mode_set", { mode: "code" });
    lines.push("Graphics card: back to the AI.");
    const again = stoppedBefore();
    if (again.length) {
      // Models first, then the speech APIs that need them.
      for (const key of [...again].reverse()) await invoke("voicelab_start", { key }).catch(() => {});
      keep([]);
      lines.push("Voice servers started again.");
    }
  }
  return lines;
}

/** N176's saved mode as a performance mode. */
export const perfOf = (gpuMode: string | undefined | null): PerfMode => (gpuMode === "game" ? "gaming" : "ai");

/** The auto-switch's decisions, from one reading to the next (no timers, no Omnex: easy to test). */
export class GameWatch {
  game: string | null = null;
  /** Omnex switched to Gaming by itself, so it may switch back. */
  auto = false;
  private misses = 0;

  /** A reading: the running game's name, or null. Returns "enter", "leave" or null. */
  tick(running: string | null, mode: PerfMode): "enter" | "leave" | null {
    if (running) {
      this.misses = 0;
      if (this.game) return null;
      this.game = running;
      if (mode === "gaming") return null; // already there (the owner picked it): leave it alone after
      this.auto = true;
      return "enter";
    }
    if (!this.game) return null;
    if (++this.misses < 2) return null;
    const was = this.auto;
    this.game = null;
    this.auto = false;
    this.misses = 0;
    return was ? "leave" : null;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
export interface WatchDeps {
  invoke: Invoke;
  extra: string[];
  ignore: string[];
  /** Runs when a game starts or ends (switch, protocol, a line in Argus's bubble). */
  onChange: (what: "enter" | "leave", game: string) => Promise<void>;
}
export const watch = new GameWatch();

export function startGameWatch(d: WatchDeps, everyMs = 15000) {
  stopGameWatch();
  let busy = false;
  const read = async () => {
    if (busy) return;
    busy = true;
    try {
      const scan = await d.invoke<{ running: { name: string } | null }>("argus_game_scan", { extra: d.extra, ignore: d.ignore });
      const gpu = await d.invoke<{ mode: string }>("gpu_mode_get").catch(() => ({ mode: "code" }));
      const name = scan?.running?.name ?? null;
      const game = name ?? watch.game ?? "";
      const what = watch.tick(name, perfOf(gpu?.mode));
      if (what) await d.onChange(what, game);
    } catch {
      // the next reading tries again
    } finally {
      busy = false;
    }
  };
  void read();
  timer = setInterval(() => void read(), everyMs);
}

export function stopGameWatch() {
  if (timer) clearInterval(timer);
  timer = null;
}

export const watching = () => timer !== null;
