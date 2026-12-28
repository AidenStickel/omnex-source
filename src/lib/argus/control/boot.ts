// Argus Control at start-up (loaded after start-up by VoiceControl.tsx, like the companion's phrases): puts the
// voice phrases in, then starts only what the owner turned on: the game watcher (auto Gaming performance), the
// voice-pulse lights and the Home Assistant device list. Runs again after the Control card saves.
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { CONTROL_CHANGED, CONTROL_KEY, PROTOCOLS_KEY, decodeControl } from "./settings.ts";
import { allProtocols, decodeStore } from "./protocols.ts";
import { controlLive } from "./state.ts";
import type { Invoke } from "./signalrgb.ts";

const invoke: Invoke = (cmd, args) => tauriInvoke(cmd, args);
let listening = false;

/** Reads the settings and starts or stops the watchers to match. */
export async function applyControl(raw?: Record<string, string | undefined>) {
  const r = raw ?? (await api.settingsAll().catch(() => ({}) as Record<string, string>));
  const s = decodeControl(r);
  controlLive.rgbOn = s.rgbOn;
  controlLive.haOn = s.haOn;
  controlLive.protocols = allProtocols(decodeStore(r[PROTOCOLS_KEY]));
  if (s.rgbOn && !controlLive.effects.length)
    void invoke<{ effects: string[] }>("argus_rgb_info").then((i) => void (controlLive.effects = i?.effects ?? [])).catch(() => {});
  if (s.haOn) void import("./homeAssistant.ts").then((m) => m.refreshHa(invoke)).catch(() => {});

  const perf = await import("./perfMode.ts");
  if (s.autoPerf) {
    perf.startGameWatch({
      invoke,
      extra: s.gameFolders,
      ignore: s.ignoreGames,
      onChange: async (what, game) => {
        const { makeDeps, runNamed } = await import("./ops.ts");
        const { tell } = await import("../../companion/cmdKit");
        if (what === "enter") {
          if (s.autoProtocol) await runNamed("gaming");
          else await makeDeps(s, invoke).perf("gaming");
          tell("say", `${game} started. Gaming performance is on.`);
        } else {
          await makeDeps(s, invoke).perf("ai");
          tell("say", `${game} closed. The graphics card is back with the AI.`);
        }
      },
    });
  } else perf.stopGameWatch();

  const pulse = await import("./rgbPulse.ts");
  if (s.rgbOn && s.rgbPulse) {
    const meter = await import("../../voice/v3/speechMeter");
    pulse.startPulse({ invoke, port: s.rgbPort, floor: s.rgbPulseFloor, isSpeaking: meter.isSpeaking, level: () => meter.speechLevel() });
  } else pulse.stopPulse();
}

/** Start-up: the phrases (once), then the watchers. */
let seen: string | null = null;
export async function startControl(raw: Record<string, string | undefined>) {
  const { installArgusControl } = await import("../../voice/argusControlCommands");
  installArgusControl();
  // Spotify (spec 2026-12-27-spotify): its phrases, the track watcher, ducking, cards (its own lazy chunk).
  if (typeof window !== "undefined") void import("../../spotify/runtime").then((m) => m.startSpotify(raw)).catch(() => {});
  // Settings load again after any change anywhere: restart the watchers only when Control's own settings changed.
  const sig = `${raw[CONTROL_KEY] ?? ""}|${raw[PROTOCOLS_KEY] ?? ""}`;
  if (sig !== seen) {
    seen = sig;
    await applyControl(raw);
  }
  if (!listening && typeof window !== "undefined") {
    listening = true;
    window.addEventListener(CONTROL_CHANGED, () => void applyControl().catch(() => {}));
  }
}
