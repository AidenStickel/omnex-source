// Argus JARVIS brain, Task 2: the real model behind the loop: one brain turn on the local Ollama through Rust
// (`argus_brain_turn`, src-tauri/src/argus_talk/tools.rs), text streamed piece by piece. Fast brain = the voice model
// (`device.voice.localModel`, qwen3:4b, kept loaded); smart brain = Argus's hard model (qwen4:35b-a3b).
import { Channel, invoke } from "@tauri-apps/api/core";
import type { ModelCall, ToolCall } from "./loop";

/** "ollama::qwen3:4b" → "qwen3:4b"; other engines' names aren't Ollama models (""). */
export const ollamaName = (key: string) => {
  const k = key.trim();
  if (!k) return "";
  if (k.startsWith("ollama::")) return k.slice(8);
  return k.includes("::") ? "" : k;
};

export function ollamaModel(o: { fast: string; smart: string }): ModelCall {
  return async (req) => {
    const ch = new Channel<string>();
    ch.onmessage = (t) => req.onToken?.(t);
    const smart = req.brain === "smart" && !!o.smart;
    const r = await invoke<{ content: string; tool_calls: ToolCall[] }>("argus_brain_turn", {
      model: smart ? o.smart : o.fast,
      messages: req.messages,
      tools: req.tools.length ? req.tools : null,
      maxTokens: smart ? 700 : 320,
      fast: !smart,
      ctx: smart ? 12288 : null,
      onEvent: ch,
    });
    return { content: r?.content ?? "", toolCalls: Array.isArray(r?.tool_calls) ? r.tool_calls : [] };
  };
}
