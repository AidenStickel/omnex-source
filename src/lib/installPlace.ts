// Install dialog helpers: where an app goes. The checks that matter (folder rules, free space,
// winget ids) run in src-tauri/src/installs/place.rs; these only shape what the dialog shows.

export type Drive = { mount: string; name: string; free: number; total: number; removable: boolean };
export type PlaceInfo = {
  omnexInstalls: boolean;
  wingetId: string | null;
  folderName: string | null;
  sizeMb: number | null;
  base: string;
  remembered: boolean;
  drives: Drive[];
  /** Omnex downloads the files itself from this site and checks their SHA-256 ("GitHub", "Hugging Face"). */
  downloadFrom: string | null;
};
export type PlaceCheck = { folder: string | null; error: string | null; free: number | null };
export type Mode = "omnex" | "server" | "page";

/** Docker and Tailscale install through the Server page's installer. */
export const SERVER_INSTALLS = ["docker", "tailscale"];

export function installMode(id: string, info: Pick<PlaceInfo, "omnexInstalls"> | null): Mode {
  if (!info?.omnexInstalls) return "page";
  return SERVER_INSTALLS.includes(id) ? "server" : "omnex";
}

export function formatBytes(n: number): string {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} TB`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  return `${Math.max(0, Math.round(n / 1e6))} MB`;
}

export function formatSize(mb: number): string {
  return mb >= 1000 ? `about ${(mb / 1000).toFixed(mb % 1000 ? 1 : 0)} GB` : `about ${mb} MB`;
}

/** The base folder a drive button picks: the usual folder when it's on that drive, else <drive>\Apps. */
export function driveBase(mount: string, usual: string): string {
  const norm = (s: string) => s.replace(/\//g, "\\").toLowerCase();
  if (norm(usual).startsWith(norm(mount))) return usual;
  const sep = mount.includes("\\") || /^[A-Za-z]:/.test(mount) ? "\\" : "/";
  return mount.endsWith(sep) ? `${mount}Apps` : `${mount}${sep}Apps`;
}

/** The drive (longest mount point) that holds a path. */
export function driveOf(path: string, drives: Drive[]): Drive | undefined {
  const p = path.replace(/\//g, "\\").toLowerCase();
  return drives
    .filter((d) => p.startsWith(d.mount.replace(/\//g, "\\").toLowerCase()))
    .sort((a, b) => b.mount.length - a.mount.length)[0];
}

/** A warning when the drive is known to be too small for an app of known size. */
export function spaceWarning(free: number | null, sizeMb: number | null): string | null {
  if (free === null || sizeMb === null) return null;
  return free < sizeMb * 1e6 ? `Not enough space: it needs ${formatSize(sizeMb)} and that drive has ${formatBytes(free)} free.` : null;
}

/** After an install: did it land in the chosen folder? `found` is where detection sees it. */
export function whereItWent(chosen: string, found: string | null | undefined): { ok: boolean; text: string } {
  if (!found) return { ok: false, text: "Installed. Omnex can't see which folder the installer used; check the app's own settings." };
  const norm = (s: string) => s.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return norm(found).startsWith(norm(chosen))
    ? { ok: true, text: `Installed in ${chosen}.` }
    : { ok: false, text: `Installed, but the installer picked its own folder: ${found}. Some installers ignore the folder you choose.` };
}
