// 5.7 (N77): one color per AI, used everywhere (chat avatars, meters, charts, badges, widgets).
export const AI_LOOK: Record<string, [string, string, string]> = {
  "claude-cli": ["C", "#a78bfa", "Claude"], anthropic: ["C", "#a78bfa", "Claude"],
  "codex-cli": ["G", "#2dd4bf", "ChatGPT"], openai: ["G", "#2dd4bf", "ChatGPT"],
  gemini: ["G", "#60a5fa", "Gemini"], "gemini-cli": ["G", "#60a5fa", "Gemini"],
  openrouter: ["R", "#f472b6", "OpenRouter"], mistral: ["M", "#fb923c", "Mistral"], deepseek: ["D", "#38bdf8", "DeepSeek"],
  groq: ["Q", "#fb923c", "Groq"], xai: ["X", "#94a3b8", "Grok"],
  llamacpp: ["L", "#fbbf24", "Local AI"], jan: ["L", "#fbbf24", "Local AI"], gpt4all: ["L", "#fbbf24", "Local AI"], "local-openai": ["L", "#fbbf24", "Local AI"],
  ollama: ["L", "#fbbf24", "Local AI"], lmstudio: ["L", "#fbbf24", "Local AI"], local: ["L", "#fbbf24", "Local AI"],
  elevenlabs: ["E", "#f9a8d4", "ElevenLabs"], mock: ["T", "#94a3b8", "Test"],
};
// 5.7.1: Carbon Pro is less colorful, so each AI keeps its hue but at low saturation.
const CARBON_MUTED: Record<string, string> = {
  "#a78bfa": "#a59cc6", "#2dd4bf": "#8fb5ac", "#60a5fa": "#8ea6c4", "#f472b6": "#c09aae", "#fb923c": "#c2a284",
  "#38bdf8": "#8cb0c2", "#fbbf24": "#c6b07c", "#f9a8d4": "#c4a6b6", "#94a3b8": "#9ca3ad", "#c084fc": "#ab9fc4",
};
const quiet = (c: string) => (typeof document !== "undefined" && document.documentElement.dataset.theme === "carbon" ? CARBON_MUTED[c] ?? c : c);
export function aiLook(providerId: string): [string, string] {
  const l = AI_LOOK[providerId];
  return l ? [l[0], quiet(l[1])] : [providerId.charAt(0).toUpperCase() || "?", quiet("#c084fc")];
}
export const aiColor = (providerId: string) => aiLook(providerId)[1];
export const aiName = (providerId: string) => AI_LOOK[providerId]?.[2] ?? providerId;
