// Argus brain part 2, Task 9: app hints, kept light (plan 2026-12-29-argus-brain-part2.md). Two cheap sources the
// screen work reads, never shown to the owner as a list: the apps installed on this PC (the Start menu's shortcut
// names, read once by Rust) and the well-known keyboard shortcuts of common apps. Only what fits the request goes in
// the per-request note: the shortcuts of the app in front, and installed apps whose names were said. Pure.
// Tests: tests/ui/brainAppHints.test.mjs.

/** Well-known shortcuts, by program file name (no ".exe"), lower case. */
export const SHORTCUTS: Record<string, { app: string; keys: string[] }> = {
  chrome: { app: "Chrome", keys: ["ctrl+t new tab", "ctrl+l address bar", "ctrl+w close tab", "ctrl+shift+t reopen tab", "ctrl+tab next tab", "ctrl+f find", "alt+left back"] },
  msedge: { app: "Edge", keys: ["ctrl+t new tab", "ctrl+l address bar", "ctrl+w close tab", "ctrl+f find", "alt+left back"] },
  brave: { app: "Brave", keys: ["ctrl+t new tab", "ctrl+l address bar", "ctrl+w close tab", "ctrl+f find"] },
  firefox: { app: "Firefox", keys: ["ctrl+t new tab", "ctrl+l address bar", "ctrl+w close tab", "ctrl+f find"] },
  explorer: { app: "File Explorer", keys: ["f2 rename", "ctrl+shift+n new folder", "alt+up parent folder", "ctrl+l address bar", "ctrl+a select all", "ctrl+f search"] },
  code: { app: "VS Code", keys: ["ctrl+p open file", "ctrl+shift+p commands", "ctrl+s save", "ctrl+` terminal", "ctrl+b sidebar", "ctrl+f find"] },
  notepad: { app: "Notepad", keys: ["ctrl+s save", "ctrl+shift+s save as", "ctrl+f find", "ctrl+h replace", "ctrl+n new"] },
  winword: { app: "Word", keys: ["ctrl+s save", "ctrl+b bold", "ctrl+i italic", "ctrl+f find", "f12 save as"] },
  excel: { app: "Excel", keys: ["ctrl+s save", "ctrl+f find", "ctrl+arrow jump to edge", "f2 edit cell"] },
  spotify: { app: "Spotify", keys: ["space play or pause", "ctrl+right next", "ctrl+left previous", "ctrl+l search", "ctrl+up louder"] },
  discord: { app: "Discord", keys: ["ctrl+k find a chat", "alt+up previous channel", "alt+down next channel", "ctrl+shift+m mute", "escape mark read"] },
  slack: { app: "Slack", keys: ["ctrl+k jump to", "alt+up previous channel", "ctrl+shift+a unreads"] },
  systemsettings: { app: "Windows Settings", keys: ["type in Find a setting, then enter"] },
  mspaint: { app: "Paint", keys: ["ctrl+s save", "ctrl+z undo", "ctrl+n new"] },
};

const words = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const COMMON = new Set("the and for app apps tool tools help manager update updater uninstall setup windows microsoft settings with my open launch start run".split(" "));

/** The shortcuts line for the app in front ("" when unknown). */
export function keysHint(exe: string): string {
  const k = SHORTCUTS[exe.toLowerCase().replace(/\.exe$/, "").replace(/^.*[\\/]/, "")];
  return k ? `Keys in ${k.app}: ${k.keys.join(", ")}.` : "";
}

/** Installed apps whose names were said ("open davinci" → "DaVinci Resolve"); at most 3. */
export function installedHint(said: string, apps: string[]): string {
  const w = new Set(words(said).filter((x) => x.length >= 4 && !COMMON.has(x)));
  if (!w.size) return "";
  const hits = apps.filter((a) => {
    const aw = words(a).filter((x) => x.length >= 4 && !COMMON.has(x));
    return aw.length > 0 && aw.some((x) => w.has(x) || [...w].some((y) => y.length >= 5 && x.startsWith(y)));
  });
  return hits.length ? `Installed apps that fit: ${[...new Set(hits)].slice(0, 3).join(", ")}.` : "";
}

/** Installed app names, tidied: no uninstallers, help files or duplicates. */
export function tidyApps(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const t = n.replace(/\.lnk$/i, "").trim();
    if (t && !/\b(uninstall|readme|help|documentation|website|release notes|license)\b/i.test(t)) out.add(t);
  }
  return [...out].sort((a, b) => a.localeCompare(b)).slice(0, 600);
}
