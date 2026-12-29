// More HUD panels beside Argus (owner, 2026-12-28: "more panels to pop up, and him narrate and tell you the panels and
// what's in them"): Reminders & timers, Messages & reports, What's new in Omnex, PC details, Music+, Camera view and
// Answers & lookups. Each has an on/off setting (all on by default). Narration is highlights only: one short line per
// panel, and only what matters ("Graphics memory is 94% full. The Clash is playing. Nothing new while you were away.").
// Pure: the panel models and the narration lines (tests/ui/morePanels.test.mjs); morePanelsRun.ts gathers the data.
import type { Panel } from "./hud";
import type { CardRow, Meter } from "./cardModel";

export type MoreId = "reminders" | "messages" | "omnex" | "pc" | "music" | "camera" | "answers";
export const MORE_IDS: MoreId[] = ["reminders", "messages", "omnex", "pc", "music", "camera", "answers"];
export const MORE_TITLES: Record<MoreId, string> = { reminders: "Reminders & timers", messages: "Messages & reports", omnex: "What's new in Omnex", pc: "PC details", music: "Music+", camera: "Camera view", answers: "Answers & lookups" };
/** The panels turned off (comma list, this PC only); none = all on. */
export const PANELS_OFF_KEY = "device.argus.panelsOff";

export const parseOff = (raw: string | undefined): Set<MoreId> => new Set((raw ?? "").split(",").map((s) => s.trim()).filter((s): s is MoreId => (MORE_IDS as string[]).includes(s)));
export const encodeOff = (off: Set<MoreId>) => MORE_IDS.filter((id) => off.has(id)).join(",");

const cut = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const pid = (id: MoreId) => `more-${id}`;
const mins = (ms: number) => Math.max(1, Math.round(ms / 60000));
const span = (ms: number) => (ms < 3_600_000 ? `${mins(ms)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60000)} min`);

export interface RemindersIn { items: { label: string; endsAt: number; reminder: boolean }[]; routine: string[] }

export function remindersPanel(r: RemindersIn, now: number): Panel | null {
  const items = [...r.items].filter((t) => t.endsAt > now).sort((a, b) => a.endsAt - b.endsAt);
  if (!items.length && !r.routine.length) return null;
  const rows: CardRow[] = [...items.slice(0, 5).map((t) => ({ text: `${t.reminder ? "Reminder" : "Timer"}: ${cut(t.label, 50)} · in ${span(t.endsAt - now)}` })), ...r.routine.slice(0, 3).map((x) => ({ text: `Today: ${cut(x, 60)}` }))];
  return { id: pid("reminders"), title: MORE_TITLES.reminders, lines: [], kind: "text", rows, ttlMs: 25_000 };
}

export function remindersHighlight(r: RemindersIn, now: number): string | null {
  const next = [...r.items].filter((t) => t.endsAt > now).sort((a, b) => a.endsAt - b.endsAt)[0];
  if (!next) return null;
  return next.reminder ? `Your next reminder, ${cut(next.label, 40)}, is in ${span(next.endsAt - now).replace("min", "minutes")}.` : `Your ${cut(next.label, 30)} has ${span(next.endsAt - now).replace("min", "minutes")} left.`;
}

export interface MessagesIn { unread: string[]; approvals: string[]; reports: string[]; downloads: string[] }

export function messagesPanel(m: MessagesIn): Panel | null {
  const rows: CardRow[] = [
    ...m.unread.slice(0, 3).map((t) => ({ text: `Inbox: ${cut(t, 60)}`, open: "home" })),
    ...m.approvals.slice(0, 2).map((t) => ({ text: `Waiting for your OK: ${cut(t, 50)}`, open: "autonomy", level: "warn" as const })),
    ...m.reports.slice(0, 2).map((t) => ({ text: `Worker: ${cut(t, 60)}`, open: "autonomy" })),
    ...m.downloads.slice(0, 2).map((t) => ({ text: `Downloaded: ${cut(t, 56)}`, open: "downloads" })),
  ];
  if (!rows.length) return null;
  const sub = [m.unread.length && `${m.unread.length} unread`, m.approvals.length && `${m.approvals.length} waiting`, m.reports.length && `${m.reports.length} reports`].filter(Boolean).join(" · ");
  return { id: pid("messages"), title: MORE_TITLES.messages, lines: [], kind: "text", sub: sub || undefined, rows, ttlMs: 25_000 };
}

