// Settings → Backup (owner, 2026-12-27): what the Backup button copies, built from the checkboxes and the
// folders Rust found (src-tauri/src/fullbackup). Pure, so tests/ui/backupPlan.test.mjs can check it.
// The restore steps match docs/Omnex_Backup_and_New_PC_Guide.pdf.

/** The folders Rust found on this computer (fullbackup_roots). A missing optional folder is null. */
export interface Roots {
  version: string;
  platform: string;
  dataDir: string;
  webviewDir: string | null;
  home: string;
  desktop: string | null;
  startMenu: string | null;
  omnexWork: string | null;
  apps: string | null;
  voiceData: string | null;
  ollamaModels: string | null;
  lmStudioModels: string | null;
  repoDir: string | null;
  selfhostDb: string | null;
  selfhostFiles: string | null;
  /** The normal wallpaper the watcher puts back (from wallpaper-normal.json). */
  normalWallpaper: string | null;
}

export type ItemId =
  | "omnexData"
  | "voiceLab"
  | "apps"
  | "hologram"
  | "omnexStuff"
  | "claudeMemory"
  | "ollamaModels"
  | "lmStudioModels"
  | "source"
  | "syncServer";

export interface ItemDef {
  id: ItemId;
  label: string;
  detail: string;
  defaultOn: boolean;
  /** Shown in amber under the checkbox. */
  warn?: string;
}

export const ITEMS: ItemDef[] = [
  { id: "omnexData", label: "Omnex data", detail: "Chats, settings, Argus's memory and learning, voice brain, guardian, library, skills, and the voice recordings Argus learns from. Databases are copied as safe snapshots while Omnex runs.", defaultOn: true },
  { id: "voiceLab", label: "Voice lab, speech tools and models", detail: "G:\\OmnexWork\\voicelab (voices, reference clips, voice cache, the Orpheus server), the whisper, sherpa and llama.cpp tools, the speech models, Voice Studio projects, the Python the voice lab uses, and the local AI test. Skips node_modules, logs and temp files.", defaultOn: true },
  { id: "apps", label: "G:\\Apps", detail: "Ollama with the fast launcher, the natural voice models and the camera models.", defaultOn: true },
  { id: "hologram", label: "Wallpaper, hologram and startup shortcuts", detail: "The wallpaper watcher script, the wallpapers, wallpaper-normal.json and the normal wallpaper it puts back, and the \"Omnex wallpaper watcher\" and \"Ollama (fast AI)\" shortcuts.", defaultOn: true },
  { id: "omnexStuff", label: "Omnex Stuff folder", detail: "Every Omnex PDF guide on the Desktop.", defaultOn: true },
  { id: "claudeMemory", label: "Claude Code memory", detail: "What Claude Code remembers about this project, and your global CLAUDE.md.", defaultOn: true },
  { id: "ollamaModels", label: "Ollama AI models", detail: "Every model Ollama downloaded. Big. You can download them again instead.", defaultOn: false },
  { id: "lmStudioModels", label: "LM Studio AI models", detail: "Every model LM Studio downloaded. Big. You can download them again instead.", defaultOn: false },
  { id: "source", label: "Source code (what git doesn't have)", detail: "A git bundle of every branch (including commits not pushed), your uncommitted changes as a patch, untracked files, and the private local folders. Skips target, node_modules, dist and worktrees. Pushing to GitHub and cloning is still the main way.", defaultOn: false },
  { id: "syncServer", label: "Sync server database dump", detail: "A read-only database dump of the self-hosted sync server (docker exec supabase-db pg_dumpall), plus its newest nightly backup. Needs Docker running. Docker's own files are never touched.", defaultOn: false, warn: "The dump holds everything on the server, including account sign-in data. Keep the drive safe." },
];

export type Choices = Record<ItemId, boolean>;

export function defaultChoices(): Choices {
  return Object.fromEntries(ITEMS.map((i) => [i.id, i.defaultOn])) as Choices;
}

