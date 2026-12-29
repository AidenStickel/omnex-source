// Argus Mind quick facts follow the knowledge setting (end-goal answer 6, 2026-12-27). Pure; tests in
// tests/ui/mindFactOffline.test.mjs.
import { stripWeb, wantsWeb } from "../../convo/chatBrain.ts";

/** Where a quick fact comes from: the web only when knowledge is set to web or the sentence asks for it ("…, look
 *  it up online"); otherwise the offline Wikipedia and the local model (end-goal answer 6: 100% local by default). */
export function factSource(knowledge: string | undefined, q: string): { web: boolean; topic: string } {
  const asked = wantsWeb(q);
  const topic = (asked ? stripWeb(q) : q).trim().replace(/[?.!]+$/, "");
  return { web: asked || (knowledge ?? "").trim() === "web", topic };
}
