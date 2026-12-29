// Pill Tabs (owner's pick, 2026-12-27): Clean Slate A from the overhaul finalists. Every page lives in one of the
// 9 hubs of the example (docs/overhaul-looks/preview/r2-cs-a.js, hub map in data.js). Page ids never change, so
// NAVIGATE events, Ctrl+number, notifications, the command palette and voice "open X page" keep working.
// Spec: docs/superpowers/specs/2026-12-27-pill-tabs-app.md. Tests: tests/ui/pillHubs.test.mjs.
//
// Adding a page: put it in one hub below. The tests fail when a page App.tsx draws is in no hub.
import type { Page } from "../components/Sidebar";

export type HubKey = "home" | "chat" | "argus" | "camera" | "code" | "library" | "ai" | "system" | "settings";

export interface PillPage {
  id: Page;
  label: string;
  /** Shown in the menu and the tabs only in Advanced mode (Ctrl+K still finds it). */
  advanced?: boolean;
  /** Needs developer mode (Settings → tap the version 7 times). */
  dev?: boolean;
  /** A section inside the page (the Camera page's own tabs), opened with an event once the page shows. */
  sub?: string;
}

export interface PillHub {
  key: HubKey;
  label: string;
  /** Icon name in components/pills/PillIcon.tsx. */
  icon: string;
  /** One line under the hub title. */
  desc: string;
  /** What the hub's gear opens: "settings:<category>" or "camera:settings". */
  gear: string;
  pages: PillPage[];
}

export const PILL_HUBS: PillHub[] = [
  { key: "home", label: "Home", icon: "home", gear: "settings:general", desc: "Your day, the Inbox, the weekly report and what is new", pages: [
    { id: "overview", label: "Today" }, { id: "inbox", label: "Inbox" }, { id: "report", label: "Weekly report" },
    { id: "whatsnew", label: "What's New" },
  ] },
  { key: "chat", label: "Chat", icon: "chat", gear: "settings:privacy", desc: "Talk to any AI, side by side, with pictures", pages: [
    { id: "chat", label: "Chat" }, { id: "multi", label: "Multi-AI" }, { id: "images", label: "Images" }, { id: "history", label: "History" },
    { id: "chatgpt", label: "ChatGPT", advanced: true }, { id: "slack", label: "Slack", advanced: true },
  ] },
  { key: "argus", label: "Argus", icon: "ring", gear: "settings:general", desc: "Argus and CRT Bot, voice, control and lessons", pages: [
    { id: "companion", label: "Stage" }, { id: "voicecontrol", label: "Voice" }, { id: "voice", label: "Voice Studio", advanced: true },
  ] },
  // The Camera page keeps its own tabs; the menu opens them with the camera-tab event.
  { key: "camera", label: "Camera", icon: "cam", gear: "camera:settings", desc: "Gestures, face and body, games, scan and record", pages: [
    { id: "camera", label: "Live", sub: "live" }, { id: "camera", label: "Gestures", sub: "gestures" }, { id: "camera", label: "Face & body", sub: "face" },
    { id: "camera", label: "Games", sub: "games" }, { id: "camera", label: "Scan & record", sub: "media" }, { id: "camera", label: "Calls", sub: "call", advanced: true },
  ] },
  { key: "code", label: "Code", icon: "code", gear: "settings:sync", desc: "Coding agents, browser tasks, the queue and workflows", pages: [
    { id: "code", label: "Sessions" }, { id: "browser", label: "Browser tasks" }, { id: "automation", label: "Queue & autopilot" }, { id: "workflows", label: "Workflows" },
    { id: "schedules", label: "Schedules", advanced: true }, { id: "github", label: "GitHub", advanced: true }, { id: "studio", label: "Developer", advanced: true },
  ] },
  { key: "library", label: "Library", icon: "book", gear: "settings:data", desc: "Projects, notes, documents, PDFs and the offline Library", pages: [
    { id: "projects", label: "Projects" }, { id: "notes", label: "Notes" }, { id: "documents", label: "Documents" }, { id: "pdf", label: "PDF reader" },
    { id: "library", label: "Offline Library" },
  ] },
  { key: "ai", label: "AI", icon: "ai", gear: "settings:account", desc: "Models, connections, usage and Improve", pages: [
    { id: "models", label: "Models" }, { id: "aimodels", label: "Get models" }, { id: "connections", label: "Connections" }, { id: "usage", label: "Usage" },
    { id: "analytics", label: "Spending" }, { id: "improve", label: "Improve" }, { id: "skills", label: "AI skills", advanced: true },
    { id: "aistatus", label: "AI status", advanced: true }, { id: "selfbuild", label: "Build itself", advanced: true },
  ] },
  { key: "system", label: "System", icon: "sys", gear: "settings:startup", desc: "Your server, the 24/7 worker, apps, downloads and storage", pages: [
    { id: "server", label: "Server" }, { id: "autonomy", label: "Autonomy" }, { id: "installs", label: "Apps" }, { id: "downloads", label: "Downloads" }, { id: "storage", label: "Storage" },
    { id: "pcsetup", label: "New PC setup", advanced: true }, { id: "developer", label: "Developer tools", advanced: true, dev: true },
  ] },
  { key: "settings", label: "Settings", icon: "gear", gear: "settings:general", desc: "Every setting in one place, with search", pages: [
    { id: "settings", label: "Settings" }, { id: "accounts", label: "Accounts" }, { id: "profile", label: "Profile" },
  ] },
];

