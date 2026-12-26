// What each install is, what it unlocks in Omnex and how to install it (5.2 Installs page).
// Detection happens in src-tauri/src/installs.rs; download pages are fixed there too.
import type { Page } from "../components/Sidebar";
import { SETUP_ITEMS } from "./installCatalogSetup.ts";

export type Level = "required" | "recommended" | "optional";
/** Purpose blocks (owner, 2026-12-24): AI & models, Voice, Coding & Game dev, Media, Remote & System. */
export type Category = "ai" | "voice" | "dev" | "media";
/** "model": a model file for a tool (`forTool`); it shows under that tool and in AI & models. */
export type Kind = "app" | "model" | "service";
export type Platform = "windows" | "mac" | "android";
export type InstallInfo = {
  id: string;
  name: string;
  icon: string;
  level: Level;
  /** One line under the name. */
  tagline: string;
  about: string;
  unlocks: string[];
  steps: string[];
  winCommand?: string;
  macCommand?: string;
  needs?: string[];
  page?: { id: Page; label: string };
  tip?: string;
  caution?: string;
  category: Category;
  /** Background service: show running state. */
  service?: boolean;
  /** A tool the owner makes games and apps with: `unlocks` lists what it's for. */
  maker?: boolean;
  kind: Kind;
  /** For a model file: the catalog id of the tool that runs it. */
  forTool?: string;
  /** "Recommended first" sorting inside a category: lower comes first. */
  recommendedRank: number;
  /** Costs nothing to use. */
  free: boolean;
  openSource: boolean;
  /** Needs an account to sign in to (badge). */
  needsAccount: boolean;
  /** Needs a paid plan (badge). */
  costsMoney: boolean;
  /** Where it runs; the page shows only items for this computer. */
  platforms: Platform[];
  /** Bytes to download for Omnex's verified downloads (exact); otherwise about how much room it takes. */
  sizeBytes?: number;
  license: string;
  /** No one-click download: the item's page explains how to get it. */
  howTo?: boolean;
  /** npm packages Omnex installs with one click (src-tauri/src/installs/npm.rs); needs Node.js. */
  npm?: string;
};

