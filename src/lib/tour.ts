// 5.6: the feature tutorial. Every feature of Omnex, one step at a time, in
// the order they appear. A step can open a page and highlight one element
// (a CSS selector); if the element isn't on screen the card still shows.
import type { Page } from "../components/Sidebar";

export interface TourStep {
  id: string;
  title: string;
  body: string;
  page?: Page;
  /** Element to highlight. */
  target?: string;
  /** Only shown when Advanced mode is on (those pages are hidden otherwise). */
  advanced?: boolean;
}

const nav = (label: string) => `nav [aria-label="${label}"]`;

/** 5.8 (N125): the guided tour of what's new. Shown from What's New (and offered after an update). */
export const WHATS_NEW_TOUR: TourStep[] = [
  {
    id: "wn-start",
    title: "What's new in Omnex 5.8.4",
    body: "A quick walk through what changed: Notes on every device, the phone's new powers, account health, and the Claude and ChatGPT features from 5.8. Use Next and Back, or Close tour anytime. You can take this tour again from What's New.",
  },
  {
    id: "wn-notes",
    title: "Notes on every device",
    body: "Jot an idea here or on your phone and it shows up on every device you're signed in on. Notes can hold checklists, pins and files, and Chat about this note starts a chat with it.",
    page: "notes",
    target: ".notes-head",
  },
  {
    id: "wn-arrange",
    title: "Arrange the menu",
    body: "Arrange menu lets you drag pages into your own order and hide the ones you don't use. Settings and AI Chat always stay.",
    page: "overview",
    target: ".nav-arrange-bar",
  },
  {
    id: "wn-health",
    title: "Account health",
    body: "Accounts → Health shows whether each Claude and ChatGPT account is signed in, which one did the work this week, how old your API keys are and when each device last checked in.",
    page: "accounts",
    target: ".acc-tabs",
  },
  {
    id: "wn-thinking",
    title: "Thinking control",
    body: "Pick how long the AI reasons before answering: Off, Low, Medium or High, per chat. Higher is slower and uses more of your plan. It works with Claude Code, Codex and API keys.",
    page: "chat",
    target: ".think-pick",
  },
  {
    id: "wn-temp",
    title: "Temporary chats",
    body: "Turn on Temporary before you start: the chat isn't kept after you leave it, never syncs to your other computers and doesn't use or make memories.",
    page: "chat",
    target: ".temp-btn",
  },
  {
    id: "wn-edit",
    title: "Edit and versions",
    body: "Hover any message you sent and click Edit to change it and ask again. Retry and Edit keep the earlier answers: flip between them with the ‹ 1 / 2 › arrows under an answer, and click Use this to bring an older one back.",
    page: "chat",
    target: ".composer",
  },
  {
    id: "wn-artifacts",
    title: "Artifacts and Canvas",
    body: "Answers are formatted like Claude and ChatGPT now. When an AI writes a web page, app or SVG, click Preview on the code to see it live in a side panel, sealed off from the internet and your files. Click Canvas on any answer or code to edit it together with the AI: select a part, ask for a change, undo, then save it to Documents.",
    page: "chat",
    target: ".messages",
  },
  {
    id: "wn-style",
    title: "Styles and follow-ups",
    body: "Pick a response style (Concise, Explanatory, Formal, Casual) or make your own from a sample of your writing. Under each new answer, tap a suggested follow-up to ask it.",
    page: "chat",
    target: ".composer",
  },
  {
    id: "wn-voice",
    title: "Voice mode",
    body: "Click the ◉ button to talk hands-free: Omnex listens, notices when you stop, sends it and reads the answer aloud, then listens again. Speech to text runs on this PC first.",
    page: "chat",
    target: ".composer",
  },
  {
    id: "wn-about",
    title: "About you",
    body: "Tell every AI about yourself once, in Settings → General → About you. Claude, ChatGPT and local AI all get it. Turn it off for one chat with the About you button at the top of that chat. Share it with Claude Code and Codex in the terminal too (their CLAUDE.md and AGENTS.md).",
    page: "settings",
  },
  {
    id: "wn-approve",
    title: "Approve agents from Omnex",
    body: "Turn on Approve from Omnex in the Inbox and Claude Code's permission prompts come here: Allow or Deny without going back to the terminal. If you don't answer, Claude Code asks in the terminal as usual.",
    page: "inbox",
    target: ".inbox-perms",
  },
  {
    id: "wn-connectors",
    title: "Connectors",
    body: "Give Claude Code and Codex your tools (GitHub, Notion, Linear, web pages, a folder) from Connections → Connectors. Add one once and it's set up for both, on every account.",
    page: "connections",
    target: ".connectors-card",
  },
  {
    id: "wn-look",
    title: "Carbon Pro",
    body: "Omnex has a new default look: flat charcoal panels, line icons instead of emoji and calmer colors. Change it anytime in Settings → Appearance.",
    page: "overview",
    target: ".sidebar",
  },
  {
    id: "wn-workspace",
    title: "Edit your workspace",
    body: "Click your workspace card and choose Edit workspace to set its name, initials and photo. It syncs to your other computers.",
    target: ".ws-card",
  },
  {
    id: "wn-live",
    title: "Usage for every account",
    body: "Live tokens and context now follow every Claude and ChatGPT account on this computer, each counted under its own account, including Claude Code you run in a terminal.",
    page: "usage",
    target: ".live-card",
  },
  {
    id: "wn-end",
    title: "That's what's new",
    body: "Take this tour again anytime from What's New. The full feature tutorial is still under the ? button.",
  },
];