export function messagesHighlight(m: MessagesIn): string | null {
  if (m.approvals.length) return `${m.approvals.length} ${m.approvals.length === 1 ? "thing needs" : "things need"} your OK.`;
  if (m.unread.length) return `${m.unread.length} unread ${m.unread.length === 1 ? "message" : "messages"}.`;
  if (m.downloads.length) return m.downloads.length === 1 ? `${cut(m.downloads[0], 40)} finished downloading.` : `${m.downloads.length} downloads finished.`;
  return null;
}

export interface ReleaseIn { version: string; title: string; highlights: string[]; date?: string }

export function omnexPanel(notes: ReleaseIn[]): Panel | null {
  const top = notes[0];
  if (!top) return null;
  return { id: pid("omnex"), title: MORE_TITLES.omnex, lines: [], kind: "text", big: top.version ? `Omnex ${top.version}` : top.title, sub: top.version ? top.title : (top.date ?? ""), rows: top.highlights.slice(0, 3).map((h) => ({ text: cut(h, 88), open: "whatsnew" })), ttlMs: 25_000 };
}

export const omnexHighlight = (notes: ReleaseIn[]): string | null => (notes[0] ? (notes[0].version ? `Omnex ${notes[0].version}, ${notes[0].title}, is new.` : `New in Omnex: ${notes[0].title}.`) : null);

export interface PcIn {
  cpu: number | null;
  cpuC: number | null;
  ramUsedMb: number;
  ramTotalMb: number;
  gpu: { name: string; usedMb: number | null; totalMb: number | null; heatC: number | null; load: number | null } | null;
  top: { name: string; what: string }[];
  uptimeSecs: number | null;
  netMbps: number | null;
}

const pct = (a: number | null, b: number | null) => (a !== null && b ? Math.round((a / b) * 100) : null);

export function pcPanel(p: PcIn): Panel {
  const vram = pct(p.gpu?.usedMb ?? null, p.gpu?.totalMb ?? null);
  const ram = pct(p.ramUsedMb, p.ramTotalMb);
  const meters: Meter[] = [
    { label: "CPU", pct: p.cpu === null ? null : Math.round(p.cpu), value: `${p.cpu === null ? "–" : `${Math.round(p.cpu)}%`}${p.cpuC !== null ? ` · ${Math.round(p.cpuC)}°C` : ""}`, warn: (p.cpu ?? 0) >= 90 || (p.cpuC ?? 0) >= 90 },
    { label: "Memory", pct: ram, value: `${(p.ramUsedMb / 1024).toFixed(1)} / ${(p.ramTotalMb / 1024).toFixed(0)} GB`, warn: (ram ?? 0) >= 90 },
  ];
  if (p.gpu) meters.push({ label: "Graphics memory", pct: vram, value: `${vram === null ? "–" : `${vram}%`}${p.gpu.heatC !== null ? ` · ${Math.round(p.gpu.heatC)}°C` : ""}`, warn: (vram ?? 0) >= 90 || (p.gpu.heatC ?? 0) >= 85 });
  const status = [p.uptimeSecs !== null ? `Up ${span(p.uptimeSecs * 1000)}` : "", p.netMbps ? `Network ${p.netMbps.toFixed(1)} MB/s` : ""].filter(Boolean).join(" · ");
  return { id: pid("pc"), title: MORE_TITLES.pc, lines: [], kind: "system", meters, rows: p.top.slice(0, 4).map((t) => ({ text: `${cut(t.name, 28)} · ${t.what}` })), status: status || undefined, ttlMs: 25_000 };
}