/** Saved choices on top of the defaults (unknown keys and bad values are ignored). */
export function decodeChoices(raw: unknown): Choices {
  const c = defaultChoices();
  if (raw && typeof raw === "object") {
    for (const i of ITEMS) {
      const v = (raw as Record<string, unknown>)[i.id];
      if (typeof v === "boolean") c[i.id] = v;
    }
  }
  return c;
}

/** One step for Rust: copy a folder or file ("tree"), dump the sync server ("pgdump"), or save git ("git"). */
export interface Job {
  item: ItemId;
  kind: "tree" | "pgdump" | "git";
  src: string;
  /** Where it goes inside the backup folder (forward slashes, no drive, no ..). */
  dest: string;
  exclude: string[];
  bytes: number;
}

/** Never copied, whatever is ticked: enforced again in Rust (copy.rs is_secret). */
export const NEVER = [
  { what: "The update signing key (%USERPROFILE%\\.tauri\\omnex.key)", why: "Copy it by hand; anyone with it can sign Omnex updates." },
  { what: "selfhost\\CONNECT.txt and every .env file", why: "They hold the sync server's address, keys and passwords. Copy them by hand." },
  { what: "Private keys (*.key, key.pem, id_ed25519, id_rsa) and credentials.json", why: "Secrets. Omnex makes a new phone link key on the new PC." },
  { what: "Browser sign-ins, cookies and caches in Omnex's web view", why: "Only its Local Storage and IndexedDB are copied." },
];

/** Folders under G:\OmnexWork in the voice lab item: the lab, tools, speech models, Voice Studio projects, the Python
 *  the lab's venvs point at (uv-python), the wake-word venv and the local AI test harness. */
export const LAB_FOLDERS = ["voicelab", "tools", "models", "voice-projects", "uv-python", "venv-wake", "scratch/bench"];
/** Skipped inside the voice lab and tools: rebuildable or temporary. */
export const LAB_EXCLUDE = ["node_modules", "logs", "tmp", "__pycache__", "*.log", "*.tmp"];
/** Skipped from the source code: build output and worktrees (git has the rest). */
export const SOURCE_EXCLUDE = ["node_modules", "target", "dist", ".claude/worktrees", "builds", "src-tauri/target"];
/** Skipped from the Omnex data folder: the phone link's key pair (Omnex makes a new one; the phone pairs again). */
export const DATA_EXCLUDE = ["mobile-link", "*.tmp"];
/** Estimated size of a sync server dump before it runs (the real size shows after). */
export const DUMP_ESTIMATE = 64 * 1024 * 1024;

/** Joins path parts with the separator the base uses. */
export function join(base: string, ...parts: string[]): string {
  const sep = base.includes("\\") || /^[A-Za-z]:/.test(base) ? "\\" : "/";
  return [base.replace(/[\\/]+$/, ""), ...parts.map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ""))].join(sep);
}

/** "G:\OmnexWork\voicelab" → "drive-G/OmnexWork/voicelab": restore by copying drive-G\* to G:\. */
export function driveDest(path: string): string {
  const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(path);
  if (!m) return "other/" + path.replace(/^[\\/]+/, "").replace(/\\/g, "/");
  return `drive-${m[1].toUpperCase()}/${m[2].replace(/\\/g, "/").replace(/\/+$/, "")}`.replace(/\/$/, "");
}

const tree = (item: ItemId, src: string, dest: string, exclude: string[] = []): Job => ({ item, kind: "tree", src, dest, exclude, bytes: 0 });

