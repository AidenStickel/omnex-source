// N199 Seven places: a second menu layout that groups every page into seven places (blueprint Chapter 10).
// Settings → General → "Seven places" turns it on (setting `navPlaces`, off by default for one release).
// Page ids never change, so NAVIGATE events, Ctrl+number, notifications, voice commands and old links keep
// working. Each place is shaped like a hub (lib/hubs.ts): `id` is its first page and `tabs` are its pages, so
// the page tabs, the Menu button and Ctrl+K reuse the hub code. Tests: tests/ui/places.test.mjs.
//
// Adding a page: put it in one place below (and in HUBS for the classic menu). The tests fail if a page that
// App.tsx draws is in no place.
import type { Page } from "../components/Sidebar";
import type { Hub } from "./hubs";

export interface PlaceTab {
  id: Page;
  label: string;
  icon?: string;
  /** Shown in the menu only in Advanced mode (Ctrl+K still finds it). */
  advanced?: boolean;
}

export interface Place extends Hub {
  /** Stable name of the place (never shown). */
  key: "home" | "chat" | "build" | "know" | "browse" | "myai" | "settings";
  /** One line on what lives there (tooltips, Menu button). */
  desc: string;
  tabs: PlaceTab[];
}

export const PLACES: Place[] = [
  {
    key: "home",
    id: "overview",
    label: "Home",
    icon: "◈",
    desc: "Your day at a glance, the Inbox and the weekly report",
    tabs: [
      { id: "overview", label: "Overview", icon: "◈" },
      { id: "inbox", label: "Inbox", icon: "📥" },
      { id: "report", label: "Weekly report", icon: "📋" },
    ],
  },
  {
    key: "chat",
    id: "chat",
    label: "Chat",
    icon: "✦",
    desc: "Talk to any AI, side by side, with pictures and voices",
    tabs: [
      { id: "chat", label: "AI Chat", icon: "✦" },
      { id: "multi", label: "Multi-AI", icon: "⁂" },
      { id: "images", label: "Images", icon: "🖼" },
      { id: "voicecontrol", label: "Voice", icon: "🎤" },
      { id: "companion", label: "Companion", icon: "✧" },
      { id: "camera", label: "Camera", icon: "◉" },
      { id: "voice", label: "Voice Studio", icon: "🎙" },
      { id: "history", label: "History", icon: "🕘" },
    ],
  },
  {
    key: "build",
    id: "code",
    label: "Build",
    icon: "⌨",
    desc: "Coding agents, GitHub, the queue, workflows and schedules",
    tabs: [
      { id: "code", label: "Code", icon: "⌨" },
      { id: "studio", label: "Developer", icon: "⌨", advanced: true },
      { id: "github", label: "GitHub", icon: "⎇" },
      { id: "automation", label: "Queue & autopilot", icon: "⟳" },
      { id: "workflows", label: "Workflows", icon: "⧉" },
      { id: "schedules", label: "Schedules", icon: "⏰" },
    ],
  },
  {
    key: "know",
    id: "projects",
    label: "Know",
    icon: "▤",
    desc: "Projects, notes, documents, PDFs and your offline Library",
    tabs: [
      { id: "projects", label: "Projects", icon: "▤" },
      { id: "notes", label: "Notes", icon: "🗒" },
      { id: "documents", label: "Documents", icon: "✎" },
      { id: "pdf", label: "PDF reader", icon: "📕" },
      { id: "library", label: "Library", icon: "📚" },
    ],
  },
  {
    key: "browse",
    id: "browser",
    label: "Browse",
    icon: "🌐",
    desc: "AI tasks in your own browser, and Slack",
    tabs: [
      { id: "browser", label: "Browser tasks", icon: "🌐" },
      { id: "slack", label: "Slack", icon: "#" },
    ],
  },
  {
    key: "myai",
    id: "connections",
    label: "My AI",
    icon: "⇄",
    desc: "Connections, models, skills, Improve, usage and accounts",
    tabs: [
      { id: "connections", label: "Connections", icon: "⇄" },
      { id: "models", label: "Local models", icon: "⬢" },
      { id: "aimodels", label: "AI models", icon: "⬢" },
      { id: "skills", label: "AI skills", icon: "✦" },
      { id: "improve", label: "Improve", icon: "↗" },
      { id: "selfbuild", label: "Build itself", icon: "⟲" },
      { id: "usage", label: "Limits & resets", icon: "⏳" },
      { id: "analytics", label: "Spending & charts", icon: "▥" },
      { id: "aistatus", label: "AI status", icon: "◉" },
      { id: "accounts", label: "Accounts", icon: "◉" },
    ],
  },
  {
    key: "settings",
    id: "settings",
    label: "Settings",
    icon: "⚙",
    desc: "Settings, your server, storage, apps, profile and what's new",
    tabs: [
      { id: "settings", label: "Settings", icon: "⚙" },
      { id: "server", label: "Server", icon: "🛡" },
      { id: "autonomy", label: "Autonomy", icon: "⟲" },
      { id: "storage", label: "Storage", icon: "◔" },
      { id: "installs", label: "Apps", icon: "⤓" },
      { id: "pcsetup", label: "New PC setup", icon: "✓" },
      { id: "downloads", label: "Downloads", icon: "⇩" },
      { id: "profile", label: "Profile", icon: "◉" },
      { id: "whatsnew", label: "What's New", icon: "✸" },
    ],
  },
];

/** The place a page lives in (undefined for Developer tools, ChatGPT and old links). */
export function placeOf(page: string): Place | undefined {
  return PLACES.find((p) => p.tabs.some((t) => t.id === page));
}

/** A place's pages for the menu in this mode (Advanced mode adds the Developer page). */
export function placeTabs(place: Place, advanced: boolean): PlaceTab[] {
  return place.tabs.filter((t) => advanced || !t.advanced);
}

/** Every page for the Menu button with seven places on, grouped by place. Developer tools sit in Settings. */
export function placeMenuEntries(advanced: boolean, devMode: boolean): { id: Page; label: string; icon: string; group: string; desc: string }[] {
  const out = PLACES.flatMap((p) => placeTabs(p, advanced).map((t) => ({ id: t.id, label: t.label, icon: t.icon ?? p.icon, group: p.label, desc: p.desc })));
  if (devMode) out.push({ id: "developer", label: "Developer tools", icon: "⌘", group: "Settings", desc: "Diagnostics and test tools" });
  return out;
}