const CATALOG: InstallInfo[] = [
  {
    id: "webview2", name: "Microsoft Edge WebView2", icon: "webview2", level: "required", category: "media", kind: "app", recommendedRank: 90, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows"], sizeBytes: 200_000_000, license: "Free (proprietary)",
    tagline: "The web engine that draws the Omnex window on Windows.",
    about: "Omnex's interface is a web page shown inside a native window. On Windows that window is powered by WebView2, which comes with Windows 10 and 11 and updates itself with Microsoft Edge.",
    unlocks: ["Omnex itself on Windows: every page and window"],
    steps: ["It's already installed if you can read this page.", "If Omnex ever opens as a blank window, install or repair the Evergreen Runtime from Microsoft's page.", "Restart Omnex afterwards."],
    winCommand: "winget install Microsoft.EdgeWebView2Runtime",
    tip: "macOS doesn't need it: Omnex uses the built-in WebKit there.",
  },
  {
    id: "tailscale", name: "Tailscale", icon: "tailscale", level: "recommended", category: "media", kind: "app", recommendedRank: 20, free: true, openSource: false, needsAccount: true, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 120_000_000, license: "Free (proprietary)", service: true,
    tagline: "Private network that connects your PC, Mac and phone to your Omnex server.",
    about: "Your Omnex sync server runs on your PC and is only reachable over your private Tailscale network (your tailnet). Every device that syncs, including the Omnex Android app, needs Tailscale on and signed in to the same Tailscale account.",
    unlocks: ["Cloud sync of chats, projects, settings and files between computers", "Signing in to your Omnex account on another computer", "Omnex Mobile: queue prompts from your phone", "Live sync (changes appear on other devices within seconds)"],
    steps: ["Install Tailscale (Server → Tailscale → Install Tailscale does it for you).", "Sign in with the same Tailscale account you use on your PC; on the Server page the sign-in opens in an Omnex window.", "Keep it on (it starts with Windows or macOS by default).", "In Omnex, Server → Sync server → Check server should show all checks live."],
    winCommand: "winget install Tailscale.Tailscale",
    macCommand: "brew install --cask tailscale",
    page: { id: "server", label: "Open the Server page" },
    tip: "On your phone, install Tailscale from the Play Store and turn it on before signing in to Omnex Mobile.",
  },
  {
    id: "ollama", name: "Ollama", icon: "ollama", level: "recommended", category: "ai", kind: "app", recommendedRank: 10, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 4_000_000_000, license: "MIT", service: true,
    tagline: "Runs AI models on your own computer: free, private, works offline.",
    about: "Ollama downloads and runs open models (Qwen, Llama, Gemma, DeepSeek and more) locally. Omnex chats with it over localhost, manages its models in the Local AI Center and can start and stop its server.",
    unlocks: ["Local AI chat with no usage limits or per-message cost", "Local AI Center: browse, download, load and benchmark models", "Knowledge meaning search (with the nomic-embed-text model)", "Offline projects and the emergency offline switch", "Cheaper Multi-AI runs by mixing local and cloud models"],
    steps: ["Install Ollama.", "It starts in the background on localhost:11434.", "Open Local AI Center → Browse models and download one that fits your RAM (qwen3:8b is a good start on 16 GB+).", "Pick it in AI Chat's model menu."],
    winCommand: "winget install Ollama.Ollama",
    macCommand: "brew install ollama",
    page: { id: "models", label: "Open Local AI Center" },
    tip: "Models are large (1–20 GB each). The Local AI Center shows which ones fit your memory.",
  },
  {
    id: "lmstudio", name: "LM Studio", icon: "lmstudio", level: "optional", category: "ai", kind: "app", recommendedRank: 20, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 1_500_000_000, license: "Free (proprietary)", service: true,
    tagline: "Desktop app for local models with its own model browser.",
    about: "An alternative to Ollama with a graphical app. Omnex talks to LM Studio's local server and can manage its models through the lms command-line tool.",
    unlocks: ["Local AI chat through LM Studio", "Local AI Center model management and downloads for LM Studio", "Server start and stop from Omnex (with the lms CLI)"],
    steps: ["Install LM Studio and open it once.", "Download a model in LM Studio, or from Omnex's Local AI Center.", "Turn on its local server (Developer tab → Start server, port 1234).", "In Omnex, Connections → LM Studio → Test."],
    winCommand: "winget install ElementLabs.LMStudio",
    macCommand: "brew install --cask lm-studio",
    page: { id: "models", label: "Open Local AI Center" },
    tip: "Using a different port? Set it in Connections → LM Studio so Omnex finds the server.",
  },
  {
    id: "git", name: "Git", icon: "git", level: "recommended", category: "dev", kind: "app", recommendedRank: 10, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 400_000_000, license: "GPL-2.0",
    tagline: "Version control for your code projects.",
    about: "Developer Studio uses Git to show changes, stage files and make checkpoint commits, always after your review. Claude Code and Codex also expect Git for repository work.",
    unlocks: ["Developer Studio: Git status, diffs, staging and commits", "Checkpoints you can roll back to", "Repository work in Claude Code and Codex"],
    steps: ["Install Git (the default options are fine).", "Restart Omnex so it finds Git.", "In Developer Studio, grant your repository folder and open the Git tab."],
    winCommand: "winget install Git.Git",
    macCommand: "xcode-select --install",
    page: { id: "studio", label: "Open Developer Studio" },
  },
  {
    id: "claude-cli", name: "Claude Code", icon: "claude-cli", level: "optional", category: "ai", kind: "app", recommendedRank: 30, free: false, openSource: false, needsAccount: true, costsMoney: true, platforms: ["windows", "mac"], sizeBytes: 250_000_000, license: "Proprietary",
    tagline: "Use your Claude Pro or Max subscription in Omnex, no API key.",
    about: "Omnex can send chats through the official Claude Code command-line tool, signed in with your Claude subscription. Usage counts against your plan instead of a pay-per-use API key, and Omnex can import your Claude Code sessions.",
    unlocks: ["Claude (your subscription) in AI Chat, Multi-AI and Automation", "Usage-limit detection and reset countdowns for your plan", "Session Sync: see your Claude Code terminal sessions in Omnex", "Multiple Claude accounts with manual switching"],
    steps: ["Install Claude Code.", "Open a terminal, run claude and sign in with your Claude account.", "In Omnex, Connections → Claude (your subscription) → Start chat."],
    winCommand: "winget install Anthropic.ClaudeCode",
    macCommand: "npm install -g @anthropic-ai/claude-code",
    page: { id: "connections", label: "Open Connections" },
    tip: "If Windows says claude isn't recognized after installing, sign out of Windows and back in so the new PATH applies.",
  },
  {
    id: "codex-cli", name: "Codex CLI", icon: "codex-cli", level: "optional", category: "ai", kind: "app", recommendedRank: 35, free: false, openSource: true, needsAccount: true, costsMoney: true, platforms: ["windows", "mac"], sizeBytes: 150_000_000, license: "Apache-2.0",
    tagline: "Use your ChatGPT Plus or Pro subscription in Omnex, no API key.",
    about: "Like Claude Code, but for ChatGPT: Omnex sends chats through OpenAI's Codex command-line tool signed in with your ChatGPT account.",
    unlocks: ["ChatGPT (your subscription) in AI Chat, Multi-AI and Automation", "Usage-limit detection for your ChatGPT plan", "Session Sync for Codex sessions", "Multiple ChatGPT accounts with manual switching"],
    steps: ["Install Node.js first (see below).", "Install Codex with npm.", "Run codex in a terminal and choose Sign in with ChatGPT.", "In Omnex, Connections → ChatGPT (your subscription) → Start chat."],
    winCommand: "npm install -g @openai/codex",
    macCommand: "npm install -g @openai/codex",
    npm: "@openai/codex",
    needs: ["node"],
    page: { id: "connections", label: "Open Connections" },
  },
  {
    id: "node", name: "Node.js", icon: "node", level: "optional", category: "dev", kind: "app", recommendedRank: 40, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 120_000_000, license: "MIT",
    tagline: "JavaScript runtime that some add-on tools need.",
    about: "Omnex doesn't need Node.js itself, but OmniRoute and the npm install of Codex do. The LTS (long-term support) version is the safe choice.",
    unlocks: ["Installing Codex CLI with npm"],
    steps: ["Install the LTS version.", "Restart Omnex so it finds node and npm."],
    winCommand: "winget install OpenJS.NodeJS.LTS",
    macCommand: "brew install node",
  },
  {
    id: "omniroute", name: "OmniRoute", icon: "omniroute", level: "optional", category: "ai", kind: "app", recommendedRank: 80, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], license: "MIT", service: true,
    tagline: "AI gateway: one endpoint that routes to 60+ providers with fallback.",
    about: "OmniRoute runs on your computer at localhost:20128 and forwards requests to the upstream providers you configure in its own dashboard. Omnex treats it as one provider and can start and stop it from the Local AI Center.",
    unlocks: ["OmniRoute provider in AI Chat, Multi-AI and Automation", "Automatic fallback across your configured upstream providers", "Gateway start/stop and health in the Local AI Center"],
    steps: ["Install Node.js first.", "Install OmniRoute with npm.", "In Omnex, Local AI Center → OmniRoute gateway → Start gateway.", "Open OmniRoute's dashboard to add upstream providers."],
    winCommand: "npm install -g omniroute",
    macCommand: "npm install -g omniroute",
    needs: ["node"],
    page: { id: "models", label: "Open Local AI Center" },
    caution: "Some OmniRoute \"free\" providers reuse consumer subscription logins or pool accounts, which may break those providers' terms. You choose which upstream providers to enable.",
  },
  {
    id: "docker", name: "Docker Desktop", icon: "docker", level: "required", category: "media", kind: "app", recommendedRank: 15, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 4_000_000_000, license: "Free (proprietary)", service: true,
    tagline: "Runs your private Omnex sync server. Required on the computer that hosts it.",
    about: "Your Omnex account server (self-hosted Supabase) runs in Docker containers on your main computer. If Docker stops, sync stops (\"502 Bad Gateway\"), so Omnex opens Docker Desktop whenever Omnex starts. Other computers and your phone don't need Docker; they reach the server through Tailscale. Install it, start it and manage its containers on the Server page (Server → Docker); you never need to open Docker Desktop.",
    unlocks: ["Your own Omnex sync server: accounts, sync, files and live sync", "Nightly server backups (2:30 AM)"],
    steps: ["Only on the PC that hosts the server.", "Install Docker Desktop and let it start with Windows.", "The server's containers start automatically; Server → Sync server → Check server confirms they're live."],
    winCommand: "winget install Docker.DockerDesktop",
    macCommand: "brew install --cask docker",
    page: { id: "server", label: "Open the Server page" },
    tip: "If sync stops working with 502 Bad Gateway, Docker Desktop isn't running on the server computer. Omnex starts it in the background at startup; turn that off in Server → Docker if you don't host a server here.",
  },
  {
    id: "omnex-mobile", name: "Omnex Mobile (Android)", icon: "omnex-mobile", level: "optional", category: "media", kind: "app", recommendedRank: 50, free: true, openSource: false, needsAccount: true, costsMoney: false, platforms: ["android"], license: "Free (proprietary)",
    tagline: "Queue prompts and watch tasks from your phone.",
    about: "The Android companion app signs in to your Omnex account and sends prompts to your computer, which runs them as automation tasks, after a usage limit resets if needed. Answers and usage show up on the phone.",
    unlocks: ["Queue prompts from anywhere", "See task status and read answers on your phone", "See which AIs are out of usage and when they reset"],
    steps: ["On your phone, open the latest Omnex release page and download Omnex-Mobile.apk.", "Allow installing from your browser when Android asks, then install.", "Install Tailscale on the phone and turn it on.", "Open Omnex and sign in with your Omnex account.", "On this computer: Server → Phone and PCs → turn on \"Run prompts from my phone on this computer\"."],
    page: { id: "server", label: "Open Server → Phone and PCs" },
    tip: "Automation must be on and global dry run off on the host computer, or phone prompts wait without being sent.",
  },
  // ---- The tools you make games and apps with (found in your projects, sessions and on this PC). ----
  {
    id: "godot", name: "Godot Engine", icon: "godot", level: "optional", category: "dev", kind: "app", recommendedRank: 20, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 200_000_000, license: "MIT", maker: true,
    tagline: "Free, open-source game engine for 2D and 3D games.",
    about: "Your Godot games and the Godot SDK are built in Godot 4. Godot runs without installing: the download is one program file, and each version keeps its own settings. Export templates (Editor → Manage Export Templates) add Windows, macOS, Android and iOS builds.",
    unlocks: ["Making and running your Godot games", "Exporting builds for Windows, macOS, Android and iOS", "Editing GDScript, scenes and the Godot SDK add-on"],
    steps: ["Download the Godot version your project uses (the project's Project Settings show it).", "Unzip it into the folder you chose and open the Godot program.", "Import your project folder (the one with project.godot).", "For exports, install the matching export templates from the editor."],
    winCommand: "winget install GodotEngine.GodotEngine",
    macCommand: "brew install --cask godot",
    tip: "Keep one Godot version per project. Opening a project in a newer Godot can upgrade its files.",
  },
  {
    id: "roblox-studio", name: "Roblox Studio", icon: "roblox-studio", level: "optional", category: "dev", kind: "app", recommendedRank: 60, free: true, openSource: false, needsAccount: true, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 1_500_000_000, license: "Proprietary", maker: true,
    tagline: "Roblox's free editor for building and publishing Roblox experiences.",
    about: "Roblox Studio builds games for Roblox with Luau scripting, and tests and publishes them to your Roblox account. It updates itself.",
    unlocks: ["Building and testing Roblox experiences", "Luau scripting", "Publishing to Roblox"],
    steps: ["Download Roblox Studio from Roblox's creator site.", "Run the installer and sign in with your Roblox account.", "Start a new place or open one of your experiences."],
    winCommand: "winget install Roblox.RobloxStudio",
  },
  {
    id: "flutter", name: "Flutter SDK", icon: "flutter", level: "optional", category: "dev", kind: "app", recommendedRank: 40, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], license: "BSD-3-Clause", maker: true,
    tagline: "Google's toolkit for building phone, desktop and web apps from one Dart codebase.",
    about: "Your Flutter apps are written in Dart with Flutter. The SDK includes Dart and the flutter command; Android builds also need Android Studio's Android SDK, and iOS builds need Xcode on a Mac.",
    unlocks: ["Building and running your Flutter apps", "Android, iOS, Windows, macOS and web builds", "flutter doctor to check your setup"],
    steps: ["Download the Flutter SDK zip from flutter.dev.", "Unzip it into the folder you chose (avoid folders that need admin rights).", "Add its bin folder to your PATH.", "Run flutter doctor and follow what it lists."],
    macCommand: "brew install --cask flutter",
    needs: ["android-studio"],
  },
  {
    id: "android-studio", name: "Android Studio", icon: "android-studio", level: "optional", category: "dev", kind: "app", recommendedRank: 45, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 3_000_000_000, license: "Free (proprietary)", maker: true,
    tagline: "Google's IDE with the Android SDK, emulator and build tools.",
    about: "Android builds of your Flutter apps and Godot games need the Android SDK, platform tools and Gradle that Android Studio installs and updates. Its emulator runs Android on this computer.",
    unlocks: ["The Android SDK, build tools and adb", "Android emulators for testing", "Gradle builds for Android plugins and exports"],
    steps: ["Install Android Studio.", "Open it once and let the setup wizard install the Android SDK.", "In SDK Manager, add the platform and build-tools versions your project asks for.", "Point Flutter or Godot at the SDK folder if they don't find it."],
    winCommand: "winget install Google.AndroidStudio",
    macCommand: "brew install --cask android-studio",
    needs: ["jdk"],
  },
  {
    id: "xcode", name: "Xcode", icon: "xcode", level: "optional", category: "dev", kind: "app", recommendedRank: 30, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["mac"], license: "Free (proprietary)", maker: true,
    tagline: "Apple's tools for building iPhone, iPad and Mac apps (Mac only).",
    about: "iOS and macOS builds of your games and apps are signed and built in Xcode, including the Xcode projects that Godot exports.",
    unlocks: ["iPhone, iPad and Mac builds", "Signing, TestFlight and App Store uploads", "The iOS Simulator"],
    steps: ["On your Mac, install Xcode from the Mac App Store.", "Open it once to finish installing its components.", "Sign in with your Apple developer account in Xcode → Settings → Accounts."],
    tip: "Windows can't run Xcode. Build Apple versions on your Mac or in GitHub Actions.",
  },
  {
    id: "jdk", name: "Java JDK", icon: "jdk", level: "optional", category: "dev", kind: "app", recommendedRank: 50, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 350_000_000, license: "Free (proprietary)", maker: true,
    tagline: "Java Development Kit: Android builds and Gradle need it.",
    about: "Gradle, which builds Android apps and Godot's Android plugins, runs on a Java JDK. Version 17 or newer works for current Android builds.",
    unlocks: ["Gradle builds for Android", "Godot Android exports with Gradle", "Java and Kotlin tools"],
    steps: ["Install a JDK (21 is a good choice).", "Restart Omnex and your terminals so java and javac are found.", "If a build can't find Java, set JAVA_HOME to the JDK folder."],
    winCommand: "winget install Oracle.JDK.21",
    macCommand: "brew install openjdk@21",
  },
  {
    id: "vscode", name: "Visual Studio Code", icon: "vscode", level: "optional", category: "dev", kind: "app", recommendedRank: 15, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 450_000_000, license: "Free (proprietary)", maker: true,
    tagline: "Microsoft's free code editor with extensions for every language.",
    about: "A light code editor you use alongside Omnex for your apps, websites and game scripts. Extensions add Dart and Flutter, GDScript, Rust, Python and more.",
    unlocks: ["Editing code for your games and apps", "Extensions for Flutter, Godot, Rust and Python", "A built-in terminal and Git view"],
    steps: ["Install VS Code.", "Open your project folder.", "Install the extensions it suggests for that project."],
    winCommand: "winget install Microsoft.VisualStudioCode",
    macCommand: "brew install --cask visual-studio-code",
  },
  {
    id: "visualstudio", name: "Visual Studio Community", icon: "visualstudio", level: "optional", category: "dev", kind: "app", recommendedRank: 55, free: true, openSource: false, needsAccount: true, costsMoney: false, platforms: ["windows"], sizeBytes: 8_000_000_000, license: "Free (proprietary)", maker: true,
    tagline: "Microsoft's full IDE and C++ build tools for Windows (free for individuals).",
    about: "Visual Studio brings the C++ compiler and Windows SDK that native builds need, such as Rust programs, Godot C++ extensions and Windows desktop apps. Pick workloads in the Visual Studio Installer.",
    unlocks: ["The C++ compiler and Windows SDK for native builds", "Building Rust and Tauri apps on Windows", "Debugging native code"],
    steps: ["Install Visual Studio Community.", "In the Visual Studio Installer, choose the Desktop development with C++ workload.", "Restart your terminal so the build tools are found."],
    winCommand: "winget install Microsoft.VisualStudio.Community",
    tip: "Workloads take 5–40 GB. The Visual Studio Installer can move its download cache and shared files to another drive.",
  },
  {
    id: "rust", name: "Rust", icon: "rust", level: "optional", category: "dev", kind: "app", recommendedRank: 50, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 1_500_000_000, license: "MIT or Apache-2.0", maker: true,
    tagline: "The Rust language, its compiler and Cargo, through rustup.",
    about: "Omnex and other Tauri apps are written in Rust. rustup installs and updates the compiler (rustc) and Cargo, Rust's build tool. On Windows it also needs Visual Studio's C++ build tools.",
    unlocks: ["Building Rust and Tauri apps", "cargo test, clippy and other Rust tools", "Switching Rust versions with rustup"],
    steps: ["Install rustup.", "Accept the default toolchain (stable).", "Restart your terminal, then run cargo --version."],
    winCommand: "winget install Rustlang.Rustup",
    macCommand: "brew install rustup",
    needs: ["visualstudio"],
    tip: "rustup keeps toolchains in your user folder (.cargo and .rustup) whatever install folder you pick.",
  },
  {
    id: "python", name: "Python", icon: "python", level: "optional", category: "dev", kind: "app", recommendedRank: 35, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 150_000_000, license: "Python Software Foundation License", maker: true,
    tagline: "Scripting language for your build, art and audio tools.",
    about: "Your game projects use Python scripts for sound effects, narration, art queues and checks. The Python Install Manager installs and updates Python versions on Windows.",
    unlocks: ["Running your project's Python tools", "pip packages for build scripts", "Quick automation scripts"],
    steps: ["Install Python (on Windows, the Python Install Manager).", "Restart your terminal so python and py are found.", "Run python --version to check."],
    winCommand: "winget install Python.PythonInstallManager",
    macCommand: "brew install python",
  },
  {
    id: "gh", name: "GitHub CLI", icon: "gh", level: "optional", category: "dev", kind: "app", recommendedRank: 25, free: true, openSource: true, needsAccount: true, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 60_000_000, license: "MIT", maker: true,
    tagline: "GitHub from the command line: releases, pull requests and Actions.",
    about: "The gh command publishes releases, checks GitHub Actions builds and manages pull requests for your projects. Claude Code and Codex use it for GitHub work too.",
    unlocks: ["Publishing releases and uploading builds", "Checking GitHub Actions runs", "Pull requests and issues from the terminal"],
    steps: ["Install GitHub CLI.", "Run gh auth login and sign in with your GitHub account.", "Run gh repo view in a project folder to check."],
    winCommand: "winget install GitHub.cli",
    macCommand: "brew install gh",
    needs: ["git"],
  },
  {
    id: "copilot-cli", name: "GitHub Copilot CLI", icon: "copilot-cli", level: "optional", category: "dev", kind: "app", recommendedRank: 70, free: false, openSource: false, needsAccount: true, costsMoney: true, platforms: ["windows", "mac"], sizeBytes: 150_000_000, license: "Proprietary", maker: true,
    tagline: "GitHub Copilot's coding agent in your terminal.",
    about: "Copilot CLI works on your code from the terminal with your GitHub Copilot plan, like Claude Code and Codex.",
    unlocks: ["A coding agent that uses your Copilot plan", "Editing and explaining code from the terminal"],
    steps: ["Install Copilot CLI.", "Run copilot in a project folder and sign in with GitHub.", "It needs a GitHub Copilot plan."],
    winCommand: "winget install GitHub.Copilot",
    macCommand: "npm install -g @github/copilot",
  },
  {
    id: "vercel", name: "Vercel CLI", icon: "vercel", level: "optional", category: "dev", kind: "app", recommendedRank: 75, free: true, openSource: true, needsAccount: true, costsMoney: false, platforms: ["windows", "mac"], license: "Apache-2.0", maker: true,
    tagline: "Deploys your web apps and sites to Vercel.",
    about: "Your Next.js web apps deploy to Vercel. The vercel command links projects, pulls environment settings and deploys from the terminal.",
    unlocks: ["Deploying web apps from the terminal", "Preview deployments", "Pulling environment settings with vercel env pull"],
    steps: ["Install Node.js first.", "Install the Vercel CLI with npm.", "Run vercel login, then vercel link in your project folder."],
    winCommand: "npm install -g vercel",
    macCommand: "npm install -g vercel",
    needs: ["node"],
  },
  {
    id: "audacity", name: "Audacity", icon: "audacity", level: "optional", category: "media", kind: "app", recommendedRank: 30, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 150_000_000, license: "GPL-3.0", maker: true,
    tagline: "Free audio editor for recording and cleaning up sound.",
    about: "Record, trim and clean sound effects, voice lines and music for your games, then export them as WAV, OGG or MP3.",
    unlocks: ["Editing sound effects and voice lines", "Noise removal, fades and loudness", "Exporting WAV, OGG and MP3"],
    steps: ["Install Audacity.", "Open a sound file or record one.", "Export with File → Export Audio in the format your game uses."],
    winCommand: "winget install Audacity.Audacity",
    macCommand: "brew install --cask audacity",
  },
  {
    id: "ffmpeg", name: "FFmpeg", icon: "ffmpeg", level: "optional", category: "media", kind: "app", recommendedRank: 10, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 500_000_000, license: "LGPL-2.1 or GPL", maker: true,
    tagline: "Command-line tool that converts and cuts audio, video and images.",
    about: "Your game's audio and art scripts use FFmpeg to convert sounds, compress narration and cut generated art sheets into tiles. It's also handy for trailers and store videos.",
    unlocks: ["Your project's audio and art build scripts", "Converting and compressing audio and video", "Cropping and scaling images in batches"],
    steps: ["Install FFmpeg.", "Restart your terminal so ffmpeg is found.", "Run ffmpeg -version to check."],
    winCommand: "winget install Gyan.FFmpeg",
    macCommand: "brew install ffmpeg",
  },
  // Voice control's free natural voice: Omnex downloads these from the official sherpa-onnx GitHub releases,
  // checks each file's SHA-256 and unpacks it into the folder you choose (src-tauri/src/voice_tts.rs).
  {
    id: "voice-runtime", name: "Natural voice: sherpa-onnx runtime", icon: "voice", level: "optional", category: "voice", kind: "app", recommendedRank: 30, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 33_731_595, license: "Apache-2.0",
    tagline: "The free program that speaks voice control's replies on this computer.",
    about: "sherpa-onnx (Apache-2.0) turns text into speech with neural voices, entirely on this PC: no account, no key, no cost. Omnex runs it for each reply and plays the result. About 34 MB to download.",
    unlocks: ["Natural-sounding replies in voice control", "Works offline"],
    steps: ["Click Get and choose a folder (for example on G:).", "Omnex downloads it from GitHub, checks its SHA-256 and unpacks it.", "Also get the Kokoro voices, in the same folder."],
    page: { id: "voicecontrol", label: "Voice page" },
  },
  {
    id: "voice-kokoro", name: "Natural voice: Kokoro voices", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "voice-runtime", recommendedRank: 31, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 349_886_476, license: "Apache-2.0",
    tagline: "28 natural English voices (US and British) for voice control. Best quality.",
    about: "Kokoro v1.0 (Apache-2.0), packaged for sherpa-onnx. The default voice is Heart (af_heart, US English). About 350 MB to download.",
    unlocks: ["Voice control speaks with a natural voice", "Pick a voice and speed on the Voice page → Voices"],
    steps: ["Get the sherpa-onnx runtime first.", "Click Get and choose the same folder.", "Omnex checks the file's SHA-256 and unpacks it."],
    page: { id: "voicecontrol", label: "Voice page" },
  },
  {
    id: "voice-kokoro-small", name: "Natural voice: Kokoro voices (smaller)", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "voice-runtime", recommendedRank: 32, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 132_353_410, license: "Apache-2.0",
    tagline: "The same voices in a smaller, faster download (int8). Slightly lower quality.",
    about: "Kokoro v1.0 int8 (Apache-2.0), packaged for sherpa-onnx. About 132 MB to download; quicker on older PCs.",
    unlocks: ["A lighter natural voice for voice control"],
    steps: ["Get the sherpa-onnx runtime first.", "Click Get and choose the same folder."],
    page: { id: "voicecontrol", label: "Voice page" },
  },
  // Voice control 3's hearing, measured on the owner's PC (2026-12-24): Parakeet 154 ms and 88.5% of clean
  // commands right, against whisper base.en's 494 ms and 78.8%. Official sherpa-onnx releases, SHA-256 checked.
  {
    id: "voice-asr-parakeet", name: "Fast hearing: Parakeet speech model", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "voice-runtime", recommendedRank: 33, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 482_424_266, license: "CC-BY-4.0",
    tagline: "Hears voice commands 3× faster and more accurately than whisper base.en, on this PC.",
    about: "NVIDIA Parakeet TDT 0.6B v2 (int8), packaged for sherpa-onnx. Voice control starts it by itself and teaches it your app and project names. About 480 MB to download.",
    unlocks: ["Built-in commands run in under half a second", "Your names (Omnex, RovePlay…) heard right"],
    steps: ["Get the sherpa-onnx runtime first.", "Click Get and choose the same folder.", "Voice control starts it on its own (port 8083, this PC only)."],
    page: { id: "settings", label: "Voice control settings" },
  },
  {
    id: "voice-asr-live", name: "Live words: Nemotron streaming speech model", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "voice-runtime", recommendedRank: 34, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 463_945_198, license: "NVIDIA Open Model License",
    tagline: "Shows your words while you speak and lets commands run the moment you stop.",
    about: "NVIDIA Nemotron speech streaming 0.6B (160 ms, int8), packaged for sherpa-onnx. About 460 MB to download.",
    unlocks: ["Live words under the microphone", "Commands end sooner when they're already complete"],
    steps: ["Get the sherpa-onnx runtime first.", "Click Get and choose the same folder."],
    page: { id: "settings", label: "Voice control settings" },
  },

  // ---- Local voice generation: what the owner uses (owner, 2026-12-24). Omnex downloads these from the
  // fixed official URLs in src-tauri/src/installs/downloads.rs, checks size and SHA-256, then unpacks or
  // places them in the folder you choose. Chatterbox and Orpheus pretrained have a "How to get it" page. ----
  {
    id: "voicelab", name: "Voice lab on this PC", icon: "voice", level: "optional", category: "voice", kind: "service", service: true, recommendedRank: 5, free: true, openSource: false, needsAccount: false, costsMoney: false, platforms: ["windows"], license: "Your own scripts",
    tagline: "Your local voice servers: Orpheus voices, voice copying and Chatterbox.",
    about: "The voice lab folder holds a start script for each voice server. Omnex shows which ones are answering, starts a server with its own script and stops only the servers it started. Ports: 8090 Orpheus model, 8091 Orpheus speech API, 8092 Chatterbox, 8094 voice-copy model, 8095 voice-copy API with a quality check (it uses whisper.cpp's server on 8081).",
    unlocks: ["Natural voices for voice control and Voice Studio (OpenAI-style speech API on this PC)", "Copying a voice from a short sample", "Start and stop the servers from Omnex"],
    steps: ["The voice lab is your own folder of scripts; nothing to download.", "Get llama.cpp, the Orpheus voices, SNAC and whisper.cpp first.", "Open this page and press Start on the server you want."],
    page: { id: "voicecontrol", label: "Voice page" },
    tip: "Omnex never stops a server it didn't start. Close those where you started them.",
  },
  {
    id: "whisper-cpp", name: "whisper.cpp", icon: "voice", level: "optional", category: "voice", kind: "app", recommendedRank: 10, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows"], sizeBytes: 9_168_428, license: "MIT",
    tagline: "Turns speech into text on this PC, offline.",
    about: "whisper.cpp (build b5907, v1.9.6, Windows x64) runs OpenAI's Whisper speech models on the CPU. Push-to-talk can use its server, and the voice lab's quality check uses it to hear whether a take says the right words. About 9 MB to download.",
    unlocks: ["Push-to-talk and voice control hearing without the internet", "The voice lab's take check (did the voice say the line?)"],
    steps: ["Click Get and choose a folder (for example on G:).", "Omnex downloads the official zip from GitHub, checks its size and SHA-256 and unpacks it into whisper.cpp\\bin.", "Also get the Whisper base.en model."],
    macCommand: "brew install whisper-cpp",
  },
  {
    id: "whisper-base-en", name: "Whisper base.en model", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "whisper-cpp", recommendedRank: 11, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 147_964_211, license: "MIT",
    tagline: "The English speech model whisper.cpp listens with.",
    about: "Whisper base.en in ggml format, from the whisper.cpp model page on Hugging Face. Fast and accurate enough for commands and take checks. About 148 MB.",
    unlocks: ["English speech to text with whisper.cpp"],
    steps: ["Get whisper.cpp first.", "Click Get and choose the same folder.", "Omnex checks the file's SHA-256 and puts it in whisper.cpp\\models."],
  },
  {
    id: "llama-cpp", name: "llama.cpp (Vulkan)", icon: "voice", level: "optional", category: "voice", kind: "app", recommendedRank: 15, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows"], sizeBytes: 31_191_983, license: "MIT",
    tagline: "Runs the Orpheus voice models on your CPU or graphics card.",
    about: "llama.cpp build b13707 with Vulkan, so AMD and NVIDIA graphics cards both work. Its llama-server runs the Orpheus models for the voice lab (ports 8090 and 8094). About 31 MB to download.",
    unlocks: ["Orpheus voices and voice copying", "Running GGUF models on CPU or GPU"],
    steps: ["Click Get and choose a folder.", "Omnex downloads the official zip from GitHub, checks its size and SHA-256 and unpacks it into llama.cpp\\bin.", "Then get the Orpheus voices."],
    macCommand: "brew install llama.cpp",
  },
  {
    id: "orpheus-ft", name: "Orpheus 3B voices", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "llama-cpp", recommendedRank: 20, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 2_092_569_120, license: "Apache-2.0",
    tagline: "Expressive voices with emotion tags: tara, leah, jess, leo, dan, mia, zac and zoe.",
    about: "Orpheus 3B 0.1 fine-tuned, Q4_K_M GGUF (Apache-2.0), from Unsloth's Hugging Face page. Lines can carry tags like <laugh>, <sigh> and <gasp>. It runs in llama.cpp and needs the SNAC decoder to turn its output into sound. About 2.1 GB.",
    unlocks: ["Eight natural voices for voice lines, narration and dialogue", "Emotion tags inside a line"],
    steps: ["Get llama.cpp and SNAC first.", "Click Get and choose a folder.", "Omnex checks the file's size and SHA-256 and puts it in the orpheus folder."],
  },
  {
    id: "snac-24khz", name: "SNAC audio decoder (24 kHz)", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "voicelab", recommendedRank: 21, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 80_256_283, license: "MIT",
    tagline: "Turns Orpheus's sound codes into audio, and reads samples for voice copying.",
    about: "SNAC 24 kHz decoder and encoder in ONNX format (MIT), from onnx-community on Hugging Face. The decoder makes the sound; the encoder lets voice copying read your sample. About 80 MB for both.",
    unlocks: ["Orpheus speech audio", "Voice copying from a sample"],
    steps: ["Click Get and choose a folder.", "Omnex downloads both files, checks each SHA-256 and puts them in the snac-onnx folder."],
  },
  {
    id: "orpheus-pretrained", name: "Orpheus 3B pretrained (voice copying)", icon: "voice", level: "optional", category: "voice", kind: "model", forTool: "llama-cpp", howTo: true, recommendedRank: 22, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 2_092_569_824, license: "Apache-2.0",
    tagline: "The base Orpheus model that copies a voice from a short sample.",
    about: "Made on this PC from the official model (unsloth/orpheus-3b-0.1-pretrained, Apache-2.0): no trusted publisher offers a ready-made GGUF, so there's no one-click download. The voice-copy model server (port 8094) loads the Q4_K_M file, about 2.1 GB.",
    unlocks: ["Copying a voice from your own recording", "The voice lab's voice-copy API (port 8095)"],
    steps: [
      "Download the official model from its Hugging Face page (unsloth/orpheus-3b-0.1-pretrained, about 6.6 GB of safetensors files).",
      "Get llama.cpp's source for the same build (b13707) and install its Python requirements in a Python environment (uv works).",
      "Run convert_hf_to_gguf.py on the model folder to make an f16 GGUF.",
      "Run llama-quantize from llama.cpp: llama-quantize orpheus-3b-0.1-pretrained-f16.gguf orpheus-3b-0.1-pretrained-Q4_K_M.gguf Q4_K_M",
      "Put the Q4_K_M file in your voice lab's dl\\orpheus-pretrained-gguf folder and start the voice-copy model.",
    ],
    needs: ["llama-cpp", "uv"],
  },
  {
    id: "chatterbox", name: "Chatterbox (Resemble AI)", icon: "voice", level: "optional", category: "voice", kind: "app", howTo: true, recommendedRank: 40, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 3_000_000_000, license: "MIT",
    tagline: "Voice copying and expressive speech in Python, on the CPU.",
    about: "Chatterbox (MIT) from Resemble AI: the chatterbox-tts 0.1.7 Python package with CPU PyTorch, and its weights from ResembleAI/chatterbox on Hugging Face. It needs Python 3.11 and about 3 GB. The voice lab's Chatterbox server (port 8092) runs it. Audio it makes carries Resemble AI's inaudible watermark.",
    unlocks: ["A second voice engine with voice copying", "The voice lab's Chatterbox speech API (port 8092)"],
    steps: [
      "Install Python 3.11 (see Python 3.11 in this list) or let uv fetch it.",
      "Make a folder for it (for example in your voice lab) and create a Python 3.11 environment there: uv venv --python 3.11 .venv",
      "Install CPU PyTorch: .venv\\Scripts\\python -m pip install torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu",
      "Install Chatterbox: .venv\\Scripts\\python -m pip install chatterbox-tts==0.1.7",
      "Set HF_HOME to a folder on G: first; the first run downloads the weights from ResembleAI/chatterbox (about 3 GB).",
    ],
    needs: ["python311", "uv"],
  },
  // ---- Helpers the voice tools need, and remote access. ----
  {
    id: "uv", name: "uv", icon: "python", level: "optional", category: "dev", kind: "app", recommendedRank: 30, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 60_000_000, license: "MIT or Apache-2.0",
    tagline: "Fast Python installer and environment manager from Astral.",
    about: "uv installs Python versions and packages into separate environments. The voice lab's Python tools (Chatterbox, model conversion) run in uv environments.",
    unlocks: ["Python environments for Chatterbox and model conversion", "Installing Python 3.11 without touching other Pythons"],
    steps: ["Install uv.", "Restart your terminal, then run uv --version."],
    winCommand: "winget install astral-sh.uv",
    macCommand: "brew install uv",
  },
  {
    id: "python311", name: "Python 3.11", icon: "python", level: "optional", category: "dev", kind: "app", maker: true, recommendedRank: 36, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows", "mac"], sizeBytes: 150_000_000, license: "Python Software Foundation License",
    tagline: "The Python version Chatterbox needs.",
    about: "Chatterbox's packages are built for Python 3.11. Install it alongside any newer Python; uv can also provide it for one environment.",
    unlocks: ["Running Chatterbox", "Tools that need exactly Python 3.11"],
    steps: ["Install Python 3.11.", "Run py -3.11 --version to check."],
    winCommand: "winget install Python.Python.3.11",
    macCommand: "brew install python@3.11",
  },
  {
    id: "rustdesk", name: "RustDesk", icon: "rustdesk", level: "optional", category: "media", kind: "app", recommendedRank: 20, free: true, openSource: true, needsAccount: false, costsMoney: false, platforms: ["windows"], sizeBytes: 26_389_016, license: "AGPL-3.0",
    tagline: "Open-source remote desktop: see and use this PC from your phone or another computer.",
    about: "RustDesk 1.5.5 for Windows (AGPL-3.0). The program file runs without installing; Omnex downloads it from the official GitHub release and checks its SHA-256. About 26 MB.",
    unlocks: ["Using this PC from your phone or laptop when you're away"],
    steps: ["Click Get and choose a folder.", "Omnex downloads the official program file and checks its size and SHA-256.", "Open it, note this PC's ID and set a permanent password in its settings.", "To install it as a Windows service instead, run winget install RustDesk.RustDesk."],
  },
];

