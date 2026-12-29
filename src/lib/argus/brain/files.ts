// Argus brain part 2, Task 5: files with undo (plan 2026-12-29-argus-brain-part2.md). Move, rename and sort files
// ("put my screenshots in Pictures", "sort my downloads by date"), and delete to the Recycle Bin only (review focus 5;
// the ability asks for a spoken yes first). Each change keeps an undo: moved back, renamed back, or restored from the
// Recycle Bin ("undo that"). Rust (argus/files2.rs) does the disk work and refuses Windows and program folders,
// Omnex's data and drive roots, and never overwrites. Pure. Tests: tests/ui/brainFiles.test.mjs.
import type { AbilityResult, Args } from "./abilities.ts";

export interface Entry {
  name: string;
  dir: boolean;
  size: number;
  modified: number;
}
export interface Listing {
  folder: string;
  entries: Entry[];
}
export interface FilesDeps {
  list: (folder: string) => Promise<Listing>;
  move: (pairs: [string, string][]) => Promise<{ moved: { from: string; to: string }[]; error?: string }>;
  recycle: (paths: string[]) => Promise<{ recycled: string[] }>;
  restore: (paths: string[]) => Promise<void>;
}

export const MAX_FILES = 500;
const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const sep = (folder: string) => (folder.includes("/") && !folder.includes("\\") ? "/" : "\\");
export const join = (folder: string, ...parts: string[]) => [folder.replace(/[\\/]+$/, ""), ...parts].join(sep(folder));
const ext = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

