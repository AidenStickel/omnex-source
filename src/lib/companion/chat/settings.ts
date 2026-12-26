// Companion chat (Part 1d) settings: raw `companion.chat.*` keys in Omnex's settings store, kept apart from
// companion/settings.ts. Every "setting" answer from the owner is here with its recommended default.

/** Where answers show (each a switch): the chat page, the companion's bubble + voice, the app it came from,
 *  and the live preview acting it out. */
export interface ShowAt {
  page: boolean;
  bubble: boolean;
  app: boolean;
  stage: boolean;
}

export interface ChatSettings {
  show: ShowAt;
  /** Coding requests: start/continue a Code session in the right project, or ask which project and tool first. */
  coding: "session" | "ask";
  /** The global shortcut (Quick entry's, Ctrl+Alt+Space) opens the companion's box next to it while it's on. */
  box: "companion" | "quick";
  /** Seconds a multi-step plan waits for a change before it runs. */
  planSecs: number;
  /** One-click private / local-only: only the home AI, no cloud, not synced (a temporary chat). */
  private: boolean;
  /** The last AI used here ("provider::model"). */
  last: string;
  /** The companion's conversation (one thread for typed, spoken and desktop requests). */
  thread: string;
  /** Spoken requests and the desktop companion's box go to this thread while the companion is on. */
  voice: boolean;
  /** Saved prompts (JSON, prompts.ts). Empty = the starter set. */
  prompts: string;
  /** Offline knowledge it learns from: "" = none, "all", or one library file. */
  knowledge: string;
  /** Library files it has already asked about (JSON list). */
  known: string;
}

export const CHAT_DEFAULTS: ChatSettings = {
  show: { page: true, bubble: true, app: false, stage: true },
  coding: "session",
  box: "companion",
  planSecs: 4,
  private: false,
  last: "",
  thread: "",
  voice: true,
  prompts: "",
  knowledge: "",
  known: "",
};

export const chatKey = (k: keyof ChatSettings) => `companion.chat.${k}`;

export function decodeChat(raw: Record<string, string>): ChatSettings {
  const g = (k: keyof ChatSettings) => raw[chatKey(k)];
  let show = CHAT_DEFAULTS.show;
  try {
    const v = g("show") ? JSON.parse(g("show")) : null;
    if (v && typeof v === "object") show = { ...CHAT_DEFAULTS.show, ...v };
  } catch {
    // keep the defaults
  }
  const secs = Number(g("planSecs"));
  return {
    show,
    coding: g("coding") === "ask" ? "ask" : "session",
    box: g("box") === "quick" ? "quick" : "companion",
    planSecs: Number.isFinite(secs) && g("planSecs") !== undefined && g("planSecs") !== "" ? Math.max(0, Math.min(15, secs)) : CHAT_DEFAULTS.planSecs,
    private: g("private") === "1",
    last: g("last") ?? "",
    thread: g("thread") ?? "",
    voice: g("voice") !== "0",
    prompts: g("prompts") ?? "",
    knowledge: g("knowledge") ?? "",
    known: g("known") ?? "",
  };
}

export function encodeChat<K extends keyof ChatSettings>(_k: K, v: ChatSettings[K]): string {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
