// Show-and-ask wording (pure, tested in tests/ui/cameraCommands.test.mjs): the question sent with the picture,
// the "Want details?" offer and the object name for "show me how this works".
import type { Detail } from "./settings.ts";

export type AskMode = "what" | "read" | "lesson" | "custom";

/** The question sent with the picture. */
export function promptFor(mode: AskMode, detail: Detail, custom = ""): string {
  if (mode === "read") return "Read all the text you can see in this picture, exactly as written. Reply with only the text. If there is no text, say so.";
  if (mode === "lesson") return "What object is this? Reply with only its name in a few words.";
  const ask = mode === "custom" && custom.trim() ? custom.trim() : "What is this?";
  return detail === "short" ? `${ask} Answer in one or two short sentences.` : `${ask} Explain it fully: what it is, what it is for, how it works and anything notable.`;
}

/** The short answer ends with "Want details?" (default setting) so a "tell me more" or thumbs up gets the rest. */
export const withDetailsOffer = (answer: string, mode: AskMode, detail: Detail) => (mode === "what" && detail === "short" && answer ? `${answer.replace(/\s+$/, "")} Want details?` : answer);

/** An object name from a model's reply ("It's a red stapler." → "red stapler"). */
export function objectName(reply: string): string {
  return reply
    .trim()
    .replace(/^(this is|it's|it is|that's|that is|looks like|i see)\s+/i, "")
    .replace(/^(an?|the)\s+/i, "")
    .replace(/[.!]+$/, "")
    .split(/[\n,;]/)[0]
    .trim()
    .slice(0, 60);
}
