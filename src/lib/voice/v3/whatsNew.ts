// Fast Brain step 1, Task 0 (owner, 2026-12-28): "what's new" (and "what's up", "anything new", "what did I miss",
// "catch me up") is a quick spoken briefing, not news headlines: the time, the weather (when it's on), the next
// reminders and timers, what happened while away, what changed in Omnex since it was last asked, and messages and
// alerts (Inbox, the 24/7 worker's reports, finished downloads). Plain code, at most about 20 seconds of speech.
// Each source gets a short time limit; a slow one is left out so Argus starts talking within a second.
// Pure apart from the sources passed in (the app's are in whatsNewRun.ts). Tests: tests/ui/whatsNew.test.mjs.

export type NewsId = "time" | "weather" | "reminders" | "away" | "omnex" | "messages";
export interface NewsItem { id: NewsId; say: string; lines: string[] }
export type NewsSource = () => Promise<NewsItem | null> | NewsItem | null;
export type NewsSources = Partial<Record<NewsId, NewsSource>>;

export const NEWS_ORDER: NewsId[] = ["time", "weather", "reminders", "away", "omnex", "messages"];
/** About 20 seconds of speech. */
export const MAX_WORDS = 60;
/** Each source's time limit: the briefing starts within a second. */
export const SOURCE_MS = 900;
export const OPENER = "Here's what's new.";
export const NOTHING = "Nothing else is new.";

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const cut = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Every source, each with its limit; failing or slow ones are left out. Results keep NEWS_ORDER. */
export async function gatherNews(sources: NewsSources, limitMs = SOURCE_MS): Promise<NewsItem[]> {
  const got = await Promise.all(
    NEWS_ORDER.map(async (id) => {
      const fn = sources[id];
      if (!fn) return null;
      let t: ReturnType<typeof setTimeout> | undefined;
      try {
        const item = await Promise.race([Promise.resolve().then(fn), new Promise<null>((r) => (t = setTimeout(() => r(null), limitMs)))]);
        return item && item.say.trim() ? { ...item, id } : null;
      } catch {
        return null;
      } finally {
        if (t) clearTimeout(t);
      }
    }),
  );
  return got.filter((x): x is NewsItem => !!x);
}

/** The spoken briefing: the opener, then items in order while they fit in MAX_WORDS ("Nothing else is new." when
 *  only the time and weather had something). Also the items that made it (for the HUD panels). */
export function composeNews(items: NewsItem[], opener = OPENER, maxWords = MAX_WORDS): { say: string; items: NewsItem[] } {
  const parts = [opener];
  const used: NewsItem[] = [];
  let n = words(opener);
  for (const it of items) {
    const w = words(it.say);
    if (used.length && n + w > maxWords) continue;
    parts.push(it.say.trim());
    used.push(it);
    n += w;
  }
  if (!used.some((i) => i.id !== "time" && i.id !== "weather")) parts.push(NOTHING);
  return { say: parts.join(" ").replace(/\s+/g, " ").trim(), items: used };
}

/** The plan's interface: one spoken briefing from the sources. */
export async function whatsNew(ctx: { sources: NewsSources; limitMs?: number; opener?: string }): Promise<string> {
  return composeNews(await gatherNews(ctx.sources, ctx.limitMs), ctx.opener).say;
}

export interface ReleaseLike { version: string; date: string; title: string; highlights: string[] }

/** What changed in Omnex since `since` (an ISO date; empty = only the newest release). Newest first in `notes`. */
export function omnexChanges(notes: ReleaseLike[], since: string): NewsItem | null {
  const fresh = since ? notes.filter((n) => n.date > since) : notes.slice(0, 1);
  if (!fresh.length) return null;
  const top = fresh[0];
  const more = fresh.length > 1 ? ` and ${fresh.length - 1} earlier update${fresh.length > 2 ? "s" : ""}` : "";
  const name = top.version ? `Omnex ${top.version}, ${top.title}` : `New in Omnex: ${top.title}`;
  return { id: "omnex", say: `${name}${more}.`, lines: [top.version ? `Omnex ${top.version}: ${top.title}` : top.title, ...top.highlights.slice(0, 2).map((h) => cut(h))] };
}

export interface MessagesIn { unread: string[]; approvals: string[]; reports: string[]; downloads: string[] }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Messages and alerts: Inbox unread, approvals and reports from the 24/7 worker, downloads that finished. */
export function messagesItem(m: MessagesIn): NewsItem | null {
  const say: string[] = [];
  const lines: string[] = [];
  if (m.unread.length) say.push(`You have ${plural(m.unread.length, "unread message")}, the latest: ${cut(m.unread[0], 60)}.`), lines.push(`Inbox: ${m.unread.length} unread`);
  if (m.approvals.length) say.push(`${plural(m.approvals.length, "approval")} ${m.approvals.length === 1 ? "is" : "are"} waiting for you.`), lines.push(`Waiting for your OK: ${cut(m.approvals[0], 60)}`);
  if (m.reports.length) say.push(`The worker sent ${plural(m.reports.length, "report")}.`), lines.push(`Worker: ${cut(m.reports[0], 60)}`);
  if (m.downloads.length) say.push(`${m.downloads.length === 1 ? `${cut(m.downloads[0], 40)} finished downloading` : `${m.downloads.length} downloads finished`}.`), lines.push(`Downloaded: ${m.downloads.slice(0, 3).join(", ")}`);
  if (!say.length) return null;
  return { id: "messages", say: say.join(" "), lines };
}

/** The timers line from voice control ("No timers running." means nothing to say). */
export function remindersItem(status: string): NewsItem | null {
  const s = status.trim();
  if (!s || /\bno (timers|reminders)\b/i.test(s)) return null;
  return { id: "reminders", say: s, lines: [cut(s)] };
}
