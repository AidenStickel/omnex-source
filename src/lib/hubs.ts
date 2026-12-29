// 5.5: pages grouped into hubs. The sidebar lists hubs; a hub with several
// pages shows tabs at the top. Page ids stay the same, so every existing link
// (NAVIGATE events, Ctrl+number, notifications) keeps working.
import type { Page } from "../components/Sidebar";
// N199: the seven places, a second menu layout behind the `navPlaces` setting. The functions below take
// `places` (default false = the classic hubs), so callers that pass nothing behave as before.
import { PLACES } from "./places.ts";

export interface Hub {
  /** First page: what the sidebar opens and highlights. */
  id: Page;
  label: string;
  icon: string;
  /** Shown only in Advanced mode. */
  advanced?: boolean;
  /** N199: a tab with `advanced` shows in the menu only in Advanced mode (used by the seven places). */
  tabs?: { id: Page; label: string; icon?: string; advanced?: boolean }[];
}

export const HUBS: Hub[] = [
  { id: "overview", label: "Overview", icon: "◈" },
  { id: "chat", label: "AI Chat", icon: "✦" },
  // 5.10 (N154): agent coding sessions in your environments.
  { id: "code", label: "Code", icon: "⌨" },
  // 5.11 (N157–N167): the AI does tasks in your own browser through the Omnex extension.
  { id: "browser", label: "Browser", icon: "🌐" },
  // 5.9 (N92): every chat from every AI in one list.
  { id: "history", label: "History", icon: "🕘" },
  // 5.6.11: Messages was hidden; 5.7 (N74) gives the spot to the Inbox (everything that needs you).
  {
    id: "inbox",
    label: "Inbox",
    icon: "📥",
    // 5.9: Slack in Omnex (its web app, themed, plus AI tools).
    tabs: [
      { id: "inbox", label: "Inbox", icon: "📥" },
      { id: "slack", label: "Slack", icon: "#" },
    ],
  },
  { id: "projects", label: "Projects", icon: "▤" },
  {
    id: "documents",
    label: "Documents",
    icon: "✎",
    // 5.9: PDF reader with highlights.
    tabs: [
      { id: "documents", label: "Documents", icon: "✎" },
      { id: "pdf", label: "PDF reader", icon: "📕" },
    ],
  },
  // 5.8.4 (N127): notes that sync live to every device.
  { id: "notes", label: "Notes", icon: "🗒" },
  // Voice page (Concept 3 "Launcher"): everything about voice control in one place.
  { id: "voicecontrol", label: "Voice", icon: "🎤" },
  // 5.7: ElevenLabs Voice Studio.
  { id: "voice", label: "Voice Studio", icon: "🎙" },
  // Companion: the desktop companion and all its settings.
  { id: "companion", label: "Companion", icon: "✧" },
  // Camera: the webcam for the companion (sees you, show-and-ask, scan, record, calls).
  { id: "camera", label: "Camera", icon: "◉" },
  {
    id: "automation",
    label: "Automation",
    icon: "⟳",
    tabs: [
      { id: "automation", label: "Queue & autopilot", icon: "⟳" },
      { id: "workflows", label: "Workflows", icon: "⧉" },
      // 5.9: scheduled prompts and exports, prompt library for the CLIs.
      { id: "schedules", label: "Schedules", icon: "⏰" },
    ],
  },
  // 5.15 (N190): one button that keeps making your home AI and Omnex better until you press Stop.
  // N208: Build itself (Omnex Next) shares the hub: one toggle that improves a separate copy of Omnex nonstop.
  {
    id: "improve",
    label: "Improve",
    icon: "↗",
    tabs: [
      { id: "improve", label: "Improve", icon: "↗" },
      { id: "selfbuild", label: "Build itself", icon: "⟲" },
    ],
  },
  {
    id: "usage",
    label: "Usage & Stats",
    icon: "▥",
    tabs: [
      { id: "usage", label: "Limits & resets", icon: "⏳" },
      { id: "analytics", label: "Spending & charts", icon: "▥" },
      // 5.9: speed, errors, headroom and vendor status pages.
      { id: "aistatus", label: "AI status", icon: "◉" },
      // 5.9 (N95): last week on one page.
      { id: "report", label: "Weekly report", icon: "📋" },
      // 5.12: drives and folder sizes (was unreachable).
      { id: "storage", label: "Storage", icon: "◔" },
    ],
  },
  {
    id: "connections",
    label: "AI & Setup",
    icon: "⇄",
    tabs: [
      { id: "connections", label: "Connections", icon: "⇄" },
      { id: "models", label: "Local models", icon: "⬢" },
    ],
  },
  // 5.11: everything about your own sync server: Docker, Tailscale, setup, phone link, backups, tracking.
  { id: "server", label: "Server", icon: "🛡" },
  // Autonomy (2026-12-28): the 24/7 worker, Stop, approvals, backups and Omnex Lab.
  { id: "autonomy", label: "Autonomy", icon: "⟲" },
  {
    // 5.6.4: its own page. Apps, AI models (Ollama + Hugging Face) and AI skills (skillsmp.com).
    id: "installs",
    label: "Installs",
    icon: "⤓",
    tabs: [
      { id: "installs", label: "Apps", icon: "⤓" },
      // New PC setup: one scan, the recommended order, one-click installs.
      { id: "pcsetup", label: "New PC setup", icon: "✓" },
      { id: "aimodels", label: "AI models", icon: "⬢" },
      { id: "skills", label: "AI skills", icon: "✦" },
      { id: "library", label: "Library", icon: "📚" },
      // Downloads (Concept 1 "Steam Strip"): everything Omnex downloads, one at a time.
      { id: "downloads", label: "Downloads", icon: "⇩" },
    ],
  },
  // 5.6.10: GitHub & skills left Developer (skills live in Installs → AI skills; GitHub sign-in in Accounts).
  { id: "studio", label: "Developer", icon: "⌨", advanced: true },
  // 5.6.10: one place to sign in to GitHub, ChatGPT, Claude and your Omnex account.
  { id: "accounts", label: "Accounts", icon: "◉" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

/** Bottom of the sidebar. */
export const NEWS_HUB: Hub = {
  id: "whatsnew",
  label: "What's New",
  icon: "✸",
  tabs: [
    { id: "whatsnew", label: "What's New", icon: "✸" },
  ],
};

const ALL = [...HUBS, NEWS_HUB];

/** The hub a page belongs to (Multi-AI lives inside AI Chat). N199: with `places`, the place it lives in. */
export function hubOf(page: Page, places = false): Hub | undefined {
  if (places) return PLACES.find((p) => p.tabs.some((t) => t.id === page));
  if (page === "multi" || page === "images") return HUBS.find((h) => h.id === "chat");
  if (page === "github") return HUBS.find((h) => h.id === "accounts");
  return ALL.find((h) => h.id === page || h.tabs?.some((t) => t.id === page));
}

/** Sidebar entries for the current mode. N199: with `places`, the seven places (always all seven). */
export function visibleHubs(advanced: boolean, places = false): Hub[] {
  if (places) return PLACES;
  return HUBS.filter((h) => advanced || !h.advanced);
}

/** Pages that can't be hidden from the menu, so you can always get back. */
export const ALWAYS_SHOWN: Page[] = ["settings", "chat"];

function list(raw: string): string[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** 5.8.4 (N130): hubs in your order; new hubs keep their standard place. Hidden ones are left out unless `withHidden`. */
export function arrangeHubs(hubs: Hub[], orderRaw: string, hiddenRaw: string, withHidden = false): Hub[] {
  const order = list(orderRaw);
  const hidden = new Set(list(hiddenRaw).filter((id) => !ALWAYS_SHOWN.includes(id as Page)));
  const rank = (h: Hub, i: number) => {
    const at = order.indexOf(h.id);
    if (at >= 0) return at;
    // Not in your saved order (a newer hub): place it after the saved hub that precedes it in the standard order.
    for (let j = i - 1; j >= 0; j--) {
      const k = order.indexOf(hubs[j].id);
      if (k >= 0) return k + 0.5;
    }
    return -0.5;
  };
  const sorted = hubs.map((h, i) => ({ h, r: rank(h, i), i })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.h);
  return withHidden ? sorted : sorted.filter((h) => !hidden.has(h.id));
}

export function hiddenSet(hiddenRaw: string): Set<string> {
  return new Set(list(hiddenRaw).filter((id) => !ALWAYS_SHOWN.includes(id as Page)));
}

/** 5.12: every page the command palette can open, in this mode: hub pages and tabs, the AI Chat modes, What's New, and Developer tools. */
export function palettePages(advanced: boolean, devMode: boolean, places = false): { id: Page; label: string }[] {
  const out: { id: Page; label: string }[] = [];
  // N199: with seven places, Ctrl+K finds every page in either mode (Simple mode only folds the menu), named "Place: Page".
  const classic = places ? [] : [...visibleHubs(advanced), NEWS_HUB];
  if (places) for (const p of PLACES) for (const t of p.tabs) out.push({ id: t.id, label: t.label === p.label ? p.label : `${p.label}: ${t.label}` });
  for (const h of classic) {
    for (const t of h.tabs ?? [{ id: h.id, label: h.label }]) out.push({ id: t.id, label: t.label === h.label ? h.label : `${h.label}: ${t.label}` });
    if (h.id === "chat") out.push({ id: "multi", label: "AI Chat: Multi-AI" }, { id: "images", label: "AI Chat: Images" });
  }
  if (devMode) out.push({ id: "developer", label: "Developer tools" });
  const seen = new Set<string>();
  return out.filter((p) => !seen.has(p.id) && seen.add(p.id));
}

/** All destinations for the current mode, including What's New and the hidden developer page.
 *  N199: with `places`, the seven places in their fixed order (Ctrl+1..7), and Arrange menu does not apply. */
export function allNav(devMode: boolean, advanced = true, menu?: { order: string; hidden: string }, places = false) {
  const hubs = places ? visibleHubs(advanced, true) : menu ? arrangeHubs(visibleHubs(advanced), menu.order, menu.hidden) : visibleHubs(advanced);
  const items: { id: Page; label: string; icon: string }[] = [
    ...hubs.map(({ id, label, icon }) => ({ id, label, icon })),
    { id: NEWS_HUB.id, label: NEWS_HUB.label, icon: NEWS_HUB.icon },
  ];
  if (devMode) items.push({ id: "developer", label: "Developer tools", icon: "⌘" });
  return items;
}
