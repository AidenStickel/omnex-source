// "What's new" in the app (Fast Brain step 1, Task 0): the real sources for whatsNew.ts, spoken in the main voice
// sentence by sentence (made ahead) and shown on Argus's HUD. Lazy: loaded on the first "what's new".
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { auto } from "../../auto/api";
import type { DlSnapshot } from "../../downloads";
import { notifications } from "../../notify";
import type { RunCtx, RunResult } from "../registry";
import { composeNews, gatherNews, messagesItem, omnexChanges, remindersItem, type MessagesIn, type NewsItem, type NewsSources } from "./whatsNew";

/** When "what's new" was last asked (ms): Omnex changes, reports and downloads after it count as new. */
export const NEWS_SEEN_KEY = "device.argus.newsSeenAt";

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function talkState() {
  return (await import("../../argus/talk/state")).talk;
}

function sources(ctx: RunCtx, seenAt: number): NewsSources {
  return {
    time: async () => {
      const { timeItem } = await import("../../argus/talk/briefing");
      return { id: "time", ...timeItem(Date.now()) };
    },
    weather: async () => {
      const talk = await talkState();
      if (!talk.argus) return null;
      const [{ installSources }, { sourceOf }] = await Promise.all([import("../../argus/talk/sources"), import("../../argus/talk/briefing")]);
      installSources();
      const r = await sourceOf("weather")?.({ kind: "status", now: Date.now() });
      return r ? { id: "weather", ...r } : null;
    },
    reminders: () => remindersItem(ctx.timers.status()),
    away: async () => {
      const m = await import("../../companion/ops1bMore");
      const body = (await m.whileAwayItemsNow()).text.replace(/^While you were away:\s*/i, "").trim();
      if (!body || /^Nothing much happened/i.test(body)) return null;
      const two = (body.match(/[^.!?]+[.!?]+/g) ?? [body]).slice(0, 2).join(" ").trim();
      return { id: "away", say: `While you were away: ${two}`, lines: [two.length > 80 ? `${two.slice(0, 79)}…` : two] };
    },
    omnex: async () => omnexChanges(await (await import("../../newsNotes")).loadNotes(), seenAt ? isoDay(seenAt) : ""),
    messages: async () => messagesItem(await messagesNow(seenAt)),
  };
}

/** Inbox unread, approvals waiting, the worker's reports and finished downloads after `seenAt` (ms). Also for the
 *  Messages & reports panel (argus/talk/morePanelsRun.ts). */
export async function messagesNow(seenAt: number): Promise<MessagesIn> {
  const [list, ov, dl] = await Promise.all([notifications.list(50).catch(() => []), auto.overview().catch(() => null), invoke<DlSnapshot>("downloads_list").catch(() => null)]);
  const after = (iso: string) => Date.parse(iso) > seenAt;
  return {
    unread: list.filter((n) => !n.read).map((n) => n.title),
    approvals: (ov?.approvals ?? []).filter((a) => !a.answer).map((a) => a.title),
    reports: (ov?.reports ?? []).filter((r) => r.kind !== "approval" && after(r.at)).map((r) => r.title),
    downloads: (dl?.history ?? []).filter((j) => j.state === "done" && (j.endedAt ?? 0) > seenAt).map((j) => j.name),
  };
}

/** The briefing's items, also for the HUD panels (Task 9). Marks now as seen. */
export async function newsNow(ctx: RunCtx): Promise<{ say: string; items: NewsItem[] }> {
  const raw: Record<string, string> = await api.settingsAll().catch(() => ({}));
  const seenAt = Number(raw[NEWS_SEEN_KEY]) || 0;
  const r = composeNews(await gatherNews(sources(ctx, seenAt)));
  void api.settingsSet(NEWS_SEEN_KEY, String(Date.now())).catch(() => {});
  return r;
}

/** "What's new": spoken sentence by sentence in the main voice, with the matching HUD panels beside Argus and their
 *  highlights the briefing doesn't already say (a full graphics card, the song playing). */
export async function runWhatsNew(ctx: RunCtx): Promise<RunResult> {
  // The panels start with the briefing; their highlights join it only if they're ready in time (never a wait).
  const panels = import("../../argus/talk/morePanelsRun").then((m) => m.showMany(["reminders", "messages", "omnex", "pc", "music"])).catch(() => [] as (string | null)[]);
  const r = await newsNow(ctx);
  void import("./newsPanels").then((m) => m.showNews(r.items)).catch(() => {});
  const more = await Promise.race([panels, new Promise<(string | null)[]>((ok) => setTimeout(() => ok([]), 300))]);
  const { narration } = await import("../../argus/talk/morePanels");
  const say = `${r.say} ${narration(more.slice(-2))}`.trim();
  const { speakText } = await import("../../argus/talk/talkAnswer");
  void speakText(say).catch(() => {});
  return { say, quiet: true };
}
