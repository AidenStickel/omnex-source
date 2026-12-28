// Argus awareness settings (owner's answers 5, 8, 13 and 14, 2026-12-27; spec 2026-12-27-jarvis-next.md): raw keys in
// Omnex's settings store, each item on its own switch. They all follow the Talk part's proactivity
// (`argus.proactivity`) and the voice's quiet hours. The day log's pause switch is this PC's own (`device.*`, never
// synced). Pure: tests in tests/ui/argusAware.test.mjs.

export interface AwareSettings {
  /** Answer 5: "Sir, your appointment is in 30 minutes." (Mind's calendar feed and the events added by voice). */
  calendar: boolean;
  /** Answer 5: important new email and messages, ranked; nothing is ever sent without the owner's OK. */
  mail: boolean;
  /** Answer 5: the internet dropping and coming back, and drive health (temperatures and low disk stay the Guardian's). */
  pc: boolean;
  /** Answer 5: a new device on the home network (this PC's own neighbor table; nothing is scanned). */
  devices: boolean;
  /** Answer 5: storms and severe weather for the owner's city (online only). */
  weather: boolean;
  /** Answer 5: big news on followed topics (online only, a few per hour at most). */
  news: boolean;
  /** Followed topics, comma separated ("" = no news alerts). */
  topics: string;
  /** Answer 8: errors, crashes and finished builds on screen, gently. */
  screen: boolean;
  /** Answer 13: "What's this?" with something held up also suggests what to do with it. */
  showAct: boolean;
}

export const AWARE_DEFAULTS: AwareSettings = {
  calendar: true,
  mail: true,
  pc: true,
  devices: true,
  weather: true,
  news: true,
  topics: "",
  screen: true,
  showAct: true,
};

export const awareKey = (k: keyof AwareSettings) => `argus.aware.${k}`;
/** Answer 14: "0" pauses the private day log (Rust reads it too: src-tauri/src/argus/daylog.rs PAUSE_KEY). */
export const DAYLOG_KEY = "device.argus.daylog";
/** Sent after an awareness setting is saved (the runtime reloads). */
export const AWARE_CHANGED = "omnex:argus-aware-settings";

export function decodeAware(raw: Record<string, string | undefined>): AwareSettings {
  const out: AwareSettings = { ...AWARE_DEFAULTS };
  for (const k of Object.keys(AWARE_DEFAULTS) as (keyof AwareSettings)[]) {
    const v = raw[awareKey(k)];
    if (v === undefined) continue;
    if (k === "topics") out.topics = v.slice(0, 300);
    else (out as unknown as Record<string, boolean>)[k] = v === "1" || v === "true";
  }
  return out;
}

export const encodeAware = (v: boolean | string) => (typeof v === "boolean" ? (v ? "1" : "0") : v);

export const daylogOn = (raw: Record<string, string | undefined>) => raw[DAYLOG_KEY] !== "0";

/** "space, Nintendo,  rust " → ["space", "nintendo", "rust"] (at most 12, 2–40 characters each). */
export function topicList(topics: string): string[] {
  const out: string[] = [];
  for (const t of topics.split(/[,;\n]/)) {
    const w = t.trim().toLowerCase().replace(/\s+/g, " ");
    if (w.length >= 2 && w.length <= 40 && !out.includes(w)) out.push(w);
  }
  return out.slice(0, 12);
}
