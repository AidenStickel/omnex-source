// "What's new" on Argus's HUD: the "While you were away" part as a panel beside him while he talks (reminders,
// messages, Omnex changes, PC details and Music+ have their own panels: argus/talk/morePanels.ts). Nothing shows
// unless Argus is the companion and his HUD panels are on. Lazy.
import type { NewsId, NewsItem } from "./whatsNew";

export const NEWS_TITLES: Record<NewsId, string> = { time: "Time", weather: "Weather", reminders: "Reminders & timers", away: "While you were away", omnex: "What's new in Omnex", messages: "Messages & reports" };

/** The panels for the briefing's items: only "while you were away" (the rest have richer panels). Pure. */
export function newsPanels(items: NewsItem[]): { id: string; title: string; lines: string[]; ttlMs: number }[] {
  return items.filter((i) => i.id === "away" && i.lines.length).map((i) => ({ id: `news-${i.id}`, title: NEWS_TITLES[i.id], lines: i.lines, ttlMs: 30000 }));
}

export async function showNews(items: NewsItem[]): Promise<void> {
  const [{ talk }, { showPanel }] = await Promise.all([import("../../argus/talk/state"), import("../../argus/talk/panels")]);
  if (!talk.argus || !talk.s.panels) return;
  for (const p of newsPanels(items)) showPanel(p);
}
