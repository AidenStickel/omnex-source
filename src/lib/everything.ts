// N195: Search everything you own. Plain helpers for the search panel and the command palette
// (no React, so node --test can check them).

export type EverythingKind = "chat" | "note" | "file" | "document" | "learned" | "doc" | "library";

export interface EverythingHit {
  id: number;
  kind: EverythingKind;
  title: string;
  /** Matched words sit between « and ». */
  snippet: string;
  refId: string;
  openId: string | null;
  at: number;
  score: number;
  matchedBy: "keyword" | "meaning" | "both";
}

export interface EverythingResult { hits: EverythingHit[]; meaningNote: string | null; tookMs: number; passages: number }

export interface EverythingStatus {
  passages: number;
  vectors: number;
  model: string;
  meaning: boolean;
  embedUrl: string;
  paused: boolean;
  skip: string;
  alwaysSkipped: string[];
  activity: { running: boolean; lastRunAt: number | null; note: string | null; lastReport: { added: number; removed: number; stopped: boolean; more: boolean } | null };
  indexPath: string;
}

/** Same order as KINDS in everything.rs. */
export const KIND_LABELS: Record<EverythingKind, string> = {
  chat: "Chat",
  note: "Note",
  file: "File",
  document: "Project document",
  learned: "Learned page",
  doc: "Document",
  library: "Library",
};

export const KIND_ORDER = Object.keys(KIND_LABELS) as EverythingKind[];

export function kindLabel(kind: string): string {
  return (KIND_LABELS as Record<string, string>)[kind] ?? "Item";
}

/** Searching starts at two letters (the backend says the same). */
export function canSearch(q: string): boolean {
  return q.trim().length >= 2;
}

/** Splits a snippet into plain and matched pieces (« » mark the matched words). */
export function snippetParts(snippet: string): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  const re = /«([^»]*)»/g;
  let last = 0;
  for (let m = re.exec(snippet); m; m = re.exec(snippet)) {
    if (m.index > last) out.push({ text: snippet.slice(last, m.index), hit: false });
    out.push({ text: m[1], hit: true });
    last = m.index + m[0].length;
  }
  if (last < snippet.length) out.push({ text: snippet.slice(last), hit: false });
  return out.filter((p) => p.text.length > 0);
}

/** Where a hit opens: the page, and the chat to open there (chats and attached files). */
export function openTarget(hit: Pick<EverythingHit, "kind" | "openId">): { page: string; conversationId: string | null } {
  switch (hit.kind) {
    case "chat":
    case "file":
      return { page: "chat", conversationId: hit.openId };
    case "note":
      return { page: "notes", conversationId: null };
    case "doc":
      return { page: "documents", conversationId: null };
    case "library":
      return { page: "library", conversationId: null };
    default:
      return { page: "projects", conversationId: null };
  }
}

/** "1,234 passages · meaning search on (nomic-embed-text, 1,200 ready) · paused for Game mode" */
export function statusLine(s: EverythingStatus): string {
  const n = (x: number) => x.toLocaleString("en-US");
  const parts = [`${n(s.passages)} passage${s.passages === 1 ? "" : "s"} indexed`];
  parts.push(s.meaning ? `meaning search on (${s.model}, ${n(s.vectors)} ready)` : "meaning search off");
  if (s.activity.running) parts.push("updating now");
  if (s.activity.note) parts.push(s.activity.note.replace(/\.$/, ""));
  return parts.join(" · ");
}

// The command palette's "Search everything for …" hands its words to the History page this way
// (and fires EVERYTHING_QUERY for a History page that is already open).
export const EVERYTHING_QUERY = "omnex:everything-query";
let pending: string | null = null;
export function setPendingEverything(q: string) {
  pending = q;
}
/** The words waiting for the search panel (once), or null. */
export function takePendingEverything(): string | null {
  const q = pending;
  pending = null;
  return q;
}
