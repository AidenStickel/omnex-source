// Camera files: names for clips, photos, scans and captions, what kind a file is, and how the list reads.
// Pure: tests/ui/camera.test.mjs. The Rust side (src-tauri/src/camera) checks every name again before writing.

export type CamKind = "clip" | "photo" | "scan" | "captions";

export interface CamFile {
  name: string;
  path: string;
  kind: CamKind;
  bytes: number;
  modified: number;
}

const EXT: Record<CamKind, string> = { clip: "webm", photo: "png", scan: "pdf", captions: "srt" };
const WORD: Record<CamKind, string> = { clip: "clip", photo: "photo", scan: "scan", captions: "clip" };

const two = (n: number) => String(n).padStart(2, "0");

/** "Omnex clip 2026-12-26 14-05-09.webm" (local time; no characters Windows refuses). */
export function fileName(kind: CamKind, at: Date, ext = EXT[kind]): string {
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`;
  return `Omnex ${WORD[kind]} ${day} ${time}.${ext}`;
}

/** The captions file that goes beside a clip: same name, .srt. */
export const captionsFor = (clip: string) => clip.replace(/\.[^.]+$/, "") + ".srt";

/** What a file is, from its extension; null for files that aren't Omnex camera files. */
export function kindOf(name: string): CamKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["webm", "mp4", "mkv"].includes(ext)) return "clip";
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) return "photo";
  if (ext === "pdf") return "scan";
  if (ext === "srt") return "captions";
  return null;
}

/** A safe file name: no folders, no characters Windows refuses, a known extension. */
export function safeName(name: string): boolean {
  return !!name && name.length <= 180 && !/[\\/:*?"<>|\u0000-\u001f]/.test(name) && !name.startsWith(".") && kindOf(name) !== null;
}

/** "12.4 MB", "830 KB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** Newest first; a clip's captions file is listed under the clip, not on its own. */
export function listing(files: CamFile[]): (CamFile & { captions?: string })[] {
  const names = new Set(files.map((f) => f.name));
  return files
    .filter((f) => !(f.kind === "captions" && [...names].some((n) => n !== f.name && captionsFor(n) === f.name)))
    .map((f) => (f.kind === "clip" && names.has(captionsFor(f.name)) ? { ...f, captions: captionsFor(f.name) } : f))
    .sort((a, b) => b.modified - a.modified);
}

/** Where recordings go when no folder was picked, as the page shows it. */
export const DEFAULT_FOLDER_LABEL = "Videos\\Omnex";
