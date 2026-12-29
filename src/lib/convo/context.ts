// Smarter conversation: the last few minutes of talk (owner's answer 7, 2026-12-27), so "it", "that", "what about
// tomorrow?" and "tell me more" make sense. Only within a conversation: turns older than the window are dropped.
// Long-term memory is Argus Mind's (saved, used only when asked: answer 3). Pure: tests/ui/convoBrain.test.mjs.

export interface Turn { who: "owner" | "me"; text: string; at: number; route?: "quick" | "hard" | "canned"; model?: string; intent?: string; /** What a follow-up was understood as. */ again?: string }

/** A conversation lasts while turns come within this long of each other. */
export const CONVO_WINDOW_MS = 5 * 60_000;
const MAX_TURNS = 12;

export class ConvoMemory {
  private turns: Turn[] = [];

  add(t: Turn) {
    this.prune(t.at);
    this.turns.push({ ...t, text: t.text.slice(0, 600) });
    if (this.turns.length > MAX_TURNS) this.turns.splice(0, this.turns.length - MAX_TURNS);
  }

  /** Turns of the conversation still going at `now` (empty once it went quiet for the window). */
  recent(now = Date.now()): Turn[] {
    this.prune(now);
    return [...this.turns];
  }

  /** Its last reply in this conversation, or null. */
  lastReply(now = Date.now()): Turn | null {
    const r = this.recent(now);
    for (let i = r.length - 1; i >= 0; i--) if (r[i].who === "me") return r[i];
    return null;
  }

  /** The owner's last real question or remark before the newest turn (for "tell me more"). */
  lastAsked(now = Date.now()): Turn | null {
    const r = this.recent(now);
    for (let i = r.length - 1; i >= 0; i--) if (r[i].who === "owner" && r[i].intent === undefined) return r[i];
    return null;
  }

  clear() {
    this.turns = [];
  }

  private prune(now: number) {
    const last = this.turns[this.turns.length - 1];
    if (last && now - last.at > CONVO_WINDOW_MS) this.turns = [];
  }
}

/** The conversation for the model's prompt, oldest first, cut to `max` characters (newest kept). */
export function historyBlock(turns: Turn[], me: string, max = 1400): string {
  const lines = turns.map((t) => `${t.who === "owner" ? "Owner" : me}: ${t.text.replace(/\s+/g, " ").trim()}`);
  const out: string[] = [];
  let n = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (n + lines[i].length + 1 > max) break;
    out.unshift(lines[i]);
    n += lines[i].length + 1;
  }
  return out.join("\n");
}

/** Words that lean on what was said before ("it", "that one", "what about…", "and tomorrow?"). */
export const leansBack = (text: string) => /\b(it|that|this|those|them|they|he|she|there|then|again|same|what about|how about|and (?:the|what|how|tomorrow|today|yesterday))\b/i.test(text);
