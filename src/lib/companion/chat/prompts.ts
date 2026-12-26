// Companion chat (Part 1d): saved prompts run as /commands ("/standup", "/fixbuild"). "{input}" in a prompt is
// replaced by what follows the command; without it, the rest goes on a new line. Built-in chat commands (/web,
// /image…) keep their meaning. Pure: tests in tests/ui/companionChatCommands.test.mjs.

export interface SavedPrompt {
  name: string;
  text: string;
}

/** The AI Chat page's own slash commands (ChatTools.tsx): a saved prompt can't take these names. */
export const RESERVED = ["web", "deep", "image", "code", "new", "share", "export", "fix", "formal", "friendly", "shorter", "translate", "summary"];

export const STARTER_PROMPTS: SavedPrompt[] = [
  { name: "standup", text: "Write my standup in three short parts: what I did yesterday, what I'm doing today, and anything blocking me. Use what you know from my recent chats and Code sessions." },
  { name: "fixbuild", text: "@code The build is failing. Run it, find the cause, fix it, then run it again and tell me what changed." },
  { name: "explain", text: "Explain this simply, with one short example:\n{input}" },
];

/** A name for a /command: lower case letters, digits and dashes, 2–24 long. */
export const cleanName = (raw: string) => raw.toLowerCase().replace(/^\/+/, "").replace(/[^a-z0-9-]+/g, "").slice(0, 24);

export function parsePrompts(raw: string): SavedPrompt[] {
  if (!raw) return STARTER_PROMPTS;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((p) => p && typeof p.name === "string" && typeof p.text === "string" && cleanName(p.name).length >= 2).map((p) => ({ name: cleanName(p.name), text: String(p.text).slice(0, 4000) })) : STARTER_PROMPTS;
  } catch {
    return STARTER_PROMPTS;
  }
}

export const encodePrompts = (list: SavedPrompt[]) => JSON.stringify(list.map((p) => ({ name: cleanName(p.name), text: p.text })));

/** Adds or replaces one prompt; null when the name is too short or a built-in command's. */
export function savePrompt(list: SavedPrompt[], name: string, text: string): SavedPrompt[] | null {
  const n = cleanName(name);
  if (n.length < 2 || RESERVED.includes(n) || !text.trim()) return null;
  return [...list.filter((p) => p.name !== n), { name: n, text: text.trim() }];
}

/** "/standup more words" → the saved prompt with the words filled in; null when it isn't a saved prompt. */
export function expandSlash(text: string, list: SavedPrompt[]): { name: string; text: string } | null {
  const m = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m) return null;
  const name = m[1].toLowerCase();
  if (RESERVED.includes(name)) return null;
  const p = list.find((x) => x.name === name);
  if (!p) return null;
  const rest = (m[2] ?? "").trim();
  const out = p.text.includes("{input}") ? p.text.split("{input}").join(rest) : rest ? `${p.text}\n${rest}` : p.text;
  return { name, text: out.trim() };
}

/** Saved prompts whose name starts with what was typed after "/" (for the suggestion chips). */
export function slashMatches(input: string, list: SavedPrompt[]): SavedPrompt[] {
  const m = /^\/([a-z0-9-]*)$/i.exec(input.trim());
  if (!m) return [];
  return list.filter((p) => p.name.startsWith(m[1].toLowerCase())).slice(0, 6);
}
