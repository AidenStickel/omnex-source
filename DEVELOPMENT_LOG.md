# Development log

## 2026-11-27 (later): Releases 4.1–4.4
- **4.1 Unified chat:**
  - Adapters for Ollama, OpenAI-compatible APIs (OpenAI, LM Studio, Gemini, OpenRouter, Mistral, DeepSeek) and Claude over raw HTTP SSE, with server-side refusal fallback.
  - Privacy firewall, offline switch, budget, attachments, model-switch dividers and a context meter.
  - Tests cover the adapters against a local fake HTTP server.
- **4.2 Workspaces:**
  - Projects, project memory, branching, FTS5 search, ChatGPT/Claude import, snapshots, validated export/restore, and daily `VACUUM INTO` backups.
- **4.3 Memory and knowledge:**
  - Knowledge base (FTS plus Ollama embeddings with reciprocal-rank fusion), summaries (model or extractive), global memory and memory permissions.
  - Themes #2 Aurora, #10 Bento and #13 Synthwave from the design PDF.
- **4.4 Automation core:**
  - Task state machine and a supervised worker with heartbeat.
  - Attempt rows written before each send; crashes become `unknown_submission` and are never auto-retried.
  - Backoff using retry-after, continuation on `max_tokens`, verification, and dry run on by default.
  - Theme-specific app layouts: rail, top bar with tiles, command panel.
- Each release is tagged (`v4.1.0`…`v4.4.0`) and built from a git worktree of its tag (`N:\CodingStuff\omnex-build\<ver>`).

**Next actions**
1. Test with real Claude/OpenAI keys and a local Ollama model.
2. Release 4.5: task queue UI with priorities, dependencies, schedules, tray, notifications and global shortcuts.

## 2026-11-27: Release 4.0.0 Windows foundation (Claude Code session)
Picked up from the ChatGPT planning conversation. That chat history could not be read; only the handbook PDF was available.

**Done**
- Installed Node.js 26.13.1 LTS and Rust 1.100.1 with winget. Verified MSVC (VS Community) and WebView2 158.
- Scaffolded Tauri 2 + React + TS in `N:\CodingStuff\Omnex` with identifier `com.omnex.app`. Generated icons from the Omnex logo.
- Handbook step 3:
  - 8 pages with Ctrl+1..8 navigation and dark, light and OLED themes.
  - Rust modules: gateway, storage, security, scheduler, diagnostics.
  - SQLite migrations.
  - Credential Manager vault.
  - Mock streaming chat with stop, regenerate and persistence.
- New features:
  - N1 logo intro + synthesized sound.
  - N2 split view + extra windows.
  - N3 GitHub updater + `scripts/release.ps1`.
  - N4 What's New.
  - N5 developer mode.
  - N6 delete one or all conversations.
- Generated the updater signing key at `%USERPROFILE%\.tauri\omnex.key`. It is not in the repo.
- Wrote `docs/roadmap.json` and `docs/Omnex_Build_Roadmap.pdf`, covering 110 + 6 features across 14 releases.

**Next actions**
1. Run `.\scripts\release.ps1` to publish 4.0.0 to `AidenStickel/Omnex` (repo exists, no releases yet).
2. Release 3.1: inspect a bounded preview of the 113 MB legacy state file.
3. Release 4.1: Ollama adapter first (`list_models`, `health_check`, `stream_chat`, `cancel`), then LM Studio, OpenAI and Anthropic.
