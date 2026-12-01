// 5.5: pages grouped into hubs. The sidebar lists hubs; a hub with several
// pages shows tabs at the top. Page ids stay the same, so every existing link
// (NAVIGATE events, Ctrl+number, notifications) keeps working.
import type { Page } from "../components/Sidebar";

export interface Hub {
  /** First page: what the sidebar opens and highlights. */
  id: Page;
  label: string;
  icon: string;
  /** Shown only in Advanced mode. */
  advanced?: boolean;
  tabs?: { id: Page; label: string; icon?: string }[];
}

export const HUBS: Hub[] = [
  { id: "overview", label: "Overview", icon: "◈" },
  { id: "chat", label: "AI Chat", icon: "✦" },
  // 5.6.11: Messages was hidden; 5.7 (N74) gives the spot to the Inbox (everything that needs you).
  { id: "inbox", label: "Inbox", icon: "📥" },
  { id: "projects", label: "Projects", icon: "▤" },
  { id: "documents", label: "Documents", icon: "✎" },
  // 5.7: ElevenLabs Voice Studio.
  { id: "voice", label: "Voice Studio", icon: "🎙" },
  {
    id: "automation",
    label: "Automation",
    icon: "⟳",
    tabs: [
      { id: "automation", label: "Queue & autopilot", icon: "⟳" },
      { id: "workflows", label: "Workflows", icon: "⧉" },
    ],
  },
  {
    id: "usage",
    label: "Usage & Stats",
    icon: "▥",
    tabs: [
      { id: "usage", label: "Limits & resets", icon: "⏳" },
      { id: "analytics", label: "Spending & charts", icon: "▥" },
    ],
  },
  {
    id: "connections",
    label: "AI & Setup",
    icon: "⇄",
    tabs: [
      { id: "connections", label: "Connections", icon: "⇄" },
      { id: "models", label: "Local models", icon: "⬢" },
      { id: "server", label: "Private server guide", icon: "🛡" },
    ],
  },
  {
    // 5.6.4: its own page. Apps, AI models (Ollama + Hugging Face) and AI skills (skillsmp.com).
    id: "installs",
    label: "Installs",
    icon: "⤓",
    tabs: [
      { id: "installs", label: "Apps", icon: "⤓" },
      { id: "aimodels", label: "AI models", icon: "⬢" },
      { id: "skills", label: "AI skills", icon: "✦" },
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
    { id: "roadmap", label: "Roadmap", icon: "⛳" },
  ],
};

const ALL = [...HUBS, NEWS_HUB];

/** The hub a page belongs to (Multi-AI lives inside AI Chat). */
export function hubOf(page: Page): Hub | undefined {
  if (page === "multi" || page === "images") return HUBS.find((h) => h.id === "chat");
  if (page === "github") return HUBS.find((h) => h.id === "accounts");
  return ALL.find((h) => h.id === page || h.tabs?.some((t) => t.id === page));
}

/** Sidebar entries for the current mode. */
export function visibleHubs(advanced: boolean): Hub[] {
  return HUBS.filter((h) => advanced || !h.advanced);
}
