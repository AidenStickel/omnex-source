// New PC setup (2026-12-26): Installs items a new computer needs that the main catalog didn't list yet.
// Kept apart from installCatalog.ts for the N200 file-size cap; installCatalog.ts merges them in.
// npm tools install with one click through src-tauri/src/installs/npm.rs (fixed package list, checked on
// registry.npmjs.org 2026-12-26). Graphics drivers are links to the maker's page only.
import type { InstallInfo } from "./installCatalog";

export const SETUP_ITEMS: InstallInfo[] = [
  {
    id: "opencode", name: "OpenCode", icon: "opencode", level: "optional", category: "dev", kind: "app", recommendedRank: 32, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 100_000_000, license: "MIT",
    npm: "@opencode/cli",
    tagline: "Open-source coding agent that works with many AI providers, in the Code page.",
    about: "OpenCode runs in the Code page through the Agent Client Protocol (opencode acp). It can use your own provider accounts or a local model. Omnex installs the current npm package, @opencode/cli; the old name opencode-ai is retired.",
    unlocks: ["OpenCode sessions in the Code page", "Ask mode: OpenCode asks before edits and commands"],
    steps: ["Install Node.js first.", "Click Install: Omnex runs npm install --global @opencode/cli.", "Open the Code page and pick OpenCode as the agent.", "Sign in to a provider when OpenCode asks."],
    winCommand: "npm install -g @opencode/cli",
    macCommand: "npm install -g @opencode/cli",
    needs: ["node"],
    page: { id: "code", label: "Open the Code page" },
  },
  {
    id: "pi", name: "Pi coding agent", icon: "pi", level: "optional", category: "dev", kind: "app", recommendedRank: 33, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 30_000_000, license: "MIT",
    npm: "@earendil-works/pi-coding-agent pi-acp",
    tagline: "A small, fast coding agent; pi-acp connects it to the Code page.",
    about: "Pi (@earendil-works/pi-coding-agent) plus pi-acp, its Agent Client Protocol bridge. Pi has no approval step of its own, so Omnex adds an ask-first extension to each session. Pi needs Node.js 22.19 or newer.",
    unlocks: ["Pi sessions in the Code page", "Pi with a local model from LM Studio or Ollama"],
    steps: ["Install Node.js (22.19 or newer) first.", "Click Install: Omnex installs both packages with npm.", "Open the Code page and pick Pi as the agent."],
    winCommand: "npm install -g @earendil-works/pi-coding-agent pi-acp",
    macCommand: "npm install -g @earendil-works/pi-coding-agent pi-acp",
    needs: ["node"],
    page: { id: "code", label: "Open the Code page" },
  },
  {
    id: "gemini-cli", name: "Gemini CLI", icon: "gemini-cli", level: "optional", category: "ai", kind: "app", recommendedRank: 37, free: true, openSource: true, needsAccount: true, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 125_000_000, license: "Apache-2.0",
    npm: "@google/gemini-cli",
    tagline: "Google's Gemini in your terminal and in the Code page, with your Google account.",
    about: "Gemini CLI (@google/gemini-cli) signs in with your Google account. Omnex runs it in the Code page and lists it in the model picker once it is set up. It needs Node.js 20 or newer.",
    unlocks: ["Gemini CLI sessions in the Code page", "Gemini (your account) in AI Chat once signed in"],
    steps: ["Install Node.js first.", "Click Install: Omnex runs npm install --global @google/gemini-cli.", "Run gemini in a terminal once and sign in with Google.", "Open the Code page and pick Gemini CLI."],
    winCommand: "npm install -g @google/gemini-cli",
    macCommand: "npm install -g @google/gemini-cli",
    needs: ["node"],
    page: { id: "accounts", label: "Open Accounts" },
  },
  {
    id: "gpu-nvidia", name: "NVIDIA graphics driver", icon: "gpu-driver", level: "optional", category: "media", kind: "app", recommendedRank: 5, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows"], license: "Free (proprietary)",
    tagline: "Keeps local AI, voice and the camera fast on an NVIDIA card.",
    about: "Local models (LM Studio, llama.cpp, Ollama) and Voice mode run on the graphics card through its driver. A current driver gives the most speed and memory. Omnex links to NVIDIA's official driver page and never installs drivers itself.",
    unlocks: ["Full graphics card speed for local AI and voice"],
    steps: ["Open NVIDIA's driver page.", "Pick your card (or use the NVIDIA App) and install the Game Ready or Studio driver.", "Restart the PC, then scan again in New PC setup."],
  },
  {
    id: "gpu-amd", name: "AMD graphics driver", icon: "gpu-driver", level: "optional", category: "media", kind: "app", recommendedRank: 6, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows"], license: "Free (proprietary)",
    tagline: "Keeps local AI, voice and the camera fast on an AMD Radeon card.",
    about: "Local models run on AMD cards through Vulkan (LM Studio, llama.cpp) with the Adrenalin driver. Omnex links to AMD's official driver page and never installs drivers itself.",
    unlocks: ["Full graphics card speed for local AI and voice"],
    steps: ["Open AMD's driver page.", "Use Auto-Detect or pick your Radeon card and install AMD Software: Adrenalin Edition.", "Restart the PC, then scan again in New PC setup."],
  },
];
