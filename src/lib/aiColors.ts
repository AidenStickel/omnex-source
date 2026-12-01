// 5.7 (N77): one color per AI, used everywhere (chat avatars, meters, charts, badges, widgets).
export const AI_LOOK: Record<string, [string, string, string]> = {
  "claude-cli": ["C", "#a78bfa", "Claude"], anthropic: ["C", "#a78bfa", "Claude"],
  "codex-cli": ["G", "#2dd4bf", "ChatGPT"], openai: ["G", "#2dd4bf", "ChatGPT"],
  gemini: ["G", "#60a5fa", "Gemini"], "gemini-cli": ["G", "#60a5fa", "Gemini"],
  openrouter: ["R", "#f472b6", "OpenRouter"], mistral: ["M", "#fb923c", "Mistral"], deepseek: ["D", "#38bdf8", "DeepSeek"],
  ollama: ["L", "#fbbf24", "Local AI"], lmstudio: ["L", "#fbbf24", "Local AI"], local: ["L", "#fbbf24", "Local AI"],
  elevenlabs: ["E", "#f9a8d4", "ElevenLabs"], mock: ["T", "#94a3b8", "Test"],
};
export function aiLook(providerId: string): [string, string] {
  const l = AI_LOOK[providerId];
  return l ? [l[0], l[1]] : [providerId.charAt(0).toUpperCase() || "?", "#c084fc"];
}
export const aiColor = (providerId: string) => aiLook(providerId)[1];
export const aiName = (providerId: string) => AI_LOOK[providerId]?.[2] ?? providerId;
