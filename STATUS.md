# STATUS (generated 2026-12-01 03:59 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.7.0 is published.

| Item | Value |
|---|---|
| Branch / HEAD | main / b4657c6 5.7.0: Live foundation (dashboard, history, telemetry, Inbox, insights), Voice Studio with ElevenLabs, version switcher |
| Sync with origin | ## main...origin/main |
| Source version (package.json) | 5.7.0 |
| Published version (live feed) | 5.7.0 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.7.0 | yes (N:\CodingStuff\omnex-build\5.7.0\src-tauri\target\release\bundle\nsis\Omnex_5.7.0_x64-setup.exe) |
| Newest tags | v5.7.0, v5.6.11, v5.6.10, v5.6.9, v5.6.8, v5.6.7 |
| Sync server | NOT reachable at https://desktop-o4rslts.tail8b74d9.ts.net (is this PC on, Docker running, Tailscale connected?) |
| Docker containers running | 11 |
| Newest server backup | omnex-db-20261201-023001.sql.gz (2026-12-01 02:30) |

## Uncommitted changes
```nM DEVELOPMENT_LOG.md
 M PROJECT_CONTEXT.md
?? docs/Omnex_200_New_Ideas.pdf
?? docs/Omnex_Roadmap_Next_Chapter.pdf
?? docs/ideas-next-200/
?? docs/roadmap-next/
```

## Last commits
- b4657c6 2026-12-01 5.7.0: Live foundation (dashboard, history, telemetry, Inbox, insights), Voice Studio with ElevenLabs, version switcher
- 7adc4e5 2026-12-01 5.7 fix: allow the new notice types (agent, pace, context, spike, weekly, reset) found in the real-app test; voice picker fits its card
- 48847cc 2026-11-30 ElevenLabs: explain missing key permissions, fallback model list; log
- 5ac7c9b 2026-11-30 5.7 work: ElevenLabs integration. Voice Studio (speak, my voices, Voice Design, instant cloning with recording, Voice Library, voice changer, audio isolation, speech to text, sound effects, history), ElevenLabs tab in Accounts, card on Connections, Read aloud in chat, previews fetched safely by the backend
- 6dc683d 2026-11-30 5.7 work: version switcher UI (Settings ΓåÆ Developer) with test data choices, GitHub download and downgrade with confirm, test-copy banner, portable exe in releases, test-info command
- 86799ad 2026-11-30 5.7 work: version switch helper moves folders across directories (found in a dry run), interrupted-swap recovery test
- 156fd78 2026-11-30 5.7 work: version switcher backend (N123) and downgrade from GitHub (N124): OMNEX_DATA_DIR test data, readable data copies (schema undo / compatible backup / fresh), helper that swaps folders for older builds and restores them, interrupted-swap recovery, GitHub releases, portable download, signed in-place install
- c688080 2026-11-30 Docs: Omnex 5.7 every-page book (23 screenshots with what's new)
- fdb5780 2026-11-30 Roadmap 5.7: version switcher (N123) and downgrade from GitHub (N124), owner request
- 6025bfa 2026-11-30 Log: 5.7 Live foundation built (not released)
- f1358a6 2026-11-30 5.7 work: dashboard widgets (28), Inbox (N74), Usage insights (pace, reset calendar, side-by-side accounts, value, local GPU, voice credits, alerts, data health with one-click telemetry, export), pushed updates, AI colors, quick tiles and Ctrl+Alt+A, multi-select delete (N52), API value under answers, cache hit rate, log format alarm, countdown rounding fix
- 2ae373c 2026-11-30 5.7 work: pace forecasts and reset reminders (N71), smart alerts with quiet hours (N72), subscription value (N73), local GPU and Ollama (N81), ElevenLabs credits (N82), history export (N83), per-model tokens, compaction hook

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.