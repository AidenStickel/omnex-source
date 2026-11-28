<div align="center">

<img width="180" alt="Omnex logo" src="https://github.com/user-attachments/assets/7d36383c-dd9c-4104-b952-45ba14dad95f" />

# Omnex

### Every AI. One destination.

Your all-in-one AI command center for **Windows** and **macOS**. Chat with Claude, ChatGPT, Gemini and local models side by side, automate long jobs, track every dollar, and keep your data on your own machines.

[![Latest release](https://img.shields.io/github/v/release/AidenStickel/Omnex?label=latest&color=8b3df0)](https://github.com/AidenStickel/Omnex/releases/latest)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-1f1b31)](https://github.com/AidenStickel/Omnex/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/AidenStickel/Omnex/total?color=b384f8)](https://github.com/AidenStickel/Omnex/releases)

**[⬇ Download the latest version](https://github.com/AidenStickel/Omnex/releases/latest)**

</div>

---

## ✨ Highlights

| | |
|---|---|
| 🤖 **Every AI in one place** | Claude, ChatGPT, Gemini, OpenRouter, Mistral, DeepSeek, Ollama and LM Studio, plus your **Claude and ChatGPT subscriptions with no API key**. |
| ⚖️ **Multi-AI** | Ask several models at once, run blind comparisons, debates, consensus and review chains. An automatic router picks the right model. |
| 🔁 **Automation that never double-sends** | Queue tasks, schedule and repeat them, and chain them. When you run out of usage, Omnex waits for the reset and continues on its own. |
| ⏳ **Usage alerts** | Omnex pops up when an AI runs out of usage, shows a live countdown to the reset, and notifies you when it's back. |
| 💸 **Know what everything costs** | Spend by model, project and conversation, a month-end forecast, a subscription tracker and a price comparison. |
| 🔄 **Your data, synced, on your terms** | Sign in and sync instantly between computers through **your own self-hosted server**. API keys are end-to-end encrypted. |
| 🖥️ **Local AI center** | Download, load, benchmark and tune local models, with RAM and GPU readouts. |
| 🎨 **Make it yours** | Eight themes with completely different layouts, from a classic sidebar to a radial space menu and an IDE-style workbench. |

---

## ⬇ Download

Go to **[Releases → Latest](https://github.com/AidenStickel/Omnex/releases/latest)** and pick the file for your computer:

| Your computer | File to download |
|---|---|
| **Windows 10/11** (64-bit) | `Omnex_<version>_x64-setup.exe` |
| **Mac with Apple Silicon** (M1–M4) | `Omnex_<version>_aarch64_macos-apple-silicon.dmg` |
| **Mac with Intel** | `Omnex_<version>_x64_macos-intel.dmg` |

<details>
<summary><b>First launch tips</b></summary>

- **Windows:** if SmartScreen says "Windows protected your PC", click **More info → Run anyway**. The installer isn't code-signed yet.
- **Mac:** drag Omnex into **Applications** first, then right-click → **Open** the first time. If updates say "read-only", click **Move to Applications** when Omnex offers it.
- After that, **updates install from inside the app** (Settings → Updates). Every update is signature-checked before it installs.

</details>

---

## 🧭 Features

<details open>
<summary><b>💬 Chat and models</b></summary>

- One chat window for **cloud and local models**, with streaming replies, stop/regenerate, attachments (text, code, images) and branching.
- **Subscription bridge:** chat through your **Claude Pro/Max** or **ChatGPT** plan using the official Claude Code and Codex tools. No API key needed.
- **Split view:** two chats side by side, each with its own model. Send one message to both.
- **Prompt templates** with fill-in blanks, **personas** (reviewer, tutor, editor, or your own), and a **local prompt improver**.
- **Projects and memory:** per-project instructions, approved memories and a searchable knowledge base (keyword + local embeddings).
- Full-text search across every conversation; import from ChatGPT and Claude exports.

</details>

<details>
<summary><b>⚖️ Multi-AI</b></summary>

- **Compare:** send one prompt to 2–4 models and see the answers side by side with cost, tokens and speed.
- **Blind compare:** names hidden; vote for the better answer, then reveal it.
- **Debate**, **consensus** and **review chains** (model A answers, model B checks and improves).
- **Auto router:** picks a model by simple rules you control (task, length, price, local-first). No AI call is needed to decide.
- **Automatic fallback:** if a provider is out of usage or down, Omnex retries on the next model in your list.
- **Structured output** (JSON that matches a schema), a **long-input splitter**, **model capability cards** and **performance scores**.

</details>

<details>
<summary><b>🔁 Automation</b></summary>

- A **task queue** with priorities, drag-to-reorder, **dependencies** ("run after"), **start times** and **repeats** (hourly, daily, weekdays, weekly).
- **Duplicate-proof:** every send is recorded before it happens, so a crash never re-sends a task.
- **Usage-aware:** when a provider reports a limit, tasks wait for the reset time and resume automatically.
- **Approval gates** and **per-task cost caps:** a task pauses for your OK before sending, or before going over budget.
- Dry-run mode, answer verification, auto-continue for cut-off replies, and checkpoints saved to project memory.
- **Computer actions (optional):** the AI can propose opening apps, links or files in folders you allow, or running a command. **Nothing runs until you approve it.**

</details>

<details>
<summary><b>⏳ Usage and notifications</b></summary>

- Detects when **Claude Code, Codex or an API key** runs out, including sessions you run in a terminal.
- **"You're out of usage" popup** with the reset time and a live **days / hours / minutes / seconds** countdown. Continue to your queue, or wait.
- **Low, out and reset** notifications on the desktop and inside the app.
- A **notification center** for updates, usage and tasks.

</details>

<details>
<summary><b>💸 Usage and cost</b></summary>

- **Analytics:** spend, requests and tokens by day, model, project and conversation, plus a heatmap of when you use AI.
- **Month-end forecast** with a budget warning, and a **"saved by local AI"** total.
- **Subscription tracker** (Claude, ChatGPT, Gemini and more) with a reminder before each renewal.
- **Price comparison:** a built-in price list for major providers, live OpenRouter prices and your own overrides.
- A **cost preview** before sending a long message, with a cheaper-model suggestion.
- **Export** to CSV or save a PDF report.

</details>

<details>
<summary><b>🔄 Accounts and sync</b></summary>

- **Sign in** with email or Google. Your accounts appear on the sign-in screen, so you only type your password (or tap **Remember password**).
- **Live sync** between your computers through your **own self-hosted server** (open-source Supabase in Docker; a setup kit is included), or a hosted project.
- **End-to-end encrypted** API keys and tokens, protected by your sync passphrase, plus a printable **recovery key**.
- Works **offline** too: local accounts and a "Use offline on this PC" mode.
- A **profile** with your picture and name.

</details>

<details>
<summary><b>🖥️ Local AI center</b></summary>

- Manage **Ollama** and **LM Studio**: download, load and unload models, run benchmarks, and see RAM and GPU allocation.
- A **speed and computer-use control** next to the chat box (Fast / Balanced / Quality × Light / Normal / Max).
- Saved tuning profiles and start/stop for installed local servers.

</details>

<details>
<summary><b>🛡️ Privacy and safety</b></summary>

- **Privacy firewall** warns before sending emails, phone numbers, card numbers, keys and similar data to a cloud model.
- An **emergency offline switch** blocks every cloud request at once.
- **Monthly budget** limits, and projects that can be **local-only**.
- API keys live in **Windows Credential Manager / macOS Keychain**, never in the database or logs.
- Signed in-app updates; daily automatic backups; snapshots and validated export/restore.

</details>

<details>
<summary><b>🎨 Look and feel</b></summary>

- Themes with their own layouts: **Omnex Dark**, **Light**, **OLED**, **Aurora Glass** (icon rail), **Bento Board** (top bar), **Synthwave Command** (command panel), **Orbit** (radial menu) and **Workbench** (IDE style).
- An animated logo intro, full screen by default (F11 to toggle), a system tray, global shortcuts and an in-app **Roadmap** page.

</details>

<details>
<summary><b>🧰 GitHub and more</b></summary>

- **GitHub page:** browse your repositories, view files and branches, and review commits before they're made.
- **Skills:** import reviewed `SKILL.md` instructions; they stay off until you enable them.
- **Multiple connected accounts** for GitHub, Claude and ChatGPT, with manual switching.
- **Slack messages**, a **storage and drive stats** page, and **Session Sync** for your terminal Claude Code / Codex sessions.

</details>

---

## 🗺️ What's next

- 🔀 **OmniRoute gateway support:** route requests through a local OmniRoute server to many providers with fallback *(in progress)*
- 🧑‍💻 **Developer studio:** code editor, terminal, Git and AI code review
- 📱 **Omnex Mobile:** queue prompts and watch tasks from your phone
- 🧩 **Orchestration, desktop assistant and extensions** (MCP)

The full plan is in the app under **Roadmap**.

---

## ❓ FAQ

<details>
<summary><b>Do I need API keys?</b></summary>

No. You can chat through your existing **Claude Pro/Max** or **ChatGPT** subscription (via the official Claude Code and Codex tools), or use **free local models** with Ollama or LM Studio. API keys are optional for other providers.
</details>

<details>
<summary><b>Where is my data stored?</b></summary>

On your computer. If you turn on sync, it goes to **a server you control** (self-hosted Supabase) or a project you own. API keys are end-to-end encrypted with your passphrase.
</details>

<details>
<summary><b>How do updates work?</b></summary>

Omnex checks GitHub Releases and installs signed updates from inside the app on both Windows and macOS. See **What's New** after each update.
</details>

---

<div align="center">

Made with 💜 by **Aiden Stickel** · Built with Tauri, React and Rust

</div>