/** 5.5: switched-off items (OmniRoute, see src-tauri/src/providers/mod.rs DISABLED) aren't offered. */
const DISABLED = ["omniroute"];
export const INSTALLS: InstallInfo[] = [...CATALOG, ...SETUP_ITEMS].filter((i) => !DISABLED.includes(i.id));

export const LEVELS: { id: Level; title: string; hint: string }[] = [
  { id: "required", title: "Required", hint: "Omnex needs these to run" },
  { id: "recommended", title: "Recommended", hint: "unlock the most useful features" },
  { id: "optional", title: "Optional", hint: "add-ons for specific features" },
];

export const CATEGORIES: { id: Category; title: string; hint: string }[] = [
  { id: "ai", title: "AI & models", hint: "local AI apps, your AI subscriptions and every model file" },
  { id: "voice", title: "Voice", hint: "make speech and voices on this computer" },
  { id: "dev", title: "Coding & Game dev", hint: "engines, SDKs, editors, languages and command-line tools" },
  { id: "media", title: "Media, Remote & System", hint: "sound and video tools, remote access, your server and the Omnex window" },
];

/** In a category block: its own items, plus every model file in AI & models. */
export function inCategory(i: InstallInfo, c: Category): boolean {
  return i.category === c || (c === "ai" && i.kind === "model");
}