export const TOUR: TourStep[] = [
  {
    id: "welcome",
    title: "Welcome to Omnex",
    body: "Omnex puts every AI you use in one place: your Claude and ChatGPT subscriptions, API keys and free local models on this computer. This tour shows every feature, one at a time. Use Next and Back, or Skip tutorial anytime. You can restart it with the ? button.",
  },
  {
    id: "overview",
    title: "Overview",
    body: "Your home screen: which AIs are ready, recent chats, this month's spending and whether automation is running. Click any card to jump to that part of Omnex.",
    page: "overview",
    target: nav("Overview"),
  },
  {
    id: "chat",
    title: "AI Chat",
    body: "Chat with any connected model. Your chats are saved on this computer and sync to your other devices. The list on the left has every conversation; search finds words inside them.",
    page: "chat",
    target: nav("AI Chat"),
  },
  {
    id: "chat-model",
    title: "Pick a model, or let Omnex pick",
    body: "Choose the model at the top of the chat. Auto picks one for each message using your rules, the price and whether it's local. Local models never leave this computer.",
    page: "chat",
    target: ".chat-main select, .chat-main .model-select",
  },
  {
    id: "chat-attach",
    title: "Attach files and images",
    body: "Attach text, code or images with the paperclip. Images go to models that can see them.",
    page: "chat",
    target: '[aria-label="Attach files"]',
  },
  {
    id: "chat-web",
    title: "Web research",
    body: "Turn on 🌐 Web and Omnex searches the web for your message, reads the top pages and the AI answers with numbered sources [1] you can check. It's off in offline mode.",
    page: "chat",
    target: '[aria-label="Web research"]',
  },
  {
    id: "chat-tools",
    title: "Templates and better prompts",
    body: "☰ inserts a saved prompt template. ✎ rewrites your prompt to be clearer using a local model, so nothing leaves this PC. Before you send, the cost preview shows roughly what the message will cost.",
    page: "chat",
    target: '[aria-label="Improve prompt"]',
  },
  {
    id: "chat-privacy",
    title: "Privacy firewall and budget",
    body: "Before anything goes to a cloud AI, Omnex checks it for passwords, keys and personal data and asks first. Your monthly budget is checked too. Set both in Settings → Privacy & Spending.",
    page: "chat",
    target: '[aria-label="Message"]',
  },
  {
    id: "chat-split",
    title: "Split view and extra windows",
    body: "Split view puts two chats side by side, for example to compare models, and can send one message to both. New window opens another Omnex window.",
    page: "chat",
    target: ".chat-main .toolbar",
  },
  {
    id: "multi",
    title: "Multi-AI",
    body: "Ask several models the same question at once, compare their answers, let them debate, or merge the best parts into one answer.",
    page: "multi",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "images",
    title: "Images",
    body: "Describe a picture and generate it, choosing per image: Local (free and private, Stable Diffusion WebUI or Forge on this computer) or Cloud (OpenAI with your key).",
    page: "images",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "projects",
    title: "Projects",
    body: "Group chats by project. Each project has its own memories (facts the AI remembers), knowledge documents the AI can quote with citations, a default model, and can be set to local-only.",
    page: "projects",
    target: nav("Projects"),
  },
  {
    id: "documents",
    title: "Documents",
    body: "Write with AI help: a Page like a word processor, or Blocks you can reorder like Notion. Select text and ask the AI to rewrite, expand, shorten or fix it; changes appear as tracked suggestions to accept or reject. Export to Word, PDF, Markdown or HTML.",
    page: "documents",
    target: nav("Documents"),
  },
  {
    id: "automation",
    title: "Automation",
    body: "Queue prompts as tasks that run on their own: in order, on a schedule, and automatically after a usage limit resets. Dry run rehearses without sending. Your phone can add tasks here too.",
    page: "automation",
    target: nav("Automation"),
  },
  {
    id: "autopilot",
    title: "Autopilot",
    body: "Paste or open your roadmap or update list: Omnex works through it one update at a time, waits when an AI is out of usage, and writes progress reports with what's done and what's next.",
    page: "automation",
    target: ".autopilot",
  },
  {
    id: "workflows",
    title: "Workflows: AI teams",
    body: "Build a team as boxes and arrows: Researcher → Writer → Reviewer, each with its own instructions and model. Start from a template, run it now, schedule it, or start it from your phone. Autonomy sets whether each step asks first.",
    page: "workflows",
    target: ".wf-canvas",
  },
  {
    id: "usage",
    title: "Usage & Stats: limits",
    body: "Which AIs are out of usage and exactly when they reset, with a live countdown. Omnex waits and resumes your queue by itself.",
    page: "usage",
    target: nav("Usage & Stats"),
  },
  {
    id: "analytics",
    title: "Usage & Stats: spending",
    body: "What you spent, per model, project and day, your monthly forecast against your budget, and how much free local models saved you.",
    page: "analytics",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "connections",
    title: "AI & Setup: connections",
    body: "Connect AIs here: sign in to Claude or ChatGPT to use your subscription, or add API keys. Keys are stored in Windows Credential Manager (or the Mac keychain) and sync end-to-end encrypted.",
    page: "connections",
    target: nav("AI & Setup"),
  },
  {
    id: "models",
    title: "AI & Setup: local models",
    body: "Run free AI models on this computer with Ollama or LM Studio: load them, tune speed and memory, and benchmark them. Browsing and downloading models is in Installs → AI models.",
    page: "models",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "installs",
    title: "Installs: apps",
    body: "Everything Omnex works with, what's installed on this computer, what each one unlocks and how to install it, from required to optional.",
    page: "installs",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "aimodels",
    title: "Installs: AI models",
    body: "Find and download AI models in one store: the live Hugging Face catalog, popular Ollama models with a check that they fit your memory, and the models already on this PC.",
    page: "aimodels",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "skills",
    title: "Installs: AI skills",
    body: "Over a million skills for Claude Code and Codex from skillsmp.com. Browse by category, read a skill and its files, and install it to either coding AI in one click.",
    page: "skills",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "server",
    title: "AI & Setup: private server guide",
    body: "Run your own sync server on a computer you own with Docker and Tailscale, step by step with live checks. Your data then syncs between your devices without any company's cloud.",
    page: "server",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "developer",
    title: "Developer",
    body: "Developer Studio edits code in folders you allow, shows every change as a diff before saving, and runs Git, tests and AI code review. GitHub & skills browses your repositories.",
    page: "studio",
    target: nav("Developer"),
    advanced: true,
  },
  {
    id: "settings",
    title: "Settings",
    body: "Everything is in tabs: General, Appearance (11 themes), Account & Server, Privacy & Spending, Mobile & Devices, and Advanced.",
    page: "settings",
    target: nav("Settings"),
  },
  {
    id: "devices",
    title: "Your devices and updates",
    body: "Omnex updates itself from GitHub (every update is signature-checked). Settings → Mobile & Devices lists every device on your account and can update all of them to the same version in one click.",
    page: "settings",
    target: '[role="tab"]',
  },
  {
    id: "phone",
    title: "Omnex Mobile",
    body: "The Android app chats with your PC's models, shows every statistic, controls tasks and your PC, and sends push alerts. Turn it on in Settings → Mobile & Devices.",
    page: "settings",
  },
  {
    id: "advanced",
    title: "Simple and Advanced mode",
    body: "Simple mode shows the essentials. Advanced adds Messages, Developer, a chat side panel with limits and your queue, more detail, and diagnostics. Switch here or press Ctrl+Shift+A. Each device chooses its own.",
    target: '[aria-label="Advanced mode"]',
  },
  {
    id: "offline",
    title: "Emergency offline switch",
    body: "One click blocks every cloud request: only local models and this computer work until you switch it back.",
    target: ".offline-toggle",
  },
  {
    id: "notifications",
    title: "Notifications and profile",
    body: "The bell collects alerts: tasks finished, usage back, spending warnings and updates. Next to it are your profile and Exit.",
    target: '[aria-label^="Notifications"]',
  },
  {
    id: "news",
    title: "What's New and the roadmap",
    body: "See what changed in each version and what's planned next.",
    target: nav("What's New"),
  },
  {
    id: "done",
    title: "You're all set",
    body: "That's every feature. Press the ? button at the bottom of the sidebar to take this tour again anytime.",
    target: '[aria-label="Feature tutorial"]',
  },
];

export const tourFor = (advanced: boolean) => TOUR.filter((s) => advanced || !s.advanced);
