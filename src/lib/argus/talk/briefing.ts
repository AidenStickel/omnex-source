// Argus briefings (owner's answer 2, 2026-12-27): a morning briefing (the first time the owner is there after 5 am),
// an evening wrap-up (after 8 pm, or on "good night") and an on-demand "status report"; each can be turned off.
// A briefing is built from sources: time, weather, calendar, PC status, what Omnex and Argus did, downloads. Other
// parts plug in their own with registerBriefingSource (Guardian: PC health and security; Mind: calendar, inbox).
// Pure apart from the sources themselves: tests in tests/ui/argusTalk.test.mjs.

export type BriefKind = "morning" | "evening" | "status";

export interface BriefItem {
  /** Spoken: one or two short sentences. */
  say: string;
  /** Shown on the HUD panel: short lines ("72°F, clear"). */
  lines: string[];
}

export interface BriefCtx {
  kind: BriefKind;
  now: number;
}

export type BriefSource = (ctx: BriefCtx) => Promise<BriefItem | null> | BriefItem | null;

interface Entry { name: string; fn: BriefSource; order: number; kinds: BriefKind[] }
const sources: Entry[] = [];

/** Adds (or replaces, by name) a briefing source. Lower `order` comes first; `kinds` limits where it's used. */
export function registerBriefingSource(name: string, fn: BriefSource, opts: { order?: number; kinds?: BriefKind[] } = {}) {
  const i = sources.findIndex((s) => s.name === name);
  const e: Entry = { name, fn, order: opts.order ?? 50, kinds: opts.kinds ?? ["morning", "evening", "status"] };
  if (i >= 0) sources[i] = e;
  else sources.push(e);
  sources.sort((a, b) => a.order - b.order);
}

/** One source by name (the "what's new" briefing reuses the weather), or null. */
export const sourceOf = (name: string): BriefSource | null => sources.find((s) => s.name === name)?.fn ?? null;

export const briefingSources = (kind?: BriefKind) => sources.filter((s) => !kind || s.kinds.includes(kind)).map((s) => s.name);

/** Every source for the kind, each with a time limit; a slow or failing one is left out. */
export async function gatherBriefing(kind: BriefKind, now = Date.now(), limitMs = 2500): Promise<{ name: string; item: BriefItem }[]> {
  const list = sources.filter((s) => s.kinds.includes(kind));
  const ctx: BriefCtx = { kind, now };
  const res = await Promise.all(
    list.map(async (s) => {
      let t: ReturnType<typeof setTimeout> | undefined;
      try {
        const item = await Promise.race([Promise.resolve().then(() => s.fn(ctx)), new Promise<null>((r) => (t = setTimeout(() => r(null), limitMs)))]);
        return item && (item.say || item.lines.length) ? { name: s.name, item } : null;
      } catch {
        return null;
      } finally {
        if (t) clearTimeout(t);
      }
    }),
  );
  return res.filter((x): x is { name: string; item: BriefItem } => !!x);
}

export const TITLES: Record<BriefKind, string> = { morning: "Morning briefing", evening: "Evening wrap-up", status: "Status report" };

/** The spoken text and the panel for a briefing, after its opening line. */
export function composeBriefing(kind: BriefKind, opener: string, items: { name: string; item: BriefItem }[], empty: string): { say: string; title: string; lines: string[] } {
  const says = items.map((i) => i.item.say.trim()).filter(Boolean);
  const lines = items.flatMap((i) => i.item.lines.map((l) => l.trim()).filter(Boolean)).slice(0, 8);
  return { say: [opener, ...(says.length ? says : [empty])].join(" ").replace(/\s+/g, " ").trim(), title: TITLES[kind], lines };
}

const day = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "2026-12-27|m,e": which briefings were given today. */
export function doneToday(raw: string | undefined, now: number): { m: boolean; e: boolean } {
  const [d, what] = (raw ?? "").split("|");
  if (d !== day(now)) return { m: false, e: false };
  const w = (what ?? "").split(",");
  return { m: w.includes("m"), e: w.includes("e") };
}

export function markDone(raw: string | undefined, now: number, which: "m" | "e"): string {
  const t = doneToday(raw, now);
  const set = new Set([...(t.m ? ["m"] : []), ...(t.e ? ["e"] : []), which]);
  return `${day(now)}|${[...set].sort().join(",")}`;
}

/** The morning briefing is due: on, between 5 am and noon, not given today, and the owner just showed up or did
 *  something (camera presence or activity after being idle). */
export function morningDue(on: boolean, now: number, done: string | undefined, active: boolean): boolean {
  const h = new Date(now).getHours();
  return on && active && h >= 5 && h < 12 && !doneToday(done, now).m;
}

/** The evening wrap-up is due by itself: on, 8 pm to midnight, the owner there, not given today. */
export function eveningDue(on: boolean, now: number, done: string | undefined, active: boolean): boolean {
  const h = new Date(now).getHours();
  return on && active && h >= 20 && !doneToday(done, now).e;
}

// ---------- built-in items (pure; sources.ts fetches the data) ----------

/** "It's 7:05 AM on Saturday, December 27." */
export function timeItem(now: number): BriefItem {
  const d = new Date(now);
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  return { say: `It's ${t} on ${day}.`, lines: [`${t} · ${day}`] };
}

export interface PcStatus { cpu: number; memUsedGb: number; memTotalGb: number; gpu: string | null; disks: { name: string; freeGb: number; totalGb: number }[]; tempC: number | null }

/** The PC in one sentence: healthy, or what needs a look (hot, memory nearly full, a disk nearly full). */
export function pcItem(s: PcStatus): BriefItem {
  const issues: string[] = [];
  if (s.tempC !== null && s.tempC >= 85) issues.push(`it's running hot at ${Math.round(s.tempC)} degrees`);
  if (s.memTotalGb > 0 && s.memUsedGb / s.memTotalGb >= 0.9) issues.push(`memory is ${Math.round((s.memUsedGb / s.memTotalGb) * 100)} percent full`);
  const low = s.disks.filter((d) => d.totalGb > 0 && d.freeGb / d.totalGb < 0.1).map((d) => d.name);
  if (low.length) issues.push(`low space on ${low.join(" and ")}`);
  const line = `CPU ${Math.round(s.cpu)}% · RAM ${s.memUsedGb.toFixed(1)}/${Math.round(s.memTotalGb)} GB${s.gpu ? ` · GPU ${s.gpu}` : ""}${s.tempC !== null ? ` · ${Math.round(s.tempC)}°C` : ""}`;
  return { say: issues.length ? `Your PC needs a look: ${issues.join(", ")}.` : "Your PC is healthy.", lines: [line] };
}
