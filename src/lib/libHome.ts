// Library hub (Pill Tabs phase 2, P2-D): the example's one search over projects, notes, documents, PDFs and the
// offline Library, its filter pills, the "Continue" cards and the soft table. Pure functions (tests import them).

export type LibKind = "project" | "note" | "doc" | "pdf" | "offline";
export type LibFilter = "all" | LibKind;

export const LIB_FILTERS: [LibFilter, string][] = [["all", "All"], ["project", "Projects"], ["note", "Notes"], ["doc", "Documents"], ["pdf", "PDFs"], ["offline", "Offline"]];
export const KIND_LABEL: Record<LibKind, string> = { project: "Project", note: "Note", doc: "Document", pdf: "PDF", offline: "Offline Library" };

export interface LibItem {
  kind: LibKind;
  id: string;
  name: string;
  /** The table's "Where" column. */
  where: string;
  /** Last change (ms); 0 when unknown. */
  at: number;
  /** A line of the content for the Continue card. */
  text: string;
  /** The Continue card's line under the name. */
  sub: string;
  /** 0-100 reading progress (PDFs), else null. */
  pct: number | null;
}

/** A PDF the reader opened, kept on this device (PdfReaderPage). */
export interface RecentPdf { path: string; name: string; page: number; pages: number; at: number }
export const PDF_RECENT_KEY = "omnex.pdf.recent";

type ProjectIn = { id: string; name: string; description: string; updatedAt: number; conversationCount: number; memoryCount: number };
type NoteIn = { id: string; title: string; body: string; items: { text: string }[]; device: string; updatedAt: number };
type DocIn = { id: string; title: string; format: string; updatedAt: number };
type ShelfIn = { folder: string; owned: { file: string; bytes: number }[] } | null;

export interface LibSources { projects?: ProjectIn[]; notes?: NoteIn[]; docs?: DocIn[]; pdfs?: RecentPdf[]; shelf?: ShelfIn; now?: number }

export function whenLabel(at: number, now = Date.now()): string {
  if (!at) return "—";
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const d = new Date(at);
  if (days < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function agoLabel(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return whenLabel(at, now).replace(/^(Yesterday)$/, "yesterday");
}

export const noteName = (n: Pick<NoteIn, "title" | "body" | "items">) => (n.title || n.body.split("\n")[0] || n.items[0]?.text || "Untitled").slice(0, 80);

/** "wikipedia_en_all_maxi_2026-10.zim" → "Wikipedia en all maxi". */
export function zimName(file: string): string {
  const parts = file.replace(/\.zim$/i, "").split("_").filter((p) => p && !/^\d{4}(-\d{2})?$/.test(p));
  const [first = file, ...rest] = parts;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
}

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, "") || path;

export function libItems(s: LibSources): LibItem[] {
  const now = s.now ?? Date.now();
  const out: LibItem[] = [];
  for (const p of s.projects ?? []) out.push({ kind: "project", id: p.id, name: p.name, where: `${p.conversationCount} chat${p.conversationCount === 1 ? "" : "s"} · ${p.memoryCount} memor${p.memoryCount === 1 ? "y" : "ies"}`, at: p.updatedAt, text: p.description, sub: `Project · ${p.conversationCount} chats`, pct: null });
  for (const n of s.notes ?? []) out.push({ kind: "note", id: n.id, name: noteName(n), where: n.device || "Notes", at: n.updatedAt, text: n.title ? n.body.split("\n").find((l) => l.trim()) ?? "" : n.body.split("\n").slice(1).join(" "), sub: `Note · edited ${agoLabel(n.updatedAt, now)}`, pct: null });
  for (const d of s.docs ?? []) out.push({ kind: "doc", id: d.id, name: d.title || "Untitled", where: d.format === "blocks" ? "Documents · blocks" : "Documents", at: d.updatedAt, text: "", sub: `Document · edited ${agoLabel(d.updatedAt, now)}`, pct: null });
  for (const f of s.pdfs ?? []) out.push({ kind: "pdf", id: f.path, name: f.name, where: folderOf(f.path), at: f.at, text: "", sub: `PDF · page ${f.page} of ${f.pages}`, pct: f.pages ? Math.round((f.page / f.pages) * 100) : null });
  for (const o of s.shelf?.owned ?? []) out.push({ kind: "offline", id: o.file, name: zimName(o.file), where: s.shelf?.folder ?? "", at: 0, text: "", sub: "Offline Library", pct: null });
  return out;
}

/** The table rows: one kind (or all), every search word in the name, place or text, newest first. */
export function libFilter(items: LibItem[], filter: LibFilter, query: string): LibItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .filter((i) => (filter === "all" || i.kind === filter) && words.every((w) => `${i.name} ${i.where} ${i.text} ${KIND_LABEL[i.kind]}`.toLowerCase().includes(w)))
    .sort((a, b) => b.at - a.at);
}

/** Up to three "Continue" cards: the newest note, PDF (or document) and project; empty kinds are filled by the newest others. */
export function continueCards(items: LibItem[]): LibItem[] {
  const newest = (k: LibKind) => items.filter((i) => i.kind === k && i.at).sort((a, b) => b.at - a.at)[0];
  const picks = [newest("note"), newest("pdf") ?? newest("doc"), newest("project")].filter((x): x is LibItem => !!x);
  for (const i of [...items].filter((i) => i.at).sort((a, b) => b.at - a.at)) {
    if (picks.length >= 3) break;
    if (!picks.includes(i)) picks.push(i);
  }
  return picks.slice(0, 3);
}

/** Remembers a PDF the reader opened (newest first, 8 kept). */
export function rememberPdf(list: RecentPdf[], f: RecentPdf): RecentPdf[] {
  return [f, ...list.filter((x) => x.path !== f.path)].slice(0, 8);
}

export function readRecentPdfs(store: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): RecentPdf[] {
  try {
    const v = JSON.parse(store?.getItem(PDF_RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.path === "string") : [];
  } catch {
    return [];
  }
}
