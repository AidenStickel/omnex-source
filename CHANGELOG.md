# Changelog

The in-app What's New tab reads `src/lib/changelog.ts`. Keep both in step.

## 5.4.0 (2026-11-29): Omnex Mobile 2.0
- Phone app 2.0 (Android): Home, Chat, Stats, Tasks and PC tabs, notifications screen, model picker grouped Local / Subscriptions / API keys, theme follows the desktop `ui.theme` setting.
- Live link (src-tauri/src/link.rs): HTTPS on port 20130 (configurable) with a self-signed certificate whose SHA-256 fingerprint syncs as `mobile.liveHost` and is pinned by the phone; only loopback/private/Tailscale peers; every request's bearer token is checked against the sync server and must be this PC's account. Routes: hello, status, stats, models, conversations, messages, tasks, control, chat (SSE), chat/cancel.
- Relay mode through the sync server: `phone_requests` gains kind (task/chat/control), payload and result (schema v13). The host runs relayed chats through the normal gateway and a fixed list of controls, and publishes `mobile.pcStatus` (every minute), `mobile.stats` and `mobile.models` (every 10 minutes).
- Push notifications through a self-hosted ntfy server (selfhost/ntfy-setup.ps1, tailnet only).
- Tests: phone pinned-TLS round trip against a real local HTTPS server, SSE parsing, task-action rules, theme mapping and screen renders; desktop HTTPS serve test with certificate fingerprint check.

## 5.2.0 (2026-11-29): Developer Studio, Omnex Mobile, Installs
Includes the 5.0 Developer Studio release.
- Developer Studio: edit files in a granted repository with every save reviewed as a line-by-line diff; stale-file protection; Git status, diffs, staging and checkpoint commits (hooks and signing off); approved commands and test runs; code search; AI code review and debugging; localhost preview.
- Omnex Mobile (Android APK): sign in to your account over Tailscale, queue prompts that run on your computer (after a usage limit resets if needed), follow tasks and read answers, see usage limits. One computer is the phone's host (Settings → Omnex Mobile).
- Installs page: required, recommended and optional software with live detection (version, location, running state), what each unlocks, install steps, copyable commands and official download pages.
- Local AI Center: search downloaded models; browse popular Ollama models with a RAM-fit check; search Hugging Face GGUF models and download them in one click.
- AI Chat and Multi-AI now share one page with a Chat / Multi-AI switch.
- Fixes: checkbox labels no longer wrap away from their box; the Developer page no longer scrolls sideways; Analytics axis labels are no longer clipped; the gateway card says "Checking…" while it loads.

## 4.10.0 (2026-11-28): OmniRoute gateway
- Optional vault key, model discovery, connection health and dedicated provider icon.
- Installed server detection and direct-process localhost start/stop in Local AI Center.
- Gateway stays cloud-classified; offline and privacy restrictions still apply.

## 4.0.0 (2026-11-27): Windows foundation
- Tauri 2 + React desktop shell. Sections: Overview, Chat, Projects, Automation, Local Models, Connections, Analytics, Settings.
- Logo intro with synthesized startup sound.
- Mock streaming chat with stop, regenerate and history in SQLite.
- Split view and extra app windows.
- Delete one or all conversations.
- Windows Credential Manager vault for API keys.
- Signed in-app updates from GitHub Releases.
- What's New tab and hidden developer mode.
