// Argus Hands settings (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md, answers 6 and 12): raw `argus.*`
// keys in Omnex's settings store, read by the window and by Rust (src-tauri/src/argus/hands*.rs). The owner's
// defaults: operating apps "fully on its own", the hard limits always on (they have no setting), every stop
// (voice, Esc, mouse to a corner) on, the local qwen4 model for planning and pictures.

/** "ask" = ask before risky steps, "auto" = fully on its own (owner's default), "explain" = only tell me how. */
export type HandsMode = "ask" | "auto" | "explain";

export interface HandsSettings {
  mode: HandsMode;
  /** Find things in a screenshot with the local vision model when UI Automation can't. */
  vision: boolean;
  /** Flinging the mouse into an outer screen corner stops Argus. */
  cornerStop: boolean;
  /** Pressing Esc stops Argus. */
  escStop: boolean;
  /** The local model that plans each step and reads pictures ("provider::model"). */
  model: string;
  /** Most steps for one task before Argus stops and says where it got to. */
  maxSteps: number;
  /** Discord's own keys (Discord → Settings → Keybinds); Discord's defaults. */
  discordMute: string;
  discordDeafen: string;
  /** In-game voice: "record that", "screenshot", "mute Discord", "what's my FPS". */
  gameVoice: boolean;
  /** PresentMon (for frames a second); empty = look for it on PATH. */
  fpsTool: string;
}

export const HANDS_DEFAULTS: HandsSettings = {
  mode: "auto",
  vision: true,
  cornerStop: true,
  escStop: true,
  model: "ollama::qwen4:35b-a3b",
  maxSteps: 15,
  discordMute: "ctrl+shift+m",
  discordDeafen: "ctrl+shift+d",
  gameVoice: true,
  fpsTool: "",
};

export const HANDS_KEYS: Record<keyof HandsSettings, string> = {
  mode: "argus.handsMode",
  vision: "argus.handsVision",
  cornerStop: "argus.handsCornerStop",
  escStop: "argus.handsEscStop",
  model: "argus.handsModel",
  maxSteps: "argus.handsMaxSteps",
  discordMute: "argus.discordMute",
  discordDeafen: "argus.discordDeafen",
  gameVoice: "argus.gameVoice",
  fpsTool: "argus.fpsTool",
};

export const MODES: [HandsMode, string, string][] = [
  ["auto", "Fully on its own", "Does the whole task; still stops for money, passwords, sending, deleting and permission prompts"],
  ["ask", "Ask before risky steps", "Asks before typing, saving, changing settings or pressing shortcuts"],
  ["explain", "Just explain", "Tells you the steps and never touches your screen"],
];

const KEY_RE = /^(ctrl|shift|alt|win)(\+(ctrl|shift|alt|win))*\+([a-z0-9]|f([1-9]|1[0-9]|2[0-4]))$/;

/** A Discord-style shortcut ("ctrl+shift+m"), or null when it isn't one Argus can press. */
export function cleanKeys(v: string): string | null {
  const k = v.toLowerCase().replace(/\s+/g, "").replace(/control/g, "ctrl");
  return KEY_RE.test(k) ? k : null;
}

/** Reads the raw store; anything missing or invalid falls back to the default. */
export function decodeHands(raw: Record<string, string | undefined>): HandsSettings {
  const get = (k: keyof HandsSettings) => raw[HANDS_KEYS[k]];
  const bool = (k: keyof HandsSettings, d: boolean) => (get(k) === undefined || get(k) === "" ? d : get(k) !== "0" && get(k) !== "false");
  const mode = get("mode");
  const steps = Number(get("maxSteps"));
  return {
    mode: mode === "ask" || mode === "auto" || mode === "explain" ? mode : HANDS_DEFAULTS.mode,
    vision: bool("vision", HANDS_DEFAULTS.vision),
    cornerStop: bool("cornerStop", HANDS_DEFAULTS.cornerStop),
    escStop: bool("escStop", HANDS_DEFAULTS.escStop),
    model: /^[a-z0-9_-]+::\S+$/i.test(get("model") ?? "") ? (get("model") as string) : HANDS_DEFAULTS.model,
    maxSteps: Number.isFinite(steps) && steps >= 3 && steps <= 60 ? Math.round(steps) : HANDS_DEFAULTS.maxSteps,
    discordMute: cleanKeys(get("discordMute") ?? "") ?? HANDS_DEFAULTS.discordMute,
    discordDeafen: cleanKeys(get("discordDeafen") ?? "") ?? HANDS_DEFAULTS.discordDeafen,
    gameVoice: bool("gameVoice", HANDS_DEFAULTS.gameVoice),
    fpsTool: (get("fpsTool") ?? "").trim(),
  };
}

/** A setting's value as the store keeps it. */
export function encodeHands<K extends keyof HandsSettings>(_k: K, v: HandsSettings[K]): string {
  return typeof v === "boolean" ? (v ? "1" : "0") : String(v);
}
