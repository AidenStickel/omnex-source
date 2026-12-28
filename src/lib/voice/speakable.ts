// Voice control: replies as plain sentences for the voice (moved out of controller.ts to keep it under its size cap).
let say: ((t: string) => string) | null = null;
/** The reading rules (numbers, dates, addresses: sayText.ts) load as their own chunk, to keep start-up small. */
export const speechReady = import("./sayText.ts").then((m) => void (say = m.sayText)).catch(() => {});

/** Markdown and code out, so the voice reads sentences, not symbols. */
export function speakableText(md: string, max: number): string {
  const t = md
    .replace(/```[\s\S]*?```/g, " (code is on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  const out = say
    ? say(t)
    : t
    .replace(/^#+\s*/gm, "")
    .replace(/[*_>|#~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return out.slice(0, max);
}
