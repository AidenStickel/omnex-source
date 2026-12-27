// Settings → Backup: manifest.json and RESTORE.md, written into the backup folder after the copy.
// Pure, so tests/ui/backupPlan.test.mjs can check them. RESTORE.md follows
// docs/Omnex_Backup_and_New_PC_Guide.pdf, sections 5 to 7.
import { formatBytes, ITEMS, NEVER, type Choices, type ItemId, type Job, type Roots } from "./plan.ts";

export interface Skip {
  path: string;
  reason: string;
}

/** One finished step, as Rust reports it (fullbackup://done). */
export interface JobOut {
  item: string;
  kind: string;
  src: string;
  dest: string;
  exists: boolean;
  bytes: number;
  files: number;
  skipped: Skip[];
  notes: string[];
}

export interface Done {
  dir: string;
  jobs: JobOut[];
  cancelled: boolean;
  error: string | null;
  seconds: number;
}

export interface Manifest {
  format: "omnex-backup/1";
  createdAt: string;
  omnexVersion: string;
  platform: string;
  folder: string;
  complete: boolean;
  totals: { bytes: number; files: number; skipped: number; seconds: number };
  items: { id: string; label: string; ticked: boolean; bytes: number; files: number; parts: { from: string; to: string; kind: string; found: boolean; bytes: number; files: number; notes: string[]; skipped: Skip[] }[] }[];
  checksums: string;
  neverIncluded: { what: string; why: string }[];
  restore: string;
}

export function summarize(done: Done) {
  const files = done.jobs.reduce((n, j) => n + j.files, 0);
  const bytes = done.jobs.reduce((n, j) => n + j.bytes, 0);
  const skipped = done.jobs.flatMap((j) => j.skipped);
  return { files, bytes, skipped };
}

export function buildManifest(o: { roots: Roots; choices: Choices; plan: Job[]; done: Done; at: Date }): Manifest {
  const s = summarize(o.done);
  return {
    format: "omnex-backup/1",
    createdAt: o.at.toISOString(),
    omnexVersion: o.roots.version,
    platform: o.roots.platform,
    folder: o.done.dir,
    complete: !o.done.cancelled && !o.done.error,
    totals: { bytes: s.bytes, files: s.files, skipped: s.skipped.length, seconds: Math.round(o.done.seconds) },
    items: ITEMS.map((i) => {
      const parts = o.done.jobs.filter((j) => j.item === i.id);
      return {
        id: i.id,
        label: i.label,
        ticked: o.choices[i.id],
        bytes: parts.reduce((n, j) => n + j.bytes, 0),
        files: parts.reduce((n, j) => n + j.files, 0),
        parts: parts.map((j) => ({ from: j.src, to: j.dest, kind: j.kind, found: j.exists, bytes: j.bytes, files: j.files, notes: j.notes, skipped: j.skipped })),
      };
    }).filter((i) => i.ticked),
    checksums: "checksums.sha256: SHA-256 of every copied file up to 1 MB (check with: sha256sum -c checksums.sha256, or Get-FileHash in PowerShell).",
    neverIncluded: NEVER,
    restore: "RESTORE.md, and docs/Omnex_Backup_and_New_PC_Guide.pdf in the Omnex Stuff folder.",
  };
}

const has = (m: Manifest, id: ItemId) => m.items.some((i) => i.id === id && i.files > 0);

