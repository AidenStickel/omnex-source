// Voice control: replies as plain sentences for the voice (moved out of controller.ts to keep it under its size cap).
/** Markdown and code out, so the voice reads sentences, not symbols. */
export function speakableText(md: string, max: number): string {
  return md
    .replace(/```[\s\S]*?```/g, " (code is on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_>|#~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
