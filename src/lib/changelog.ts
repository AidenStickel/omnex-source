// What's New content. Newest first. Add an entry for every release; the
// What's New tab opens automatically the first time a new version launches.

export interface ReleaseNote {
  version: string;
  date: string; // ISO date
  title: string;
  highlights: string[];
  fixes?: string[];
}

export const CHANGELOG: ReleaseNote[] = [
  {
    version: "4.3.0",
    date: "2026-11-27",
    title: "Memory, knowledge and new themes",
    highlights: [
      "Three new themes from the design directions: Aurora Glass (frosted glass over northern lights), Bento Board (tiles and lime) and Synthwave Command (neon sunset). Pick one in Settings → Appearance.",
      "Knowledge base: add documents to a project. Chats include the most relevant passages automatically, labeled as reference data and never as instructions.",
      "Search documents by keyword or by meaning. Meaning search uses a local Ollama embedding model, so documents never leave your PC.",
      "Conversation summaries (≡ Summary): summarize with any model, or make a quick summary with no AI. When older messages no longer fit, the summary carries the context to the next model.",
      "Global memory: facts and preferences shared across every project and model (Projects → 🌐 Global memory).",
      "Memory permissions: each memory can go to any model, local models only, or never be sent. Projects can keep document excerpts away from cloud models.",
      "Offline projects only allow local models, even when the rest of Omnex is online.",
    ],
  },
  {
    version: "4.2.0",
    date: "2026-11-27",
    title: "Workspaces and history",
    highlights: [
      "Projects: give each project its own instructions, default model and settings. Pick the active project at the top of the chat list, and new chats go there.",
      "Project memory: record decisions, requirements and progress, and Omnex adds them to every chat in the project. Use \"✚ memory\" on any message to save it.",
      "Search every message you've ever sent or received, across all projects, with highlighted matches.",
      "Branch a conversation from any message (⑂) to try a different direction without losing the original.",
      "Import your ChatGPT and Claude history from their data exports (.zip or conversations.json). Importing twice skips duplicates.",
      "Snapshots save a project at a milestone. Export and restore projects as .omnex.json files (API keys are never included).",
      "Automatic daily backups of the Omnex database (the newest 7 are kept), plus Back up now in Settings.",
    ],
  },
  {
    version: "4.1.0",
    date: "2026-11-27",
    title: "Unified chat",
    highlights: [
      "Chat with real AI: Claude (Anthropic API), ChatGPT (OpenAI API), Gemini, OpenRouter, Mistral and DeepSeek in the cloud, plus Ollama and LM Studio on your PC.",
      "Omnex detects Ollama and LM Studio automatically. Connections shows what's running, which models are installed, and lets you test each provider.",
      "Switch models mid-conversation. The new model gets the earlier messages as context, and a divider marks the switch.",
      "Attach text, code and image files to a message (📎). Images go to models that accept them.",
      "Privacy firewall: before a cloud request, Omnex checks for emails, phone numbers, SSNs, card numbers, API keys, medical record numbers and dates of birth, and asks first. You can redact them with one click.",
      "Emergency offline switch in the sidebar blocks every cloud request instantly. Local models keep working.",
      "Monthly cloud budget ($5 by default, change it in Settings). Each reply shows tokens and cost, and Analytics shows this month's usage.",
      "Context meter under the composer shows how full the model's context window is.",
    ],
  },
  {
    version: "4.0.0",
    date: "2026-11-27",
    title: "Windows foundation",
    highlights: [
      "New Omnex desktop app (Tauri 2 + React) with sidebar navigation for Overview, Chat, Projects, Automation, Local Models, Connections, Analytics and Settings.",
      "Logo intro with a synthesized startup sound. Turn either off in Settings.",
      "Chat with a built-in mock AI that streams, stops and regenerates, with history saved to a local SQLite database.",
      "Split view: two chats side by side, each with its own model. Open extra Omnex windows from the Chat toolbar.",
      "Delete one conversation or all of them, with confirmation.",
      "API keys are stored in Windows Credential Manager. Only a reference is kept in the database.",
      "In-app updates from GitHub Releases, signed and verified before install.",
      "What's New tab and a hidden Developer mode (tap the version in Settings 7 times).",
    ],
  },
];

export const LATEST = CHANGELOG[0];
