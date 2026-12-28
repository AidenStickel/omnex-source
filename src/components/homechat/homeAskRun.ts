// The Home ask box's send (owner, 2026-12-28): picks the model (Smart pick or the chip's choice), makes a normal
// chat, and streams the answer back to Home. "Continue in Chat" opens that same chat. Loaded on the first send.
import { api, notifyConversationsChanged, type ChatEvent } from "../../lib/api";
import { resolveModel, type SmartChoice } from "../../lib/smartPickRt";

export interface AskHooks {
  /** The chat exists and the model is known (before the first word). */
  start: (conversationId: string, choice: SmartChoice) => void;
  delta: (text: string) => void;
  done: (error: string | null) => void;
}

export async function askOnHome(key: string, text: string, on: AskHooks): Promise<void> {
  const c = await resolveModel(key, text, 0);
  if (!c) throw new Error("No AI is set up yet. Get a local model in AI → Best models for this PC.");
  const conv = await api.conversationCreate(c.providerId, c.model);
  on.start(conv.id, c);
  const pf = await api.chatPreflight(conv.id, c.providerId, c.model, text, [], "check");
  if (pf.blocked) throw new Error(pf.blocked);
  if (pf.needsConsent) throw new Error("This message needs your OK before it is sent. Continue in Chat to check it.");
  await api.chatSend(conv.id, c.providerId, c.model, text, [], "check", (e: ChatEvent) => {
    if (e.event === "delta") on.delta(e.data.text);
    else if (e.event === "finished") {
      on.done(e.data.status === "error" ? e.data.error || "The AI could not answer." : null);
      void notifyConversationsChanged();
    }
  });
  void notifyConversationsChanged();
}
