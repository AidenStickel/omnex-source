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
