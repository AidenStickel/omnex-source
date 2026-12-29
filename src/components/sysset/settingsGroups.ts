// Settings categories (5.6.11), shared by the classic folding list and the Clean Slate category list
// (Pill Tabs phase 2, P2-E). `ico` names a line icon in ./icons.tsx; `icon` is the classic look's symbol.

export type GroupId = "general" | "appearance" | "startup" | "gloves" | "account" | "sync" | "privacy" | "devices" | "updates" | "backup" | "data" | "advanced" | "developer";
export interface SettingsGroupDef { id: GroupId; icon: string; ico: string; color: string; title: string; summary: string; keywords: string }

/** 5.6.11: Settings are grouped into categories you click to open (owner: more compact and organized, with search). */
export const SETTINGS_GROUPS: SettingsGroupDef[] = [
  { id: "general", icon: "⚙", ico: "sliders", color: "#a78bfa", title: "General", summary: "About you, mode, workflow autonomy, voice control, push-to-talk, desktop and folder access", keywords: "voice control jarvis wake word wake phrase hey omnex hotkey speak listen commands text to speech elevenlabs about you profile personal instructions custom instructions simple advanced mode autonomy approve approval workflow steps ask automatic push to talk voice microphone whisper speech dictation desktop notifications windows tray global shortcuts hotkeys computer actions folder access allowed folders" },
  { id: "appearance", icon: "🎨", ico: "eye", color: "#f472b6", title: "Appearance", summary: "Look, variant, menu, display and intro", keywords: "clean slate pill tabs hub pills hover menu dark light classic looks linear pro notion workspace graphite snow ink soft dark paper sepia variant menu sectioned sidebar top bar mega-menu m2 m3 resize width pinned recent chat code layout look menu button split panel icon launcher sidebar environments server page look tabbed console section rail one page status wall service explorer theme carbon pro dark light colors icons logo animation animate display full screen zoom size startup intro sound volume replay" },
  { id: "startup", icon: "⏻", ico: "power", color: "#22d3ee", title: "Startup", summary: "What starts when Omnex opens and what shuts down when it closes", keywords: "startup start up open boot ready on open close quit exit shut down shutdown voice speech orpheus ollama models preload warm brains argus camera tracking docker tailscale signalrgb lights low vram checklist systems ready lm studio unload test copy downloads pause busy keep running" },
  { id: "gloves", icon: "🧤", ico: "hand", color: "#f59e0b", title: "Gloves", summary: "DIY smart gloves: pair, calibrate, buzz test, Wi-Fi and a simulated glove", keywords: "gloves smart glove diy esp32 flex sensor finger fingers pinch fist haptic buzz vibration calibrate calibration pair unpair simulate simulator wifi udp 9876 battery hands on screen" },
  { id: "account", icon: "👤", ico: "user", color: "#5eead4", title: "Account & sync", summary: "Omnex account, cloud sync, API keys and this computer's backups (the server moved to the Server page)", keywords: "account sign in sign out profile email cloud sync supabase server self-host api keys tokens vault docker tailscale private server backups restore export import moved server page" },
  { id: "sync", icon: "⇅", ico: "sync", color: "#a5b4fc", title: "Live sync", summary: "Claude and ChatGPT chats, Claude Code and Codex sessions, synced into Omnex as they happen", keywords: "live sync claude chatgpt claude.ai chatgpt.com conversations chats sessions claude code codex browser extension import carry over continue sync now last sync badge" },
  { id: "privacy", icon: "🛡", ico: "lock", color: "#34d399", title: "Privacy & spending", summary: "Privacy firewall, offline switch, monthly budget and prices", keywords: "privacy firewall sensitive data offline local only switch budget spending cost money monthly limit price overrides dollars" },
  { id: "devices", icon: "📱", ico: "phone", color: "#60a5fa", title: "Phone & devices", summary: "Moved to the Server page: Omnex Mobile, the live link and your other computers", keywords: "mobile phone android app link pair qr ntfy notifications widget devices mac pc fleet update all devices versions moved server page" },
  { id: "updates", icon: "⟳", ico: "refresh", color: "#fbbf24", title: "Updates & about", summary: "Automatic updates, version, what's new, support and feedback", keywords: "updates update check automatically install github releases previous versions version about what's new tutorial tour support paypal ko-fi kofi sponsor donate pay what you want feedback bug report developer mode" },
  { id: "backup", icon: "💾", ico: "archive", color: "#38bdf8", title: "Backup", summary: "Back up everything (Omnex, Argus, voices, tools, wallpaper, models) to a drive for a new PC", keywords: "backup back up everything external drive usb ssd new pc move migrate migration restore copy argus memory voices voice lab models ollama lm studio wallpaper hologram source code sync server dump manifest" },
  { id: "data", icon: "🗂", ico: "folder", color: "#fb923c", title: "Data", summary: "Delete all conversations and open the data folder", keywords: "data delete all conversations chats history data folder files storage database" },
  { id: "developer", icon: "⌘", ico: "term", color: "#f472b6", title: "Developer", summary: "Version switcher: run any Omnex version, download or downgrade from GitHub", keywords: "developer version switcher versions history downgrade older version rollback github release test copy build portable relaunch" },
  { id: "advanced", icon: "🧪", ico: "flask", color: "#94a3b8", title: "Advanced", summary: "Multi-AI defaults and diagnostics", keywords: "advanced multi-ai compare defaults diagnostics health checks audit log debug" },
];

/** Every word of the search appears in the category's title, summary or keywords. */
export const groupMatches = (g: SettingsGroupDef, q: string) => q.split(/\s+/).every((w) => `${g.title} ${g.summary} ${g.keywords}`.toLowerCase().includes(w));

export const OPEN_KEY = "omnex.settingsOpen";
export const CAT_KEY = "omnex.settingsCat";

/**
 * The category the Clean Slate list shows. Others write OPEN_KEY: a hub's gear puts its category first, the
 * glove voice command adds "gloves" at the end, and the list itself keeps only the one it shows. So when the
 * first entry is the one shown last time, a newer one was added at the end.
 */
export function pickCategory(open: unknown, last: string | null, ids: string[], fallback = "general"): string {
  const list = Array.isArray(open) ? open.filter((x): x is string => typeof x === "string" && ids.includes(x)) : [];
  if (!list.length) return last && ids.includes(last) ? last : ids.includes(fallback) ? fallback : ids[0];
  return list.length > 1 && list[0] === last ? list[list.length - 1] : list[0];
}

/** Reads the saved lists (storage may be off). */
export function readCategory(ids: string[]): string {
  try {
    return pickCategory(JSON.parse(localStorage.getItem(OPEN_KEY) || "null"), localStorage.getItem(CAT_KEY), ids);
  } catch {
    return pickCategory(null, null, ids);
  }
}

/** Remembers the shown category and keeps it alone in OPEN_KEY (see pickCategory). */
export function saveCategory(id: string) {
  try {
    localStorage.setItem(CAT_KEY, id);
    localStorage.setItem(OPEN_KEY, JSON.stringify([id]));
  } catch {
    // storage unavailable: the category still shows
  }
}
