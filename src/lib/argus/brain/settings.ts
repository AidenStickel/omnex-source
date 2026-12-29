// Argus JARVIS brain, Task 6: its settings, with the owner's defaults (memory omnex-decisions-jarvis-brain.md).
// This computer's own keys (`device.argus.brain.*`, never synced). How often Argus speaks up by himself is the
// existing Argus Talk setting (`argus.proactivity`), shown here as off / important / often (default often, answer 6).
// Pure. Tests: tests/ui/brainSettings.test.mjs.

export type CloudHelp = "never" | "ask" | "auto";
export type RealWorld = "open" | "checkout" | "all";
export type Narrate = "panel" | "voice";
export type Proactive = "off" | "important" | "often";

export interface BrainSettings {
  /** Understand, then act (the brain); off = the older command path. */
  on: boolean;
  /** An exact built-in match still runs at once (no model). */
  shortcuts: boolean;
  /** Answer 9: a cloud AI when the local brain can't (default: ask each time). */
  cloud: CloudHelp;
  /** A4: real-world tasks ("order a pizza"): open the site, go up to checkout (default), or all the way with a yes. */
  realWorld: RealWorld;
  /** A5: steps on a HUD panel (default), or also said out loud. */
  narrate: Narrate;
  /** The offline Wikipedia archive (.zim). */
  zim: string;
  /** Folders "search my stuff" reads (besides notes, chats and documents in Omnex), ";" between them. */
  folders: string[];
  /** Keep useful facts from conversations by itself (Task 5). */
  learn: boolean;
  /** Part 2: read windows and click, type and press keys on screen for things no ability covers. */
  screen: boolean;
  /** Part 2: look at the screen with the local vision model when control names can't answer. */
  vision: boolean;
  /** Part 2, Task 3: the most steps for one request once work on screen or a website starts. */
  steps: number;
  /** Part 2, Task 6: a light summary of the window in front and the clipboard's text go with each request. */
  glance: boolean;
}

export const BRAIN_KEYS = {
  on: "device.argus.brain.on",
  shortcuts: "device.argus.brain.shortcuts",
  cloud: "device.argus.brain.cloud",
  realWorld: "device.argus.brain.realWorld",
  narrate: "device.argus.brain.narrate",
  zim: "device.argus.brain.zim",
  folders: "device.argus.brain.folders",
  learn: "device.argus.brain.learn",
  screen: "device.argus.brain.screen",
  vision: "device.argus.brain.vision",
  steps: "device.argus.brain.steps",
  glance: "device.argus.brain.glance",
} as const;

export const DEFAULT_ZIM = "G:\\Apps\\library\\wikipedia_en_all_mini_2026-09.zim";
/** "Documents" is the owner's Documents folder wherever it is. */
export const DEFAULT_FOLDERS = ["Documents", "N:\\CodingStuff"];

export const BRAIN_DEFAULTS: BrainSettings = { on: true, shortcuts: true, cloud: "ask", realWorld: "checkout", narrate: "panel", zim: DEFAULT_ZIM, folders: DEFAULT_FOLDERS, learn: true, screen: true, vision: true, steps: 16, glance: true };

const pick = <T extends string>(v: string | undefined, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
const flag = (v: string | undefined, d: boolean) => (v === "1" || v === "true" ? true : v === "0" || v === "false" ? false : d);
export const splitFolders = (v: string) => v.split(/[;\n]/).map((f) => f.trim()).filter(Boolean).slice(0, 12);

export function decodeBrain(raw: Record<string, string>): BrainSettings {
  const d = BRAIN_DEFAULTS;
  const folders = raw[BRAIN_KEYS.folders];
  return {
    on: flag(raw[BRAIN_KEYS.on], d.on),
    shortcuts: flag(raw[BRAIN_KEYS.shortcuts], d.shortcuts),
    cloud: pick(raw[BRAIN_KEYS.cloud], ["never", "ask", "auto"] as const, d.cloud),
    realWorld: pick(raw[BRAIN_KEYS.realWorld], ["open", "checkout", "all"] as const, d.realWorld),
    narrate: pick(raw[BRAIN_KEYS.narrate], ["panel", "voice"] as const, d.narrate),
    zim: (raw[BRAIN_KEYS.zim] ?? d.zim).trim(),
    folders: folders === undefined ? d.folders : splitFolders(folders),
    learn: flag(raw[BRAIN_KEYS.learn], d.learn),
    screen: flag(raw[BRAIN_KEYS.screen], d.screen),
    vision: flag(raw[BRAIN_KEYS.vision], d.vision),
    steps: [12, 16, 24, 30].includes(Number(raw[BRAIN_KEYS.steps])) ? Number(raw[BRAIN_KEYS.steps]) : d.steps,
    glance: flag(raw[BRAIN_KEYS.glance], d.glance),
  };
}

/** The value to save for one setting. */
export function encodeBrain<K extends keyof BrainSettings>(_k: K, v: BrainSettings[K]): string {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (Array.isArray(v)) return v.join(";");
  return String(v);
}

/** Argus Talk's proactivity ↔ the brain's words for it. */
export const PROACTIVITY_KEY = "argus.proactivity";
const TO_TALK: Record<Proactive, string> = { off: "asked", important: "matters", often: "very" };
export const proactiveOf = (talk: string | undefined): Proactive => (talk === "asked" ? "off" : talk === "matters" ? "important" : "often");
export const talkProactivity = (p: Proactive) => TO_TALK[p];

/** The model names: fast = the voice model setting, smart = Argus's hard model. */
export const FAST_MODEL_KEY = "device.voice.localModel";
