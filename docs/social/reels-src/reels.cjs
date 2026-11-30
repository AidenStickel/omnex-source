// The four Instagram reels (docs/social/reels-plan-and-captions.md v2) as scene lists.
// Scene lengths here are minimums; build-narration.cjs stretches each scene to fit its spoken line
// and snaps every cut to the reel's beat grid, writing timeline-<id>.json.
const VOICE = "x9b1bnjgFXIbqGZGZc6i"; // owner's "Product Promoter Male"
const END = { kind: "end", tag: "Free · link in bio", pills: ["100% free", "Windows", "macOS", "Android"] };

module.exports = {
  hype: {
    title: "Stop juggling 5 AI apps", bpm: 128, style: "hype",
    voice: { stability: 0.32, similarity_boost: 0.8, style: 0.55, use_speaker_boost: true, speed: 1.08 },
    scenes: [
      { min: 2.5, kind: "tabs", title: "STOP juggling\n5 AI apps", say: "Stop juggling five AI apps." },
      { min: 3.9, kind: "app", img: "chat-open", kicker: "AI Chat", title: "Claude + ChatGPT + Gemini + local AI", say: "Omnex puts Claude, ChatGPT, Gemini and local models in one app, and it uses the plans you already pay for.", focus: [[0.55, 0.55], [0.75, 0.6]], zoom: 1.05 },
      { min: 4, kind: "app", img: "multi", kicker: "Multi-AI", title: "Ask them all at once", say: "Ask several AIs the same question and compare the answers side by side.", focus: [[0.3, 0.45], [0.55, 0.45]], zoom: 1.15 },
      { min: 3.9, kind: "app", img: "usage", kicker: "Limits & resets", title: "Out of usage? It waits, then finishes your queue", say: "Hit a usage limit? It counts down to the reset and finishes your queue by itself.", focus: [[0.2, 0.4], [0.35, 0.45]], zoom: 1.15 },
      { min: 3.9, kind: "app", img: "handoff", kicker: "Continue where you left off", title: "Pick up any chat, context included", say: "Pick up any Claude Code, Codex or ChatGPT chat right where you left off.", focus: [[0.45, 0.42], [0.6, 0.45]], zoom: 1.25 },
      { min: 3.9, kind: "app", img: "skills", kicker: "Installs", title: "1M+ AI skills · Hugging Face models · one click", say: "Install AI models and over a million skills in one click.", focus: [[0.3, 0.35], [0.6, 0.4]], zoom: 1.1 },
      { min: 5, ...END, big: "100% FREE", say: "And it's a hundred percent free. Link in bio." },
    ],
  },
  calm: {
    title: "My entire AI setup", bpm: 90, style: "calm",
    voice: { stability: 0.62, similarity_boost: 0.8, style: 0.18, use_speaker_boost: true, speed: 0.94 },
    scenes: [
      { min: 3.5, kind: "glow", title: "my entire AI setup", say: "This is my entire AI setup." },
      { min: 3.9, kind: "app", img: "overview", kicker: "Command center", title: "Everything at a glance", say: "One calm home screen: my AIs, my tasks, my spending and my devices.", focus: [[0.3, 0.35], [0.6, 0.4]], zoom: 1.1 },
      { min: 3.9, kind: "app", img: "chat", kicker: "AI Chat", title: "Every model, one chat", say: "Every model I use lives in one chat, and it greets me when I sit down.", focus: [[0.5, 0.3], [0.5, 0.4]], zoom: 1.2 },
      { min: 3.9, kind: "app", img: "documents", kicker: "Documents", title: "Writing with tracked AI edits", say: "I write documents with AI edits I can accept or reject.", focus: [[0.3, 0.3], [0.5, 0.35]], zoom: 1.15 },
      { min: 3.9, kind: "app", img: "workflows", kicker: "Workflows", title: "Little AI teams on a schedule", say: "Little AI teams research and draft things for me on a schedule.", focus: [[0.4, 0.6], [0.6, 0.65]], zoom: 1.15 },
      { min: 3.9, kind: "phones", imgs: ["1-home"], kicker: "Omnex Companion App", title: "My PC, in my pocket", say: "And my phone keeps an eye on all of it." },
      { min: 5, ...END, big: "Omnex", say: "It's called Omnex. And it's completely free." },
    ],
  },
  pro: {
    title: "The AI workspace built for real work", bpm: 100, style: "pro",
    voice: { stability: 0.55, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true, speed: 1.0 },
    scenes: [
      { min: 3.5, kind: "app", img: "overview", kicker: "Omnex", title: "The AI workspace built for real work", say: "Omnex is the AI workspace built for real work.", focus: [[0.45, 0.4], [0.55, 0.45]], zoom: 1.0 },
      { min: 3.9, kind: "app", img: "projects", kicker: "Projects", title: "Instructions, memory and a knowledge base per project", say: "Give every project its own instructions, memory and knowledge base.", focus: [[0.3, 0.3], [0.45, 0.35]], zoom: 1.2 },
      { min: 3.9, kind: "app", img: "automation", kicker: "Automation", title: "Approval gates and cost caps", say: "Automate long tasks with approval gates and per-task cost caps.", focus: [[0.3, 0.45], [0.5, 0.5]], zoom: 1.15 },
      { min: 3.9, kind: "app", img: "analytics", kicker: "Analytics", title: "Spend by model, project and chat", say: "See spending by model, project and conversation, with a month-end forecast.", focus: [[0.3, 0.42], [0.7, 0.45]], zoom: 1.25 },
      { min: 3.9, kind: "app", img: "privacy", kicker: "Privacy", title: "Privacy firewall · offline switch", say: "A privacy firewall flags sensitive data before it leaves your machine.", focus: [[0.3, 0.68], [0.45, 0.72]], zoom: 1.35 },
      { min: 3.9, kind: "app", img: "server", kicker: "Your data", title: "Keys in your vault · sync on your own server", say: "API keys stay in your system's vault, and sync runs on a server you own.", focus: [[0.3, 0.35], [0.5, 0.4]], zoom: 1.15 },
      { min: 5, ...END, big: "Omnex", tag: "Free for Windows, Mac and Android", say: "Omnex. Free for Windows, Mac and Android." },
    ],
  },
  trailer: {
    title: "Every AI. One destination.", bpm: 70, style: "trailer",
    voice: { stability: 0.5, similarity_boost: 0.8, style: 0.45, use_speaker_boost: true, speed: 0.86 },
    scenes: [
      { min: 4, kind: "stars", title: "Every AI…", say: "Every AI… in one place." },
      { min: 3.9, kind: "stamps", lines: ["Claude.", "ChatGPT.", "Gemini.", "Your own machine."], say: "Claude. ChatGPT. Gemini. And models running on your own machine." },
      { min: 3.9, kind: "app", img: "workflows", kicker: "Workflows", title: "AI teams that work while you sleep", say: "Teams of AIs that plan, write and review… while you sleep.", focus: [[0.4, 0.6], [0.6, 0.62]], zoom: 1.15 },
      { min: 3.9, kind: "app", img: "images", kicker: "Research · Images", title: "Real sources. Images on your own PC.", say: "Research with real sources. Images, made on your own PC.", focus: [[0.35, 0.35], [0.5, 0.4]], zoom: 1.15 },
      { min: 3.9, kind: "phones", imgs: ["5-stats"], kicker: "Usage & cost", title: "Every token. Every dollar.", say: "Every token and every dollar, tracked." },
      { min: 3.9, kind: "app", img: "server", kicker: "Private server", title: "Your data, your server", say: "Your data, synced through a server you own.", focus: [[0.3, 0.35], [0.5, 0.4]], zoom: 1.15 },
      { min: 5, ...END, big: "Every AI. One destination.", say: "Omnex. Every AI. One destination." },
    ],
  },
  VOICE,
};
