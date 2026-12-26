// "How much it talks" (owner, 2026-12-26): one slider for the companion's voice. Silent = everything in its bubble,
// never out loud; Some = only answers to what you asked are spoken, its own lines stay in the bubble; Normal = as
// before; More = its own lines out loud and comments one step more often. Pure; the main window keeps the level.

export type TalkLevel = 0 | 1 | 2 | 3;

export const TALK_STEPS: { label: string; hint: string }[] = [
  { label: "Silent", hint: "Bubble only, never out loud" },
  { label: "Some", hint: "Speaks answers; its own remarks stay in the bubble" },
  { label: "Normal", hint: "Speaks answers and its own remarks" },
  { label: "More", hint: "Talks more: remarks more often, all out loud" },
];

let level: TalkLevel = 2;
export const talkLevel = (): TalkLevel => level;
export function setTalkLevel(l: number) {
  level = Math.max(0, Math.min(3, Math.round(l))) as TalkLevel;
}

/** Answers to what you asked, out loud? */
export const answersAloud = (l: number = level): boolean => l >= 1;
/** Its own lines (remarks, reactions, check-ins, alerts, the tour, games), out loud? */
export const chatterAloud = (l: number = level): boolean => l >= 2;
/** How often it comments (0–3) at this talk level, from the Comments setting. */
export const commentsAt = (base: number, l: number = level): number => (base > 0 && l >= 3 ? Math.min(3, base + 1) : base);