/** Step-by-step restore notes for this backup (only the parts it holds). */
export function buildRestoreMd(m: Manifest): string {
  const L: string[] = [];
  const step = (() => {
    let n = 0;
    return (t: string) => L.push(`${++n}. ${t}`);
  })();
  L.push(`# Restore this Omnex backup`, "");
  L.push(`Made ${m.createdAt.slice(0, 16).replace("T", " ")} UTC by Omnex ${m.omnexVersion}. ${formatBytes(m.totals.bytes)} in ${m.totals.files} files.`);
  if (!m.complete) L.push("", "**This backup is not complete** (it was cancelled or stopped). Make a new one before you rely on it.");
  if (m.totals.skipped > 0) L.push("", `${m.totals.skipped} file(s) could not be copied. manifest.json lists each one and why.`);
  L.push("", "The full guide with screens, checks and troubleshooting: Omnex_Backup_and_New_PC_Guide.pdf (in omnex-stuff, or docs/ in the source code).", "");
  L.push("## Before you start", "");
  L.push("- Close Omnex on the new PC before you copy data into its folders.");
  L.push("- Give the drives the same letters as the old PC (G: for the work drive, N: for the code) in Disk Management. Every script uses those paths.");
  L.push("- This backup never holds secrets. Bring the update signing key (omnex.key), selfhost\\CONNECT.txt and the sync server's .env yourself.", "");
  L.push("## Steps", "");
  step("Install Git, Node.js LTS, Rust (rustup), Docker Desktop, Tailscale, Ollama and LM Studio. The guide lists the order and versions.");
  step("Install Omnex from the latest release (Omnex_x64-setup.exe), open it once, then close it from the tray (Exit).");
  if (has(m, "omnexData")) {
    step("Copy `omnex-data\\app-data\\*` into `%APPDATA%\\com.omnex.app\\` (replace when asked). The databases are clean snapshots; no -wal files are needed.");
    step("Copy `omnex-data\\webview\\Local Storage` and `omnex-data\\webview\\IndexedDB` into `%LOCALAPPDATA%\\com.omnex.app\\EBWebView\\Default\\`.");
  }
  if (m.items.some((i) => i.parts.some((p) => p.to.startsWith("drive-G/")))) step("Copy everything inside `drive-G\\` to `G:\\` (voice lab, tools, speech models, G:\\Apps, hologram, voice recordings).");
  if (has(m, "hologram")) step("Copy `shortcuts\\Startup\\*.lnk` into `shell:startup` and `shortcuts\\Start Menu\\*.lnk` into `shell:programs` (press Win+R and type those names).");
  if (has(m, "ollamaModels")) step("Close Ollama, then copy `ai-models\\ollama\\models` to `%USERPROFILE%\\.ollama\\models`. Run `ollama list` to check.");
  if (has(m, "lmStudioModels")) step("Copy `ai-models\\lm-studio\\*` into LM Studio's models folder (My Models → the folder icon shows where).");
  if (has(m, "claudeMemory")) step("Copy `claude-code\\projects` into `%USERPROFILE%\\.claude\\projects` and `claude-code\\CLAUDE.md` into `%USERPROFILE%\\.claude\\`.");
  if (has(m, "omnexStuff")) step("Copy `omnex-stuff` to `Desktop\\Omnex Stuff`.");
  if (has(m, "source")) {
    step("Source code: `git clone <your GitHub repo> N:\\CodingStuff\\Omnex`, then `git fetch <backup>\\source\\git\\omnex.bundle \"refs/heads/*:refs/remotes/backup/*\"` to bring back branches that were never pushed.");
    step("Apply the uncommitted work: `git apply --3way <backup>\\source\\git\\uncommitted.patch`, then copy `source\\git\\untracked\\*` and `source\\local-only\\*` into the checkout. Run `npm install`.");
  }
  if (has(m, "syncServer")) {
    step("Sync server: set it up with `selfhost\\setup-windows.ps1`, put back your saved `.env`, then load the dump in Git Bash: `docker exec -i supabase-db psql -U postgres -d postgres < sync-server/omnex-sync-db.sql`. Or use `bash selfhost/restore.sh` with the nightly files in `sync-server\\nightly`.");
  }
  step("Open Omnex. Check Argus's voice, his memory (ask what you talked about), sync (Server → Sync server → Check server) and the phone (pair again: the link key is new).");
  step("Run the local AI speed and logic tests again (the guide, section 6). The fast Ollama launcher's setting is for AMD cards; drop it on other GPUs.");
  L.push("", "## Never in this backup", "");
  for (const n of m.neverIncluded) L.push(`- ${n.what}: ${n.why}`);
  L.push("");
  return L.join("\n");
}