/** Every step for one item (whether it is ticked or not), from the folders found. */
export function itemJobs(id: ItemId, r: Roots): Job[] {
  const ow = r.omnexWork;
  switch (id) {
    case "omnexData": {
      const j = [tree(id, r.dataDir, "omnex-data/app-data", DATA_EXCLUDE)];
      if (r.webviewDir) {
        // LevelDB's LOCK files are empty and held open by the window: skipped, never needed.
        j.push(tree(id, join(r.webviewDir, "Local Storage"), "omnex-data/webview/Local Storage", ["LOCK"]));
        j.push(tree(id, join(r.webviewDir, "IndexedDB"), "omnex-data/webview/IndexedDB", ["LOCK"]));
      }
      if (ow) j.push(tree(id, join(ow, "voice-data"), driveDest(join(ow, "voice-data"))));
      if (r.voiceData) j.push(tree(id, r.voiceData, "omnex-data/voice-data-custom"));
      return j;
    }
    case "voiceLab":
      return ow ? LAB_FOLDERS.map((f) => tree(id, join(ow, ...f.split("/")), driveDest(join(ow, ...f.split("/"))), LAB_EXCLUDE)) : [];
    case "apps":
      return r.apps ? [tree(id, r.apps, driveDest(r.apps), ["*.log"])] : [];
    case "hologram": {
      const j: Job[] = ow ? [tree(id, join(ow, "hologram"), driveDest(join(ow, "hologram")))] : [];
      if (r.normalWallpaper) j.push(tree(id, r.normalWallpaper, driveDest(r.normalWallpaper).replace(/\/[^/]+$/, "")));
      if (r.startMenu) {
        j.push(tree(id, join(r.startMenu, "Startup", "Omnex wallpaper watcher.lnk"), "shortcuts/Startup"));
        j.push(tree(id, join(r.startMenu, "Ollama (fast AI).lnk"), "shortcuts/Start Menu"));
      }
      return j;
    }
    case "omnexStuff":
      return r.desktop ? [tree(id, join(r.desktop, "Omnex Stuff"), "omnex-stuff")] : [];
    case "claudeMemory":
      return [
        tree(id, join(r.home, ".claude", "projects", "N--CodingStuff-Omnex", "memory"), "claude-code/projects/N--CodingStuff-Omnex/memory"),
        tree(id, join(r.home, ".claude", "CLAUDE.md"), "claude-code"),
      ];
    case "ollamaModels":
      return r.ollamaModels ? [tree(id, r.ollamaModels, "ai-models/ollama/models", ["*.partial", "*-partial"])] : [];
    case "lmStudioModels":
      return r.lmStudioModels ? [tree(id, r.lmStudioModels, "ai-models/lm-studio")] : [];
    case "source": {
      const repo = r.repoDir;
      if (!repo) return [];
      return [
        { item: id, kind: "git", src: repo, dest: "source/git", exclude: SOURCE_EXCLUDE, bytes: 0 },
        tree(id, join(repo, "docs", "screenshots"), "source/local-only/docs/screenshots"),
        tree(id, join(repo, "docs", "voice-samples"), "source/local-only/docs/voice-samples"),
        tree(id, join(repo, "selfhost", "supabase.ref"), "source/local-only/selfhost"),
      ];
    }
    case "syncServer": {
      const j: Job[] = [{ item: id, kind: "pgdump", src: "", dest: "sync-server", exclude: [], bytes: DUMP_ESTIMATE }];
      if (r.selfhostDb) j.push(tree(id, r.selfhostDb, "sync-server/nightly"));
      if (r.selfhostFiles) j.push(tree(id, r.selfhostFiles, "sync-server/nightly"));
      return j;
    }
  }
}

/** The folder Rust measures for a step: the .git folder stands in for the git bundle. */
export function measureTarget(j: Job): string | null {
  if (j.kind === "pgdump") return null;
  return j.kind === "git" ? join(j.src, ".git") : j.src;
}

/** A stable key for a step's measured size. */
export const jobKey = (j: Job) => `${j.kind}|${j.src}|${j.dest}`;

export interface Sized {
  exists: boolean;
  bytes: number;
  files: number;
}

/** The steps for the ticked items, with measured sizes; steps for folders that don't exist are dropped. */
export function buildPlan(r: Roots, choices: Choices, sizes: Record<string, Sized | undefined>): Job[] {
  return ITEMS.filter((i) => choices[i.id])
    .flatMap((i) => itemJobs(i.id, r))
    .filter((j) => j.kind === "pgdump" || sizes[jobKey(j)]?.exists !== false)
    .map((j) => (j.kind === "pgdump" ? j : { ...j, bytes: sizes[jobKey(j)]?.bytes ?? 0 }));
}

