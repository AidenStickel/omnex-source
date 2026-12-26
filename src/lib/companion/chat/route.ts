// Companion chat (Part 1d): where one message goes. @mentions route a single message (@claude, @chatgpt, @home,
// @code, @agent); with none it goes to the AI in use (the picker), else the last one used, else the home AI.
// Private mode keeps everything on the home AI. Coding requests start or continue a Code session (or ask first,
// a setting). Pure: tests in tests/ui/companionChatRoute.test.mjs.

export type Mention = "claude" | "chatgpt" | "home" | "code" | "agent";

const MENTIONS: Record<string, Mention> = { claude: "claude", chatgpt: "chatgpt", gpt: "chatgpt", openai: "chatgpt", home: "home", local: "home", code: "code", agent: "agent" };

/** "@claude fix this" → claude + "fix this". Only a word after a space or at the start counts (never an e-mail). */
export function parseMention(text: string): { mention: Mention | null; rest: string } {
  const m = /(^|\s)@([a-z]+)\b[,:]?/i.exec(text);
  const k = m ? MENTIONS[m[2].toLowerCase()] : undefined;
  if (!m || !k) return { mention: null, rest: text.trim() };
  return { mention: k, rest: (text.slice(0, m.index) + " " + text.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim() };
}

const LOCAL = new Set(["lmstudio", "llamacpp", "ollama", "jan", "gpt4all", "local-openai", "local"]);
/** A model key ("provider::model") that runs on this PC. */
export const isLocalKey = (key: string | null | undefined) => !!key && LOCAL.has(key.split("::")[0]);

/** The AI a message goes to when nothing else says: the one in use, the last one used, then the home AI. */
export const defaultKey = (current: string | null, last: string | null, home: string | null): string | null => current || last || home;

/** A project name said in the message (the longest that matches as whole words), or null. */
export function projectIn(text: string, projects: string[]): string | null {
  const n = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, " ")} `;
  const hit = [...projects].sort((a, b) => b.length - a.length).find((p) => {
    const w = p.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim();
    return w.length > 1 && n.includes(` ${w} `);
  });
  return hit ?? null;
}

const SURE_CODE = /\b(run the tests|fix the (build|tests?)|failing (build|tests?)|in the (repo|codebase)|open a (pr|pull request)|commit (this|it|that|the changes)|merge (this|the) branch)\b/;
const CODE_VERB = /\b(fix|debug|refactor|implement|build|add|write|change|update|review|test)\b/;
const CODE_THING = /\b(repo|repository|codebase|project|branch|build|tests?|bug|feature|component|endpoint|function|module|page)\b/;

/** Work on a project (send to a Code session), not a question about code (answered in the chat). */
export function isCodingRequest(text: string, projects: string[]): boolean {
  const n = text.toLowerCase();
  if (SURE_CODE.test(n)) return true;
  if (!CODE_VERB.test(n) || !CODE_THING.test(n)) return false;
  return projectIn(text, projects) !== null || /\b(repo|repository|codebase|the project|the build|the tests)\b/.test(n);
}

export interface Keys {
  home: string | null;
  claude: string | null;
  chatgpt: string | null;
}

export interface RouteIn {
  text: string;
  /** Typed (box, desktop, home line) rather than a follow-up or a voice request the controller already decided. */
  typed: boolean;
  privateMode: boolean;
  /** The AI in the picker right now. */
  current: string | null;
  last: string | null;
  keys: Keys;
  coding: "session" | "ask";
  projects: string[];
}

export type Route =
  | { kind: "chat"; key: string; text: string; note?: string }
  | { kind: "code"; text: string; ask: boolean; project: string | null }
  | { kind: "agent"; text: string }
  | { kind: "blocked"; why: string };

const NAME: Record<"claude" | "chatgpt", string> = { claude: "Claude", chatgpt: "ChatGPT" };
const NO_HOME = "The home AI isn't running. Start LM Studio (or another AI on this PC) and try again.";
export const PRIVATE_CODE = "Private mode is on: Code sessions use cloud tools, so they're off. Turn private off, or ask the home AI here.";

export function route(i: RouteIn): Route {
  const { mention, rest } = parseMention(i.text);
  const text = rest || i.text.trim();
  if (mention === "agent") return { kind: "agent", text };
  if (mention === "code" || (!mention && i.typed && isCodingRequest(text, i.projects))) {
    if (i.privateMode) return { kind: "blocked", why: PRIVATE_CODE };
    return { kind: "code", text, ask: i.coding === "ask", project: projectIn(text, i.projects) };
  }
  if (mention === "claude" || mention === "chatgpt") {
    const name = NAME[mention];
    if (i.privateMode) return { kind: "blocked", why: `Private mode is on, so only the home AI answers. Turn it off to ask ${name}.` };
    const key = i.keys[mention];
    return key ? { kind: "chat", key, text, note: `Asked ${name} for this one message.` } : { kind: "blocked", why: `${name} isn't set up in Omnex yet (AI & Setup).` };
  }
  if (mention === "home" || i.privateMode) {
    const key = i.privateMode && isLocalKey(i.current) ? i.current : i.keys.home;
    return key ? { kind: "chat", key, text, note: mention === "home" ? "Asked the home AI for this one message." : undefined } : { kind: "blocked", why: NO_HOME };
  }
  const key = defaultKey(i.current, i.last, i.keys.home);
  return key ? { kind: "chat", key, text } : { kind: "blocked", why: "No AI is ready yet. Start the home AI, or pick an AI above the message box." };
}

/** The Claude / ChatGPT model to use: the plan sign-in (Claude Code / Codex) first, then an API key. */
export function pickCloud(kind: "claude" | "chatgpt", available: { provider: string; model: string }[]): string | null {
  const order = kind === "claude" ? ["claude-cli", "anthropic"] : ["codex-cli", "openai"];
  for (const p of order) {
    const m = available.find((a) => a.provider === p);
    if (m) return `${m.provider}::${m.model}`;
  }
  return null;
}
