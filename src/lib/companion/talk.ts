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

/** Camera guest mode (a second person is in view): "polite" = his own lines stay in the bubble, short, and he
 *  comments rarely; "quiet" = no own lines or comments at all; "" = no guest. Each window keeps its own copy (the
 *  main window sets it, the companion window hears it as the "guest" order). */
export type GuestTalk = "" | "polite" | "quiet";
let guest: GuestTalk = "";
export const guestTalk = (): GuestTalk => guest;
export const setGuestTalk = (g: string) => void (guest = g === "polite" || g === "quiet" ? g : "");

/** Answers to what you asked, out loud? */
export const answersAloud = (l: number = level): boolean => l >= 1;
/** Its own lines (remarks, reactions, check-ins, alerts, the tour, games), out loud? Never with a guest here. */
export const chatterAloud = (l: number = level): boolean => l >= 2 && !guest;
/** How often it comments (0–3) at this talk level, from the Comments setting (rarely or never with a guest). */
export function commentsAt(base: number, l: number = level): number {
  const c = base > 0 && l >= 3 ? Math.min(3, base + 1) : base;
  return guest === "quiet" ? 0 : guest === "polite" ? Math.min(c, 1) : c;
}
