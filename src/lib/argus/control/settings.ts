// Argus Control settings (owner's answers 5, 11, 7c, 12). Per computer (`device.` keys never sync): SignalRGB,
// Home Assistant and the game watcher belong to this PC. The protocols themselves sync (`argus.protocols`).
// Tests: tests/ui/argusControl.test.mjs.

export const CONTROL_KEY = "device.argus.control";
export const PROTOCOLS_KEY = "argus.protocols";
export const CONTROL_CHANGED = "omnex:argus-control-changed";

export type ParseModel = "quality" | "fast" | "auto";
export interface ControlSettings {
  /** SignalRGB by voice. */
  rgbOn: boolean;
  /** SignalRGB's local API port (SignalRGB → Settings). */
  rgbPort: number;
  /** "Pulse with Argus's voice": the lights' brightness follows Argus's speaking level (needs the API). */
  rgbPulse: boolean;
  /** Lowest brightness while pulsing, percent. */
  rgbPulseFloor: number;
  /** Home Assistant by voice (the address and token live in the credential store). */
  haOn: boolean;
  /** Switch to Gaming performance when a game starts, and back when it closes. */
  autoPerf: boolean;
  /** Also run the Gaming protocol when a game starts. */
  autoProtocol: boolean;
  /** Gaming performance unloads the Ollama models on the graphics card. */
  unloadOllama: boolean;
  /** Gaming performance also pauses the Orpheus voice servers Omnex started (off unless the owner allows it). */
  pauseVoice: boolean;
  /** The AI that turns a spoken protocol into steps when the built-in rules can't: quality (qwen4), fast (qwen3 1.7b), auto (the home AI). */
  parseModel: ParseModel;
  /** More folders with games in them. */
  gameFolders: string[];
  /** Program names that never count as a game. */
  ignoreGames: string[];
  /** Protocols run dramatically (owner's answer 7, 2026-12-27): announcement, HUD card ticking off, light accent. */
  dramatic: boolean;
  /** The short power-up sound when a protocol starts (part of the show). */
  protoSound: boolean;
}

export const CONTROL_DEFAULTS: ControlSettings = {
  rgbOn: true, rgbPort: 16038, rgbPulse: false, rgbPulseFloor: 30, haOn: false, autoPerf: true, autoProtocol: false,
  unloadOllama: true, pauseVoice: false, parseModel: "quality", gameFolders: [], ignoreGames: [], dramatic: true, protoSound: true,
};

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()).slice(0, 40) : []);

export function decodeControl(raw: Record<string, string | undefined>): ControlSettings {
  let v: Record<string, unknown> = {};
  try {
    v = JSON.parse(raw[CONTROL_KEY] || "{}") ?? {};
  } catch {
    v = {};
  }
  const d = CONTROL_DEFAULTS;
  return {
    rgbOn: bool(v.rgbOn, d.rgbOn),
    rgbPort: num(v.rgbPort, d.rgbPort, 1024, 65535),
    rgbPulse: bool(v.rgbPulse, d.rgbPulse),
    rgbPulseFloor: num(v.rgbPulseFloor, d.rgbPulseFloor, 0, 90),
    haOn: bool(v.haOn, d.haOn),
    autoPerf: bool(v.autoPerf, d.autoPerf),
    autoProtocol: bool(v.autoProtocol, d.autoProtocol),
    unloadOllama: bool(v.unloadOllama, d.unloadOllama),
    pauseVoice: bool(v.pauseVoice, d.pauseVoice),
    parseModel: v.parseModel === "fast" || v.parseModel === "auto" ? v.parseModel : "quality",
    gameFolders: list(v.gameFolders),
    ignoreGames: list(v.ignoreGames),
    dramatic: bool(v.dramatic, d.dramatic),
    protoSound: bool(v.protoSound, d.protoSound),
  };
}

export const encodeControl = (s: ControlSettings) => JSON.stringify(s);
