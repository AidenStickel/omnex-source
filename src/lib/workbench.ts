// 5.7 AI Chat workbench (toolbar panels): typed wrappers for src-tauri/src/workbench.rs.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { lineDiff as sharedLineDiff } from "./lineDiff";

export type PanelId = "details" | "terminal" | "changes" | "browser" | "files";

export interface ChangeRow { id: string; at: number; source: string; conversationId: string | null; path: string; isNew: boolean; bytes: number; revertable: boolean; state: "same" | "edited" | "missing" }
export interface ChangeDiff { path: string; before: string | null; beforeKept: boolean; after: string | null; exists: boolean; binary: boolean }
export interface ChatFile { name: string; path: string; kind: string; bytes: number }
export interface FolderEntry { path: string; directory: boolean; bytes: number }
export type Preview = { kind: "text"; text: string } | { kind: "image"; src: string } | { kind: "large" | "binary"; bytes: number };

export const workbench = {
  folder: (projectId: string) => invoke<string | null>("workbench_folder_get", { projectId }),
  pickFolder: (projectId: string) => invoke<string | null>("workbench_folder_pick", { projectId }),
  clearFolder: (projectId: string) => invoke<void>("workbench_folder_clear", { projectId }),
  termOpen: (cwd: string | null, cols: number, rows: number) => invoke<{ id: string; cwd: string; shell: string }>("term_open", { cwd, cols, rows }),
  termWrite: (id: string, data: string) => invoke<void>("term_write", { id, data }),
  termResize: (id: string, cols: number, rows: number) => invoke<void>("term_resize", { id, cols, rows }),
  termClose: (id: string) => invoke<void>("term_close", { id }),
  onTermData: (f: (e: { id: string; data: string }) => void) => listen<{ id: string; data: string }>("omnex://term", (e) => f(e.payload)),
  onTermExit: (f: (e: { id: string }) => void) => listen<{ id: string }>("omnex://term-exit", (e) => f(e.payload)),
  changes: (conversationId: string | null, projectId: string | null) => invoke<ChangeRow[]>("changes_list", { conversationId, projectId }),
  diff: (id: string) => invoke<ChangeDiff>("changes_diff", { id }),
  revert: (id: string) => invoke<void>("changes_revert", { id }),
  gitView: (folder: string, view: "status" | "diff") => invoke<{ success: boolean; stdout: string; stderr: string }>("studio_git", { folder, view }),
  chatFiles: (conversationId: string) => invoke<ChatFile[]>("files_for_chat", { conversationId }),
  folderFiles: (folder: string, relative: string) => invoke<FolderEntry[]>("studio_files", { folder, relative }),
  open: (path: string, reveal = false) => invoke<void>("file_open", { path, reveal }),
  preview: (path: string) => invoke<Preview>("file_preview", { path }),
  browserShow: (url: string | null, r: { x: number; y: number; w: number; h: number }) => invoke<{ url: string }>("browser_show", { url, ...r }),
  browserHide: () => invoke<void>("browser_hide"),
  browserNav: (action: "go" | "back" | "forward" | "reload" | "external", url?: string) => invoke<{ url: string }>("browser_nav", { action, url: url ?? null }),
  onBrowserUrl: (f: (url: string) => void) => listen<{ url: string }>("omnex://browser", (e) => f(e.payload.url)),
};

// Which panel each chat had open (remembered per chat; "new" = a chat not saved yet).
const PANELS_KEY = "omnex.chatPanels";
/** `dflt`: the panel of a chat with no remembered choice (Clean Slate opens none, like its example). */
export function panelFor(convId: string | null, dflt: PanelId | null = "details"): PanelId | null {
  try {
    const m = JSON.parse(localStorage.getItem(PANELS_KEY) ?? "{}") as Record<string, PanelId | null>;
    const v = m[convId ?? "new"];
    return v === undefined ? (localStorage.getItem("omnex.chatPanel") === "0" ? null : dflt) : v;
  } catch {
    return dflt;
  }
}
export function rememberPanel(convId: string | null, panel: PanelId | null) {
  try {
    const m = JSON.parse(localStorage.getItem(PANELS_KEY) ?? "{}") as Record<string, PanelId | null>;
    m[convId ?? "new"] = panel;
    const keys = Object.keys(m);
    if (keys.length > 300) delete m[keys[0]];
    localStorage.setItem(PANELS_KEY, JSON.stringify(m));
  } catch {
    /* storage unavailable */
  }
}

/** Line diff for the Changes panel. 5.12: the shared one in lib/lineDiff (it trims the common start and
 * end first, so one changed line in a big file shows as one line); only a huge changed middle falls
 * back to "all removed / all added". */
export type DiffLine = { t: " " | "+" | "-"; s: string };
export function lineDiff(a: string, b: string): DiffLine[] {
  const r = sharedLineDiff(a, b);
  if (!r) return [...a.split("\n").map((s) => ({ t: "-" as const, s })), ...b.split("\n").map((s) => ({ t: "+" as const, s }))];
  return r.map((l): DiffLine => ({ t: l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ", s: l.text }));
}
/** Keeps changed lines plus 3 lines of context, collapsing the rest. */
export function hunks(lines: DiffLine[], ctx = 3): (DiffLine | { gap: number })[] {
  const keep = lines.map((l) => l.t !== " ");
  const show = lines.map((_, k) => keep.slice(Math.max(0, k - ctx), k + ctx + 1).some(Boolean));
  const out: (DiffLine | { gap: number })[] = [];
  let gap = 0;
  lines.forEach((l, k) => {
    if (show[k]) { if (gap) { out.push({ gap }); gap = 0; } out.push(l); } else gap++;
  });
  if (gap) out.push({ gap });
  return out;
}
