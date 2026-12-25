// What each install is, what it unlocks in Omnex and how to install it (5.2 Installs page).
// Detection happens in src-tauri/src/installs.rs; download pages are fixed there too.
import type { Page } from "../components/Sidebar";

export type Level = "required" | "recommended" | "optional";
/** 5.6.3 store rows. */
export type Category = "local" | "sync" | "coding" | "games" | "devtools" | "design";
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
};

const CATALOG: InstallInfo[] = [
  {
    id: "webview2", name: "Microsoft Edge WebView2", icon: "webview2", level: "required", category: "sync",
    tagline: "The web engine that draws the Omnex window on Windows.",
    about: "Omnex's interface is a web page shown inside a native window. On Windows that window is powered by WebView2, which comes with Windows 10 and 11 and updates itself with Microsoft Edge.",
    unlocks: ["Omnex itself on Windows: every page and window"],
    steps: ["It's already installed if you can read this page.", "If Omnex ever opens as a blank window, install or repair the Evergreen Runtime from Microsoft's page.", "Restart Omnex afterwards."],
    winCommand: "winget install Microsoft.EdgeWebView2Runtime",
    tip: "macOS doesn't need it: Omnex uses the built-in WebKit there.",
  },
  {
    id: "tailscale", name: "Tailscale", icon: "tailscale", level: "recommended", category: "sync", service: true,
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
    id: "ollama", name: "Ollama", icon: "ollama", level: "recommended", category: "local", service: true,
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
    id: "lmstudio", name: "LM Studio", icon: "lmstudio", level: "optional", category: "local", service: true,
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
    id: "git", name: "Git", icon: "git", level: "recommended", category: "coding",
    tagline: "Version control for your code projects.",
    about: "Developer Studio uses Git to show changes, stage files and make checkpoint commits, always after your review. Claude Code and Codex also expect Git for repository work.",
    unlocks: ["Developer Studio: Git status, diffs, staging and commits", "Checkpoints you can roll back to", "Repository work in Claude Code and Codex"],
    steps: ["Install Git (the default options are fine).", "Restart Omnex so it finds Git.", "In Developer Studio, grant your repository folder and open the Git tab."],
    winCommand: "winget install Git.Git",
    macCommand: "xcode-select --install",
    page: { id: "studio", label: "Open Developer Studio" },
  },
  {
    id: "claude-cli", name: "Claude Code", icon: "claude-cli", level: "optional", category: "coding",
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
    id: "codex-cli", name: "Codex CLI", icon: "codex-cli", level: "optional", category: "coding",
    tagline: "Use your ChatGPT Plus or Pro subscription in Omnex, no API key.",
    about: "Like Claude Code, but for ChatGPT: Omnex sends chats through OpenAI's Codex command-line tool signed in with your ChatGPT account.",
    unlocks: ["ChatGPT (your subscription) in AI Chat, Multi-AI and Automation", "Usage-limit detection for your ChatGPT plan", "Session Sync for Codex sessions", "Multiple ChatGPT accounts with manual switching"],
    steps: ["Install Node.js first (see below).", "Install Codex with npm.", "Run codex in a terminal and choose Sign in with ChatGPT.", "In Omnex, Connections → ChatGPT (your subscription) → Start chat."],
    winCommand: "npm install -g @openai/codex",
    macCommand: "npm install -g @openai/codex",
    needs: ["node"],
    page: { id: "connections", label: "Open Connections" },
  },
  {
    id: "node", name: "Node.js", icon: "node", level: "optional", category: "coding",
    tagline: "JavaScript runtime that some add-on tools need.",
    about: "Omnex doesn't need Node.js itself, but OmniRoute and the npm install of Codex do. The LTS (long-term support) version is the safe choice.",
    unlocks: ["Installing Codex CLI with npm"],
    steps: ["Install the LTS version.", "Restart Omnex so it finds node and npm."],
    winCommand: "winget install OpenJS.NodeJS.LTS",
    macCommand: "brew install node",
  },
  {
    id: "omniroute", name: "OmniRoute", icon: "omniroute", level: "optional", category: "local", service: true,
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
    id: "docker", name: "Docker Desktop", icon: "docker", level: "required", category: "sync", service: true,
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
    id: "omnex-mobile", name: "Omnex Mobile (Android)", icon: "omnex-mobile", level: "optional", category: "sync",
    tagline: "Queue prompts and watch tasks from your phone.",
    about: "The Android companion app signs in to your Omnex account and sends prompts to your computer, which runs them as automation tasks, after a usage limit resets if needed. Answers and usage show up on the phone.",
    unlocks: ["Queue prompts from anywhere", "See task status and read answers on your phone", "See which AIs are out of usage and when they reset"],
    steps: ["On your phone, open the latest Omnex release page and download Omnex-Mobile.apk.", "Allow installing from your browser when Android asks, then install.", "Install Tailscale on the phone and turn it on.", "Open Omnex and sign in with your Omnex account.", "On this computer: Server → Phone and PCs → turn on \"Run prompts from my phone on this computer\"."],
    page: { id: "server", label: "Open Server → Phone and PCs" },
    tip: "Automation must be on and global dry run off on the host computer, or phone prompts wait without being sent.",
  },
  // ---- The tools you make games and apps with (found in your projects, sessions and on this PC). ----
  {
    id: "godot", name: "Godot Engine", icon: "godot", level: "optional", category: "games", maker: true,
    tagline: "Free, open-source game engine for 2D and 3D games.",
    about: "Your Godot games and the Godot SDK are built in Godot 4. Godot runs without installing: the download is one program file, and each version keeps its own settings. Export templates (Editor → Manage Export Templates) add Windows, macOS, Android and iOS builds.",
    unlocks: ["Making and running your Godot games", "Exporting builds for Windows, macOS, Android and iOS", "Editing GDScript, scenes and the Godot SDK add-on"],
    steps: ["Download the Godot version your project uses (the project's Project Settings show it).", "Unzip it into the folder you chose and open the Godot program.", "Import your project folder (the one with project.godot).", "For exports, install the matching export templates from the editor."],
    winCommand: "winget install GodotEngine.GodotEngine",
    macCommand: "brew install --cask godot",
    tip: "Keep one Godot version per project. Opening a project in a newer Godot can upgrade its files.",
  },
  {
    id: "roblox-studio", name: "Roblox Studio", icon: "roblox-studio", level: "optional", category: "games", maker: true,
    tagline: "Roblox's free editor for building and publishing Roblox experiences.",
    about: "Roblox Studio builds games for Roblox with Luau scripting, and tests and publishes them to your Roblox account. It updates itself.",
    unlocks: ["Building and testing Roblox experiences", "Luau scripting", "Publishing to Roblox"],
    steps: ["Download Roblox Studio from Roblox's creator site.", "Run the installer and sign in with your Roblox account.", "Start a new place or open one of your experiences."],
    winCommand: "winget install Roblox.RobloxStudio",
  },
  {
    id: "flutter", name: "Flutter SDK", icon: "flutter", level: "optional", category: "games", maker: true,
    tagline: "Google's toolkit for building phone, desktop and web apps from one Dart codebase.",
    about: "Your Flutter apps are written in Dart with Flutter. The SDK includes Dart and the flutter command; Android builds also need Android Studio's Android SDK, and iOS builds need Xcode on a Mac.",
    unlocks: ["Building and running your Flutter apps", "Android, iOS, Windows, macOS and web builds", "flutter doctor to check your setup"],
    steps: ["Download the Flutter SDK zip from flutter.dev.", "Unzip it into the folder you chose (avoid folders that need admin rights).", "Add its bin folder to your PATH.", "Run flutter doctor and follow what it lists."],
    macCommand: "brew install --cask flutter",
    needs: ["android-studio"],
  },
  {
    id: "android-studio", name: "Android Studio", icon: "android-studio", level: "optional", category: "games", maker: true,
    tagline: "Google's IDE with the Android SDK, emulator and build tools.",
    about: "Android builds of your Flutter apps and Godot games need the Android SDK, platform tools and Gradle that Android Studio installs and updates. Its emulator runs Android on this computer.",
    unlocks: ["The Android SDK, build tools and adb", "Android emulators for testing", "Gradle builds for Android plugins and exports"],
    steps: ["Install Android Studio.", "Open it once and let the setup wizard install the Android SDK.", "In SDK Manager, add the platform and build-tools versions your project asks for.", "Point Flutter or Godot at the SDK folder if they don't find it."],
    winCommand: "winget install Google.AndroidStudio",
    macCommand: "brew install --cask android-studio",
    needs: ["jdk"],
  },
  {
    id: "xcode", name: "Xcode", icon: "xcode", level: "optional", category: "games", maker: true,
    tagline: "Apple's tools for building iPhone, iPad and Mac apps (Mac only).",
    about: "iOS and macOS builds of your games and apps are signed and built in Xcode, including the Xcode projects that Godot exports.",
    unlocks: ["iPhone, iPad and Mac builds", "Signing, TestFlight and App Store uploads", "The iOS Simulator"],
    steps: ["On your Mac, install Xcode from the Mac App Store.", "Open it once to finish installing its components.", "Sign in with your Apple developer account in Xcode → Settings → Accounts."],
    tip: "Windows can't run Xcode. Build Apple versions on your Mac or in GitHub Actions.",
  },
  {
    id: "jdk", name: "Java JDK", icon: "jdk", level: "optional", category: "games", maker: true,
    tagline: "Java Development Kit: Android builds and Gradle need it.",
    about: "Gradle, which builds Android apps and Godot's Android plugins, runs on a Java JDK. Version 17 or newer works for current Android builds.",
    unlocks: ["Gradle builds for Android", "Godot Android exports with Gradle", "Java and Kotlin tools"],
    steps: ["Install a JDK (21 is a good choice).", "Restart Omnex and your terminals so java and javac are found.", "If a build can't find Java, set JAVA_HOME to the JDK folder."],
    winCommand: "winget install Oracle.JDK.21",
    macCommand: "brew install openjdk@21",
  },
  {
    id: "vscode", name: "Visual Studio Code", icon: "vscode", level: "optional", category: "devtools", maker: true,
    tagline: "Microsoft's free code editor with extensions for every language.",
    about: "A light code editor you use alongside Omnex for your apps, websites and game scripts. Extensions add Dart and Flutter, GDScript, Rust, Python and more.",
    unlocks: ["Editing code for your games and apps", "Extensions for Flutter, Godot, Rust and Python", "A built-in terminal and Git view"],
    steps: ["Install VS Code.", "Open your project folder.", "Install the extensions it suggests for that project."],
    winCommand: "winget install Microsoft.VisualStudioCode",
    macCommand: "brew install --cask visual-studio-code",
  },
  {
    id: "visualstudio", name: "Visual Studio Community", icon: "visualstudio", level: "optional", category: "devtools", maker: true,
    tagline: "Microsoft's full IDE and C++ build tools for Windows (free for individuals).",
    about: "Visual Studio brings the C++ compiler and Windows SDK that native builds need, such as Rust programs, Godot C++ extensions and Windows desktop apps. Pick workloads in the Visual Studio Installer.",
    unlocks: ["The C++ compiler and Windows SDK for native builds", "Building Rust and Tauri apps on Windows", "Debugging native code"],
    steps: ["Install Visual Studio Community.", "In the Visual Studio Installer, choose the Desktop development with C++ workload.", "Restart your terminal so the build tools are found."],
    winCommand: "winget install Microsoft.VisualStudio.Community",
    tip: "Workloads take 5–40 GB. The Visual Studio Installer can move its download cache and shared files to another drive.",
  },
  {
    id: "rust", name: "Rust", icon: "rust", level: "optional", category: "devtools", maker: true,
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
    id: "python", name: "Python", icon: "python", level: "optional", category: "devtools", maker: true,
    tagline: "Scripting language for your build, art and audio tools.",
    about: "Your game projects use Python scripts for sound effects, narration, art queues and checks. The Python Install Manager installs and updates Python versions on Windows.",
    unlocks: ["Running your project's Python tools", "pip packages for build scripts", "Quick automation scripts"],
    steps: ["Install Python (on Windows, the Python Install Manager).", "Restart your terminal so python and py are found.", "Run python --version to check."],
    winCommand: "winget install Python.PythonInstallManager",
    macCommand: "brew install python",
  },
  {
    id: "gh", name: "GitHub CLI", icon: "gh", level: "optional", category: "devtools", maker: true,
    tagline: "GitHub from the command line: releases, pull requests and Actions.",
    about: "The gh command publishes releases, checks GitHub Actions builds and manages pull requests for your projects. Claude Code and Codex use it for GitHub work too.",
    unlocks: ["Publishing releases and uploading builds", "Checking GitHub Actions runs", "Pull requests and issues from the terminal"],
    steps: ["Install GitHub CLI.", "Run gh auth login and sign in with your GitHub account.", "Run gh repo view in a project folder to check."],
    winCommand: "winget install GitHub.cli",
    macCommand: "brew install gh",
    needs: ["git"],
  },
  {
    id: "copilot-cli", name: "GitHub Copilot CLI", icon: "copilot-cli", level: "optional", category: "devtools", maker: true,
    tagline: "GitHub Copilot's coding agent in your terminal.",
    about: "Copilot CLI works on your code from the terminal with your GitHub Copilot plan, like Claude Code and Codex.",
    unlocks: ["A coding agent that uses your Copilot plan", "Editing and explaining code from the terminal"],
    steps: ["Install Copilot CLI.", "Run copilot in a project folder and sign in with GitHub.", "It needs a GitHub Copilot plan."],
    winCommand: "winget install GitHub.Copilot",
    macCommand: "npm install -g @github/copilot",
  },
  {
    id: "vercel", name: "Vercel CLI", icon: "vercel", level: "optional", category: "devtools", maker: true,
    tagline: "Deploys your web apps and sites to Vercel.",
    about: "Your Next.js web apps deploy to Vercel. The vercel command links projects, pulls environment settings and deploys from the terminal.",
    unlocks: ["Deploying web apps from the terminal", "Preview deployments", "Pulling environment settings with vercel env pull"],
    steps: ["Install Node.js first.", "Install the Vercel CLI with npm.", "Run vercel login, then vercel link in your project folder."],
    winCommand: "npm install -g vercel",
    macCommand: "npm install -g vercel",
    needs: ["node"],
  },
  {
    id: "audacity", name: "Audacity", icon: "audacity", level: "optional", category: "design", maker: true,
    tagline: "Free audio editor for recording and cleaning up sound.",
    about: "Record, trim and clean sound effects, voice lines and music for your games, then export them as WAV, OGG or MP3.",
    unlocks: ["Editing sound effects and voice lines", "Noise removal, fades and loudness", "Exporting WAV, OGG and MP3"],
    steps: ["Install Audacity.", "Open a sound file or record one.", "Export with File → Export Audio in the format your game uses."],
    winCommand: "winget install Audacity.Audacity",
    macCommand: "brew install --cask audacity",
  },
  {
    id: "ffmpeg", name: "FFmpeg", icon: "ffmpeg", level: "optional", category: "design", maker: true,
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
    id: "voice-runtime", name: "Natural voice: sherpa-onnx runtime", icon: "voice", level: "optional", category: "local",
    tagline: "The free program that speaks voice control's replies on this computer.",
    about: "sherpa-onnx (Apache-2.0) turns text into speech with neural voices, entirely on this PC: no account, no key, no cost. Omnex runs it for each reply and plays the result. About 34 MB to download.",
    unlocks: ["Natural-sounding replies in voice control", "Works offline"],
    steps: ["Click Get and choose a folder (for example on G:).", "Omnex downloads it from GitHub, checks its SHA-256 and unpacks it.", "Also get the Kokoro voices, in the same folder."],
    page: { id: "settings", label: "Voice control settings" },
  },
  {
    id: "voice-kokoro", name: "Natural voice: Kokoro voices", icon: "voice", level: "optional", category: "local",
    tagline: "28 natural English voices (US and British) for voice control. Best quality.",
    about: "Kokoro v1.0 (Apache-2.0), packaged for sherpa-onnx. The default voice is Heart (af_heart, US English). About 350 MB to download.",
    unlocks: ["Voice control speaks with a natural voice", "Pick a voice and speed in Settings → General → Voice control"],
    steps: ["Get the sherpa-onnx runtime first.", "Click Get and choose the same folder.", "Omnex checks the file's SHA-256 and unpacks it."],
    page: { id: "settings", label: "Voice control settings" },
  },
  {
    id: "voice-kokoro-small", name: "Natural voice: Kokoro voices (smaller)", icon: "voice", level: "optional", category: "local",
    tagline: "The same voices in a smaller, faster download (int8). Slightly lower quality.",
    about: "Kokoro v1.0 int8 (Apache-2.0), packaged for sherpa-onnx. About 132 MB to download; quicker on older PCs.",
    unlocks: ["A lighter natural voice for voice control"],
    steps: ["Get the sherpa-onnx runtime first.", "Click Get and choose the same folder."],
    page: { id: "settings", label: "Voice control settings" },
  },
];

/** 5.5: switched-off items (OmniRoute, see src-tauri/src/providers/mod.rs DISABLED) aren't offered. */
const DISABLED = ["omniroute"];
export const INSTALLS: InstallInfo[] = CATALOG.filter((i) => !DISABLED.includes(i.id));

export const LEVELS: { id: Level; title: string; hint: string }[] = [
  { id: "required", title: "Required", hint: "Omnex needs these to run" },
  { id: "recommended", title: "Recommended", hint: "unlock the most useful features" },
  { id: "optional", title: "Optional", hint: "add-ons for specific features" },
];

export const CATEGORIES: { id: Category; title: string; hint: string }[] = [
  { id: "local", title: "Local AI", hint: "run models on this computer" },
  { id: "sync", title: "Sync & devices", hint: "your server, your phone and the Omnex window" },
  { id: "coding", title: "Subscriptions & coding", hint: "Claude Code, Codex and the tools they need" },
  { id: "games", title: "Games & apps", hint: "tools you use: the engines and SDKs you build with" },
  { id: "devtools", title: "Code & build", hint: "tools you use: editors, languages and command-line tools" },
  { id: "design", title: "Design & audio", hint: "tools you use: sound, video and image tools for your games" },
];