/** Only what matters: a full or hot part (worst first), else nothing. */
export function pcHighlight(p: PcIn): string | null {
  const vram = pct(p.gpu?.usedMb ?? null, p.gpu?.totalMb ?? null);
  if (vram !== null && vram >= 90) return `Graphics memory is ${vram}% full.`;
  if ((p.gpu?.heatC ?? 0) >= 85) return `The graphics card is at ${Math.round(p.gpu!.heatC!)} degrees.`;
  if ((p.cpuC ?? 0) >= 90) return `The processor is at ${Math.round(p.cpuC!)} degrees.`;
  const ram = pct(p.ramUsedMb, p.ramTotalMb);
  if (ram !== null && ram >= 90) return `Memory is ${ram}% full.`;
  if ((p.cpu ?? 0) >= 90) return `The processor is at ${Math.round(p.cpu!)}%.`;
  return null;
}

export interface MusicIn { title: string; artist: string; art?: string; lyric?: string; next?: string[]; playing: boolean }

export function musicPanel(m: MusicIn | null): Panel | null {
  if (!m?.title) return null;
  const rows: CardRow[] = [...(m.lyric ? [{ text: `♪ ${cut(m.lyric, 80)}` }] : []), ...(m.next ?? []).slice(0, 3).map((t, i) => ({ text: `${i ? "Then" : "Up next"}: ${cut(t, 60)}` }))];
  return { id: pid("music"), title: MORE_TITLES.music, lines: [], kind: "nowPlaying", big: cut(m.title, 48), sub: m.artist || undefined, rows, ...(m.art ? { art: m.art } : {}), ttlMs: 20_000 };
}

export const musicHighlight = (m: MusicIn | null): string | null => (m?.title && m.playing ? (m.artist ? `${cut(m.artist, 40)} is playing.` : `“${cut(m.title, 40)}” is playing.`) : null);

export function cameraPanel(art: string | null, on: boolean): Panel | null {
  if (!on) return null;
  return { id: pid("camera"), title: MORE_TITLES.camera, lines: art ? [] : ["The camera is on."], kind: "text", ...(art ? { art } : {}), ttlMs: 20_000 };
}

const FACT = /(\d[\d,.]*\s?(?:%|percent|°[cf]?|degrees|km|miles|mi|kg|lbs?|pounds|meters|m|feet|ft|hours?|minutes?|seconds?|years?|days?|dollars|\$|gb|mb|people|million|billion)?)/i;

/** The key facts in an answer: list items, else sentences with numbers (at most 4). Null when there are none. */
export function answerFacts(answer: string): string[] {
  const list = answer.split(/\n+/).map((l) => l.trim()).filter((l) => /^(\d+[.)]|[-*•])\s+/.test(l)).map((l) => l.replace(/^(\d+[.)]|[-*•])\s+/, ""));
  if (list.length >= 2) return list.slice(0, 4).map((l) => cut(l, 80));
  return (answer.match(/[^.!?]+[.!?]?/g) ?? []).map((s) => s.trim()).filter((s) => /\d/.test(s) && FACT.test(s)).slice(0, 4).map((s) => cut(s, 80));
}

export function answersPanel(question: string, answer: string): Panel | null {
  const facts = answerFacts(answer);
  if (!facts.length) return null;
  return { id: pid("answers"), title: MORE_TITLES.answers, lines: [], kind: "answer", sub: cut(question, 60), rows: facts.map((text) => ({ text })), ttlMs: 25_000 };
}

/** Highlights only: the lines that have something, at most `max`, joined. "Nothing new while you were away." when
 *  `away` is 0 and nothing else spoke. */
export function narration(lines: (string | null | undefined)[], opts: { max?: number; away?: number } = {}): string {
  const said = lines.filter((l): l is string => !!l && !!l.trim()).slice(0, opts.max ?? 3);
  if (opts.away === 0) said.push("Nothing new while you were away.");
  return said.join(" ");
}