/** The 8 hubs in the pill bar (Settings is the gear at the top right). */
export const BAR_HUBS = PILL_HUBS.filter((h) => h.key !== "settings");

export const pillHub = (key: HubKey): PillHub => PILL_HUBS.find((h) => h.key === key) as PillHub;

/** The hub a page lives in. Old links: Messages went to the Inbox (5.7). */
export function pillHubOf(page: string): PillHub | undefined {
  if (page === "messages") return pillHub("home");
  return PILL_HUBS.find((h) => h.pages.some((p) => p.id === page));
}

/** A hub's pages for the menu in this mode. A hidden page that is open right now still shows, so you see where you are. */
export function pillPages(hub: PillHub, advanced: boolean, devMode: boolean, current?: string): PillPage[] {
  return hub.pages.filter((p) => (!p.dev || devMode) && (!p.advanced || advanced || (p.id === current && !p.sub)));
}

/** The pill tabs under the header: one per page (Camera's sections stay on the Camera page, so it shows none). */
export function pillTabs(hub: PillHub, advanced: boolean, devMode: boolean, current?: string): PillPage[] {
  const tabs = pillPages(hub, advanced, devMode, current).filter((p) => !p.sub);
  return tabs.length > 1 ? tabs : [];
}

/** The entry to mark as "you are here" (Camera: its first section, since the page keeps its own tab). */
export function isCurrent(p: PillPage, hub: PillHub, page: string): boolean {
  return p.id === page && hub.pages.find((x) => x.id === page) === p;
}

/** Ctrl+1..9: the 9 hubs' first pages (Home is 1, Settings 9). */
export function pillNav(): { id: Page; label: string }[] {
  return PILL_HUBS.map((h) => ({ id: h.pages[0].id, label: h.label }));
}

/** Every page for Ctrl+K, named "Hub: Page", in either mode (Simple only folds the menu). */
export function pillPalette(devMode: boolean): { id: Page; label: string }[] {
  const out: { id: Page; label: string }[] = [];
  const seen = new Set<string>();
  for (const h of PILL_HUBS) for (const p of h.pages) {
    if (p.sub || (p.dev && !devMode) || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ id: p.id, label: p.label === h.label ? h.label : `${h.label}: ${p.label}` });
  }
  if (!seen.has("camera")) out.push({ id: "camera", label: "Camera" });
  return out;
}