/** "Models for this" under a tool. */
export function modelsFor(toolId: string, items: InstallInfo[] = INSTALLS): InstallInfo[] {
  return items.filter((i) => i.kind === "model" && i.forTool === toolId);
}

/** Only items for this computer. */
export function forPlatform(items: InstallInfo[], p: Platform): InstallInfo[] {
  return items.filter((i) => i.platforms.includes(p));
}

/** Recommended first, then by name. */
export function sortRecommended<T extends Pick<InstallInfo, "recommendedRank" | "name">>(items: T[]): T[] {
  return [...items].sort((a, b) => a.recommendedRank - b.recommendedRank || a.name.localeCompare(b.name));
}

/** What Get does: the install dialog, the item's how-to page, the voice lab's server list, or a web page. */
export type GetAction = "dialog" | "howto" | "status" | "site" | "npm";
export function getAction(i: Pick<InstallInfo, "id" | "kind" | "howTo" | "npm">): GetAction {
  if (i.id === "omnex-mobile" || i.id.startsWith("gpu-")) return "site";
  if (i.npm) return "npm";
  if (i.howTo) return "howto";
  if (i.kind === "service" && i.id === "voicelab") return "status";
  return "dialog";
}

/** One-click bundles: show the list, then install in this order (tools before their models). */
export type Bundle = { id: string; name: string; about: string; items: string[] };
export const BUNDLES: Bundle[] = [
  {
    id: "local-voice", name: "Local voice setup",
    about: "Everything for voice lines and voices on this PC: speech to text, the Orpheus voices and voice copying, the natural voice for voice control and FFmpeg for audio files.",
    items: ["whisper-cpp", "whisper-base-en", "llama-cpp", "snac-24khz", "orpheus-ft", "orpheus-pretrained", "voice-runtime", "voice-kokoro", "ffmpeg"],
  },
  {
    id: "local-ai", name: "Local AI kit",
    about: "Run AI models on this computer: LM Studio's app and server, and llama.cpp for GGUF models.",
    items: ["lmstudio", "llama-cpp"],
  },
  {
    // New PC setup's "Install the recommended set" opens this with the items your tier skips unticked.
    id: "pc-essentials", name: "New PC essentials",
    about: "What a new PC needs for Omnex's best features: LM Studio for local AI, hearing and natural voices, Git and Node.js for the Code page, and FFmpeg.",
    items: ["lmstudio", "git", "node", "whisper-cpp", "whisper-base-en", "voice-runtime", "voice-kokoro-small", "voice-kokoro", "voice-asr-parakeet", "voice-asr-live", "ffmpeg"],
  },
  {
    id: "game-dev", name: "Game dev kit",
    about: "The tools your games are built with: Godot, Git and GitHub CLI, VS Code and Audacity for sound.",
    items: ["godot", "git", "gh", "vscode", "audacity"],
  },
];

export function bundleItems(b: Bundle, items: InstallInfo[] = INSTALLS): InstallInfo[] {
  return b.items.map((id) => items.find((i) => i.id === id)).filter((i): i is InstallInfo => !!i);
}
