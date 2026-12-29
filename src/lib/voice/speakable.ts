// Voice control: replies as plain sentences for the voice (moved out of controller.ts to keep it under its size cap).
let say: ((t: string) => string) | null = null;
/** The reading rules (numbers, dates, addresses: sayText.ts) load as their own chunk, to keep start-up small. */
export const speechReady = import("./sayText.ts").then((m) => void (say = m.sayText)).catch(() => {});

/** What was last made ready to be read, for "you say it wrong" (pronounceCommands.ts). */
export const lastRead = { text: "", at: 0 };

/** Heard words in the form they are read ("3:45" -> "three forty five"), for comparing with what was said. */
export const spokenForm = (text: string): string => (say ? say(text) : text);

/** Markdown and code out, so the voice reads sentences, not symbols. */
export function speakableText(md: string, max: number): string {
  const t = md
    .replace(/```[\s\S]*?```/g, " (code is on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  lastRead.text = t;
  lastRead.at = Date.now();
  const out = say
    ? say(t)
    : t
    .replace(/^#+\s*/gm, "")
    .replace(/[*_>|#~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return out.slice(0, max);
}
