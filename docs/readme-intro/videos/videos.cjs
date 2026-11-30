// The three README brag videos as scene lists. 120 BPM (beat 0.5 s); every cut is on a beat.
// Shared by render.cjs (pictures) and music.cjs (soundtrack).
const END = { tag: "Every AI. One destination.", pills: ["100% free", "Windows", "macOS", "Android"], url: "github.com/AidenStickel/Omnex" };

module.exports = {
  launch: {
    dur: 31.5, poster: 6.6,
    scenes: [
      { t0: 0, t1: 4, kind: "stamps", lines: ["Claude.", "ChatGPT.", "Local models."], at: [0, 0.5, 1.0], final: "Every AI. One destination.", finalAt: 2.0 },
      { t0: 4, t1: 8.5, kind: "app", img: "overview", kicker: "Command center", title: "Every AI on your computer, at a glance", sub: "Chats, tasks, limits and devices.", z: [1, 1.07], focus: [0.5, 0.35] },
      { t0: 8.5, t1: 13, kind: "app", img: "chat-open", side: "right", kicker: "AI Chat", title: "Claude, ChatGPT and local models in one chat", sub: "Use the plans you already pay for.", z: [1, 1.08], focus: [0.55, 0.5] },
      { t0: 13, t1: 17.5, kind: "app", img: "handoff", kicker: "New · Continue where you left off", title: "Pick up any Claude Code, Codex or ChatGPT chat", sub: "Its context comes with it.", z: [1.04, 1.22], focus: [0.42, 0.42] },
      { t0: 17.5, t1: 22, kind: "app", img: "skills", side: "right", kicker: "Installs", title: "AI models and skills, one click away", sub: "Hugging Face models. Claude Code skills.", z: [1, 1.08], focus: [0.5, 0.3] },
      { t0: 22, t1: 26.5, kind: "phones", imgs: ["1-home", "6-tasks"], kicker: "Omnex Companion App", title: "Your PC, in your pocket", sub: "Chat, approve tasks, watch limits." },
      { t0: 26.5, t1: 31.5, kind: "end", ...END },
    ],
  },
  tour: {
    dur: 44, poster: 9.4,
    scenes: [
      { t0: 0, t1: 4, kind: "stamps", lines: ["Chat.", "Automate.", "Create.", "Install."], at: [0, 0.5, 1.0, 1.5], final: "Every feature, in one tour.", finalAt: 2.0 },
      ...[
        ["overview", "Command center", "Everything at a glance", [0.5, 0.3]],
        ["chat-open", "AI Chat", "Every model in one chat", [0.55, 0.45]],
        ["multi", "Multi-AI compare", "Ask several AIs at once", [0.4, 0.3]],
        ["handoff", "Continue where you left off", "Bring chats over with their context", [0.42, 0.42], [1.05, 1.2]],
        ["workflows", "Visual workflows", "Chain AI steps on a canvas", [0.55, 0.65]],
        ["automation", "Queue & autopilot", "Long jobs run on their own", [0.45, 0.3]],
        ["documents", "Documents", "Write and edit with any AI", [0.45, 0.3]],
        ["images", "Images", "Make images from a prompt", [0.45, 0.35]],
        ["aimodels", "AI models", "Download models from Hugging Face", [0.5, 0.3]],
        ["skills", "AI skills", "Skills for Claude Code and Codex", [0.5, 0.35]],
        ["models", "Local AI", "Run models on your own PC", [0.5, 0.35]],
        ["usage", "Limits & resets", "See when every plan resets", [0.4, 0.35]],
        ["server", "Private server", "Sync PC, Mac and phone privately", [0.4, 0.3]],
        ["settings", "Make it yours", "Simple or Advanced, your theme", [0.45, 0.3]],
      ].map(([img, kicker, title, focus, z], i) => ({ t0: 4 + i * 2.5, t1: 6.5 + i * 2.5, kind: "app", img, kicker, title, focus, z: z || [1, 1.06], side: i % 2 ? "right" : "left", quick: true })),
      { t0: 39, t1: 44, kind: "end", ...END },
    ],
  },
  mobile: {
    dur: 29, poster: 6.4, polished: true,
    scenes: [
      { t0: 0, t1: 4, kind: "phones", fan: true, imgs: ["9-home-bento", "1-home", "10-stats-light"], kicker: "Omnex Companion App", title: "Your PC, in your pocket", hookText: 0.6 },
      { t0: 4, t1: 8, kind: "phones", imgs: ["1-home"], kicker: "Home", title: "Your PC, tasks and limits at a glance", sub: "Live over Tailscale, or synced." },
      { t0: 8, t1: 12, kind: "phones", side: "right", imgs: ["2-chats", "3-conversation"], kicker: "Chat", title: "Talk to any model on your PC", sub: "Local ones too." },
      { t0: 12, t1: 16, kind: "phones", imgs: ["6-tasks", "13-tasks-sand"], kicker: "Tasks", title: "Approve, pause and queue tasks", sub: "Right from your phone." },
      { t0: 16, t1: 20, kind: "phones", side: "right", imgs: ["5-stats", "10-stats-light"], kicker: "Stats", title: "Every dollar and token, tracked", sub: "Budgets and spending by day." },
      { t0: 20, t1: 24, kind: "phones", imgs: ["8-notifications"], kicker: "Notifications", title: "Know the moment a task finishes", sub: "Usage alerts and updates too." },
      { t0: 24, t1: 29, kind: "end", tag: "Omnex Companion App", pills: ["Free", "Android", "Works with Windows and Mac"], url: "github.com/AidenStickel/Omnex" },
    ],
  },
};
