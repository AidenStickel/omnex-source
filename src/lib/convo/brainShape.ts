// Smarter conversation: what the conversation learns, kept inside voice control's own brain (voice3/brain.json on
// this PC, never synced) as its `chat` part, so there is one store (owner's answers 15 and 19, 2026-12-27).
// Tiny, because the start-up brain parser (v3/learning.ts) reads it. The logic lives in learn.ts.

/** One "good answer" / "bad answer" (or thumbs) after a reply. `route`: the model's route, or "canned". */
export interface Rating { at: number; q: string; reply: string; model: string; route: "quick" | "hard" | "canned"; kind: string; good: boolean }
export interface ChatMiss { at: number; text: string }

export interface ChatBrain {
  ratings: Rating[];
  /** Replies the owner said not to use ("don't say it like that"). */
  avoid: string[];
  /** Question kinds the nightly tune moved to the strong model (bad ratings on the quick one). */
  preferHard: string[];
  /** Sentences it couldn't place (best guess said no, or not understood), for the weekly report. */
  misses: ChatMiss[];
  /** Its own change log ("moved why-questions to the strong model"). */
  notes: { at: number; text: string }[];
}

export const CHAT_LIMITS = { ratings: 400, avoid: 200, misses: 300, notes: 60 };

export const emptyChat = (): ChatBrain => ({ ratings: [], avoid: [], preferHard: [], misses: [], notes: [] });

const list = <T>(x: unknown, ok: (v: T) => boolean, max: number): T[] => (Array.isArray(x) ? (x as T[]).filter((v) => v !== null && v !== undefined && ok(v)).slice(-max) : []);

export function parseChat(v: unknown): ChatBrain {
  const o = (v && typeof v === "object" ? v : {}) as Partial<ChatBrain>;
  return {
    ratings: list<Rating>(o.ratings, (r) => typeof r === "object" && typeof r.at === "number" && typeof r.good === "boolean", CHAT_LIMITS.ratings),
    avoid: list<string>(o.avoid, (s) => typeof s === "string", CHAT_LIMITS.avoid),
    preferHard: list<string>(o.preferHard, (s) => typeof s === "string", 40),
    misses: list<ChatMiss>(o.misses, (m) => typeof m === "object" && typeof m.text === "string" && typeof m.at === "number", CHAT_LIMITS.misses),
    notes: list<{ at: number; text: string }>(o.notes, (n) => typeof n === "object" && typeof n.text === "string", CHAT_LIMITS.notes),
  };
}