/** Kinds for "sort by type" (folder names). */
const KINDS: [string, string[]][] = [
  ["Pictures", ["jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "svg", "tif", "tiff"]],
  ["Videos", ["mp4", "mkv", "mov", "avi", "webm", "wmv"]],
  ["Music", ["mp3", "wav", "flac", "m4a", "ogg", "aac"]],
  ["Documents", ["pdf", "doc", "docx", "txt", "md", "rtf", "odt", "xls", "xlsx", "csv", "ppt", "pptx"]],
  ["Archives", ["zip", "rar", "7z", "tar", "gz"]],
  ["Installers", ["exe", "msi", "msix", "appx"]],
  ["Code", ["js", "ts", "py", "rs", "json", "html", "css", "c", "cpp", "java", "cs"]],
];
export const kindOf = (name: string) => KINDS.find(([, e]) => e.includes(ext(name)))?.[0] ?? "Other";
const KIND_WORDS: Record<string, string> = { pictures: "Pictures", photos: "Pictures", images: "Pictures", screenshots: "screenshot", videos: "Videos", music: "Music", songs: "Music", documents: "Documents", pdfs: "pdf", installers: "Installers", archives: "Archives", zips: "zip" };

/** The files a spoken pattern means: "*.jpg", "pdfs", "pictures", "screenshots", "everything", or words in the name. */
export function pick(entries: Entry[], pattern: string): Entry[] {
  const p = pattern.trim().toLowerCase().replace(/^(?:all|my|the|every)\s+(?:of\s+)?(?:the\s+|my\s+)?/, "");
  const files = entries.filter((e) => !e.dir);
  if (!p || /^(?:everything|files|all files|all)$/.test(p)) return files.slice(0, MAX_FILES);
  const glob = p.match(/^\*\.([a-z0-9]+)$/) ?? p.match(/^\.?([a-z0-9]{2,5}) files$/);
  const kw = KIND_WORDS[p];
  const out = glob ? files.filter((e) => ext(e.name) === glob[1])
    : kw && KINDS.some(([k]) => k === kw) ? files.filter((e) => kindOf(e.name) === kw)
    : kw ? files.filter((e) => e.name.toLowerCase().includes(kw) || ext(e.name) === kw)
    : files.filter((e) => e.name.toLowerCase().includes(p.replace(/s$/, "")));
  return out.slice(0, MAX_FILES);
}

/** Sorting a folder: each file into a subfolder by month (2026-12), by kind (Pictures, Documents…) or by first letter. */
export function sortPlan(l: Listing, by: "date" | "type" | "name"): [string, string][] {
  const out: [string, string][] = [];
  for (const e of l.entries.filter((x) => !x.dir).slice(0, MAX_FILES)) {
    const d = new Date(e.modified || 0);
    const sub = by === "date" ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : by === "type" ? kindOf(e.name) : (e.name[0] ?? "#").toUpperCase().replace(/[^A-Z0-9]/, "#");
    out.push([join(l.folder, e.name), join(l.folder, sub, e.name)]);
  }
  return out;
}

const undoMoves = (d: FilesDeps, moved: { from: string; to: string }[]) => async () => void (await d.move(moved.map((m) => [m.to, m.from] as [string, string]).reverse()));
const count = (n: number, what = "file") => `${n} ${what}${n === 1 ? "" : "s"}`;

export function filesOps(d: FilesDeps) {
  const moveAll = async (pairs: [string, string][], did: string): Promise<AbilityResult> => {
    if (!pairs.length) return { ok: false, say: "No files matched." };
    const r = await d.move(pairs);
    const n = r.moved.length;
    return { ok: n > 0, say: `${did} ${count(n)}${r.error ? `, then stopped: ${r.error}` : ""}. Say "undo that" to put ${n === 1 ? "it" : "them"} back.`, spoken: `${did} ${count(n)}.`, undo: n ? undoMoves(d, r.moved) : undefined };
  };
  const fail = (e: unknown): AbilityResult => ({ ok: false, say: typeof e === "string" ? e : e instanceof Error ? e.message : String(e) });
  const wrap = (f: (a: Args) => Promise<AbilityResult>) => (a: Args) => f(a).catch(fail);

  return {
    list_folder: wrap(async (a) => {
      const l = await d.list(s(a, "folder") || "downloads");
      const files = l.entries.filter((e) => !e.dir);
      const kinds = new Map<string, number>();
      for (const f of files) kinds.set(kindOf(f.name), (kinds.get(kindOf(f.name)) ?? 0) + 1);
      const newest = [...files].sort((x, y) => y.modified - x.modified).slice(0, 8).map((f) => f.name);
      return { ok: true, say: `${l.folder}: ${count(files.length)}, ${count(l.entries.length - files.length, "folder")}. ${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")}. Newest: ${newest.join("; ") || "none"}.`, more: true };
    }),
    move_files: wrap(async (a) => {
      const l = await d.list(s(a, "from") || "downloads");
      const to = (await d.list(s(a, "to")).catch(() => null))?.folder ?? s(a, "to");
      return moveAll(pick(l.entries, s(a, "files")).map((e) => [join(l.folder, e.name), join(to, e.name)]), "Moved");
    }),
    rename_file: wrap(async (a) => {
      const l = await d.list(s(a, "folder") || "downloads");
      const hit = pick(l.entries, s(a, "name"));
      if (hit.length !== 1) return { ok: false, say: hit.length ? `${count(hit.length)} match "${s(a, "name")}": ${hit.slice(0, 5).map((e) => e.name).join("; ")}. Which one?` : `No file called "${s(a, "name")}" there.` };
      let next = s(a, "new_name").replace(/[\\/:*?"<>|]+/g, " ").trim();
      if (!next) return { ok: false, say: "What should it be called?" };
      if (!next.includes(".") && ext(hit[0].name)) next += `.${ext(hit[0].name)}`;
      return moveAll([[join(l.folder, hit[0].name), join(l.folder, next)]], "Renamed");
    }),
    sort_folder: wrap(async (a) => {
      const by = (["date", "type", "name"].includes(s(a, "by")) ? s(a, "by") : "date") as "date" | "type" | "name";
      return moveAll(sortPlan(await d.list(s(a, "folder") || "downloads"), by), `Sorted by ${by}:`);
    }),
    delete_files: wrap(async (a) => {
      const l = await d.list(s(a, "from") || "downloads");
      const paths = pick(l.entries, s(a, "files")).map((e) => join(l.folder, e.name));
      if (!paths.length) return { ok: false, say: "No files matched." };
      const r = await d.recycle(paths);
      const n = r.recycled.length;
      return { ok: true, say: `${count(n)} moved to the Recycle Bin. Say "undo that" to bring ${n === 1 ? "it" : "them"} back.`, spoken: `${count(n)} in the Recycle Bin.`, undo: async () => d.restore(r.recycled) };
    }),
  };
}

export const FILE_OPS = ["list_folder", "move_files", "rename_file", "sort_folder", "delete_files"] as const;
