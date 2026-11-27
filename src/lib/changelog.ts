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