/** Size and files of one item (ticked or not), from the measured steps. */
export function itemSize(id: ItemId, r: Roots, sizes: Record<string, Sized | undefined>): { bytes: number; files: number; found: boolean; measured: boolean } {
  const jobs = itemJobs(id, r);
  let bytes = 0;
  let files = 0;
  let found = false;
  let measured = true;
  for (const j of jobs) {
    if (j.kind === "pgdump") {
      bytes += j.bytes;
      found = true;
      continue;
    }
    const s = sizes[jobKey(j)];
    if (!s) {
      measured = false;
      continue;
    }
    if (s.exists) found = true;
    bytes += s.bytes;
    files += s.files;
  }
  return { bytes, files, found, measured };
}

export const totalBytes = (jobs: Job[]) => jobs.reduce((n, j) => n + j.bytes, 0);

/** Room the backup needs: the plan plus 5% and 512 MB for the file system and the manifest. */
export function needBytes(total: number): number {
  return Math.ceil(total * 1.05) + 512 * 1024 * 1024;
}

export interface Fit {
  ok: boolean;
  need: number;
  free: number | null;
  message: string;
}

/** Does the backup fit on the picked drive? Unknown free space is allowed with a note. */
export function fits(total: number, free: number | null): Fit {
  const need = needBytes(total);
  if (free == null) return { ok: true, need, free, message: `About ${formatBytes(total)} to copy. Omnex couldn't read the free space on that drive, so make sure it has ${formatBytes(need)} free.` };
  if (free < need) return { ok: false, need, free, message: `This won't fit: the backup needs about ${formatBytes(need)} and the drive has ${formatBytes(free)} free. Untick something big (AI models) or pick a bigger drive.` };
  return { ok: true, need, free, message: `About ${formatBytes(total)} to copy. The drive has ${formatBytes(free)} free.` };
}

/** True when the backup folder would land inside a folder the plan copies (it would copy itself). */
export function insideSource(target: string, jobs: Job[]): string | null {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const t = norm(target);
  for (const j of jobs) {
    if (j.kind === "pgdump" || !j.src) continue;
    const s = norm(j.src);
    if (t === s || t.startsWith(s + "/")) return j.src;
  }
  return null;
}

/** Omnex-Backup-YYYY-MM-DD-HHmm (local time). */
export function folderName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `Omnex-Backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Same rules as Rust's copy.rs `excluded` (used by the tests and the preview). */
export function excluded(rel: string, patterns: string[]): boolean {
  const parts = rel.replace(/\\/g, "/").toLowerCase().split("/").filter(Boolean);
  const name = parts[parts.length - 1] ?? "";
  return patterns.some((raw) => {
    const p = raw.replace(/\\/g, "/").toLowerCase();
    if (p.startsWith("*.")) return name.endsWith(p.slice(1));
    if (p.includes("/")) {
      const pp = p.split("/").filter(Boolean);
      return pp.length > 0 && parts.length >= pp.length && pp.every((x, i) => parts[i] === x);
    }
    return parts.includes(p);
  });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

/** Seconds left from the speed so far, or null until there is enough to judge (3 s and 1 MB). */
export function etaSeconds(done: number, total: number, elapsedMs: number): number | null {
  if (elapsedMs < 3000 || done < 1024 * 1024 || total <= 0) return null;
  const rate = done / elapsedMs;
  return Math.max(0, Math.round((total - done) / rate / 1000));
}

export function formatEta(sec: number | null): string {
  if (sec == null) return "working out the time left…";
  if (sec < 60) return "under a minute left";
  const m = Math.round(sec / 60);
  if (m < 60) return `about ${m} min left`;
  return `about ${Math.floor(m / 60)} h ${m % 60} min left`;
}

/** A text progress bar, e.g. [██████░░░░] 60%. */
export function textBar(done: number, total: number, width = 20): string {
  const f = total > 0 ? Math.min(1, done / total) : 0;
  const n = Math.round(f * width);
  return `[${"█".repeat(n)}${"░".repeat(width - n)}] ${Math.round(f * 100)}%`;
}
