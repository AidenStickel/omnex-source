// Companion chat (Part 1d): the small line under each answer, "AI · time · tokens · cost", and how long each
// answer took (seen while it streamed; kept per message). Pure: tests in tests/ui/companionChatLine.test.mjs.

export interface LineMsg {
  id: string;
  role: string;
  status: string;
  providerId: string | null;
  model: string | null;
  createdAt: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}

const LOCAL = /^(lmstudio|llamacpp|ollama|jan|gpt4all|local-openai|local)$/;
const NAMES: Record<string, string> = { "claude-cli": "Claude", anthropic: "Claude", "codex-cli": "ChatGPT", openai: "ChatGPT", gemini: "Gemini", "gemini-cli": "Gemini", openrouter: "OpenRouter", mistral: "Mistral", deepseek: "DeepSeek", groq: "Groq", xai: "Grok", mock: "Test" };

/** "Claude (sonnet-4.5)", "Home AI (qwen3-8b)". */
export function aiLabel(providerId: string | null, model: string | null): string {
  const p = providerId ?? "";
  const name = LOCAL.test(p) ? "Home AI" : NAMES[p] ?? (p ? p.charAt(0).toUpperCase() + p.slice(1) : "AI");
  const short = (model ?? "").split("/").pop()!.replace(/^claude-|^gpt-|-\d{8}$/g, "").slice(0, 28);
  return short ? `${name} (${short})` : name;
}

/** "0.8 s", "4.2 s", "2 min 5 s". */
export function duration(ms: number): string {
  if (ms < 60_000) return `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
}

/** "980 tokens", "12.4k tokens". */
export function tokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k tokens` : `${n} tokens`;
}

/** "$0.004", "$0.12", "$1.50", "free" (on this PC). Unknown on a cloud plan: "". */
export function cost(usd: number | null, local: boolean): string {
  if (local) return "free";
  if (usd === null || usd === undefined) return "";
  if (usd === 0) return "$0";
  return usd < 0.01 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** The line under one answer. `ms` = how long it took (null: the time of day instead). */
export function msgLine(m: LineMsg, ms: number | null): string {
  const local = LOCAL.test(m.providerId ?? "");
  const tok = (m.inputTokens ?? 0) + (m.outputTokens ?? 0);
  return [aiLabel(m.providerId, m.model), ms !== null ? duration(ms) : clock(m.createdAt), tok ? tokens(tok) : "", cost(m.costUsd, local)].filter(Boolean).join(" · ");
}

/** Output speed of an answer, tokens per second (null when unknown). */
export const speed = (m: LineMsg, ms: number | null) => (ms && m.outputTokens ? Math.round(m.outputTokens / (ms / 1000)) : null);

export type Times = Record<string, { s?: number; ms?: number }>;

/** Notes when each answer started streaming and how long it took once finished. Returns the same object when nothing changed. */
export function trackTimes(prev: Times, msgs: LineMsg[], now: number): Times {
  let next = prev;
  const edit = () => (next === prev ? (next = { ...prev }) : next);
  msgs.forEach((m, i) => {
    if (m.role !== "assistant") return;
    const t = prev[m.id];
    if (m.status === "streaming" && !t) edit()[m.id] = { s: now };
    else if (m.status !== "streaming" && t && t.ms === undefined) {
      // Timed from the question (the answer row appears only when the AI starts).
      const asked = msgs[i - 1]?.role === "user" ? msgs[i - 1].createdAt : (t.s ?? now);
      edit()[m.id] = { ms: Math.max(0, now - Math.min(asked, t.s ?? now)) };
    }
  });
  return next;
}

/** Keeps the newest `n` timings (they are saved). */
export function trimTimes(t: Times, n = 200): Times {
  const k = Object.keys(t);
  return k.length <= n ? t : Object.fromEntries(k.slice(-n).map((x) => [x, t[x]]));
}
