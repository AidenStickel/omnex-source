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
    id: "wn-512",
    title: "What's new in Omnex 5.12: Massive Hotfix Update",
    body: "This update fixes or improves all 317 problems a full review of Omnex found, in every part of the app. A few things you'll notice are next. Use Next and Back, or Close tour anytime.",
  },
  {
    id: "wn-512-backups",
    title: "Restore a backup",
    body: "Settings → Backups can now restore a backup and restart. Your current data is kept as a backup too.",
    page: "settings",
  },
  {
    id: "wn-512-private",
    title: "Private details in browser tasks",
    body: "Browser → Setup: with Redact on (the default), emails, phone numbers and similar details are hidden from the AI and put back afterwards.",
    page: "browser",
    target: nav("Browser"),
  },
  {
    id: "wn-start",
    title: "Also new since 5.11",
    body: "Omnex in Chrome: Claude or ChatGPT does tasks in your own browser through the Omnex extension. Plus a Server page with Docker and Tailscale inside Omnex, live sync of your Claude and ChatGPT chats, and a Refresh button. Use Next and Back, or Close tour anytime.",
  },
  {
    id: "wn-browser",
    title: "The Browser page",
    body: "Install the Omnex extension in Setup, then start a task. Every step shows live; risky steps, purchases, sign-ins and blocked sites wait for you. Shortcuts, schedules and page watching are here too.",
    page: "browser",
    target: nav("Browser"),
  },
  {
    id: "wn-chat-browser",
    title: "Do it in the browser",
    body: "Type a task in AI Chat and press the compass button: the browser does it while you watch the steps above the composer.",
    page: "chat",
    target: '[aria-label="Do it in the browser"]',
  },
  {
    id: "wn-refresh",
    title: "Refresh everything",
    body: "This button (or F5) refreshes sync, plan usage, AI status, sessions, installs, the phone link and the browser at once.",
    target: '[aria-label="Refresh everything"]',
  },
  {
    id: "wn-code",
    title: "The Code page",
    body: "Code sits next to Chat. The top half of the panel lists your environments; the bottom half lists the chosen environment's sessions, with a dot for running, waiting for you or idle.",
    page: "code",
    target: ".code-page .cx-side",
  },
  {
    id: "wn-menu",
    title: "One Menu button for every page",
    body: "Chat and Code share this panel. The big Menu button opens every page; press Ctrl+M for it anytime. Settings → Appearance changes the look and the menu.",
    page: "code",
    target: ".code-page .cx-menubtn",
  },
  {
    id: "wn-envs",
    title: "Environments",
    body: "New environment adds a folder you pick or creates one where you choose. Omnex also finds the projects Claude Code and Codex already use and keeps them in sync.",
    page: "code",
    target: ".code-page .cx-acts",
  },
  {
    id: "wn-start-task",
    title: "Start a session",
    body: "Describe the task and pick how much the agent may do: Ask, Accept edits, Plan or Auto. More options picks the agent, account, model and effort. Every session gets its own worktree.",
    page: "code",
    target: ".code-page .cx-composer",
  },
  {
    id: "wn-panels",
    title: "Review, run and ship",
    body: "Changes shows the diff with line comments and undo; Terminal, Files, Run and preview, Tests, Pull request and Instructions sit next to it.",
    page: "code",
    target: ".code-page .cx-panels",
  },
  {
    id: "wn-tools",
    title: "Skills and connectors per project (5.10.1)",
    body: "The plug button gives this project its own skills, which Claude Code and Codex load only here. You can also turn any of your skills or connectors off for this project.",
    page: "code",
    target: '.code-page [title="Skills and connectors for this project"]',
  },
  {
    id: "wn-look",
    title: "Ten looks, ten menus",
    body: "Pick the layout of the Chat and Code panel and the design of the Menu here, or change single parts of a look.",
    page: "settings",
  },
];

export const TOUR: TourStep[] = [
  {
    id: "welcome",
    title: "Welcome to Omnex",
    body: "Omnex puts every AI you use in one place: your Claude and ChatGPT subscriptions, API keys and free local models on this computer. This tour shows every feature, one at a time. Use Next and Back, or Skip tutorial anytime. You can restart it with the ? button.",
  },
  {
    id: "pills",
    title: "Hubs on top",
    body: "Every page lives in one of nine hubs: Home, Chat, Argus, Camera, Code, Library, AI and System in the pill bar, and Settings behind the gear. Point at a hub to see its pages in a menu under it, or click it to open its first page. Inside a hub, its pages are pill tabs under the title. Ctrl+1 to Ctrl+9 open the hubs, and Ctrl+K searches everything.",
    page: "overview",
    target: ".px-bar",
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
    id: "improve",
    title: "Improve",
    body: "One button makes your home AI and Omnex better until you press Stop. It tries one small change at a time, tests it against what you use now, and keeps it only when the tests prove it better. Home AI changes go live alone; Omnex code waits for your OK. Every change shows its proof and an Undo button.",
    page: "improve",
    target: nav("Improve"),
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
    id: "library",
    title: "Installs: Library",
    body: "Offline knowledge for you and your home AI. Browse and download the whole Kiwix catalog (Wikipedia, Stack Exchange, code docs, repair guides, books), and search public datasets and archive tools.",
    page: "library",
    target: '[role="tab"][aria-selected="true"]',
  },
  {
    id: "server",
    title: "Server",
    body: "Your own sync server in one place: install and run Docker and Tailscale from Omnex (no other apps to open), set up the server, the phone link, backups and tracking with alerts. Pick one of five looks in Settings → Appearance.",
    page: "server",
    target: nav("Server"),
  },
  {
    id: "developer",
    title: "Developer",
    body: "Developer Studio edits code in folders you allow, shows every change as a diff before saving, and runs Git, commands, tests and AI code review.",
    page: "studio",
    target: nav("Developer"),
    advanced: true,
  },
  {
    id: "settings",
    title: "Settings",
    body: "Settings are groups you open with a click, with a search box: General, Appearance (Carbon Pro or Light, and the Chat and Code looks), Account & sync, Live sync, Privacy & spending, Updates & about, and Data. Your server, phone and other PCs live on the Server page.",
    page: "settings",
    target: nav("Settings"),
  },
  {
    id: "devices",
    title: "Your devices and updates",
    body: "Omnex updates itself from GitHub (every update is signature-checked). Server → Phone and PCs lists every device on your account and can update all of them to the same version in one click.",
    page: "server",
    target: nav("Server"),
  },
  {
    id: "phone",
    title: "Omnex Mobile",
    body: "The Android app chats with your PC's models, shows every statistic, controls tasks and your PC, and sends push alerts. Turn it on in Server → Phone and PCs.",
    page: "server",
  },
  {
    id: "advanced",
    title: "Simple and Advanced mode",
    body: "Simple mode shows the essentials. Advanced adds Developer Studio, the Advanced settings (Multi-AI defaults and diagnostics) and more detail. Switch here or press Ctrl+Shift+A. Each device chooses its own.",
    target: '[aria-label="Advanced mode"]',
  },
  {
    // N199: the new menu (behind a setting for one release) and the search box that reaches everything.
    id: "places",
    title: "Seven places, one search",
    body: "Settings → General → Seven places groups every page into Home, Chat, Build, Know, Browse, My AI and Settings: click a place, then a page. Press Ctrl+K anytime to search every page, chat and command.",
    page: "settings",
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
