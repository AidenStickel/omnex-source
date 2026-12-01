# STATUS (generated 2026-12-01 08:23 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.7.1 is published.

| Item | Value |
|---|---|
| Branch / HEAD | main / bbed14c 5.7.1: Carbon Pro theme, edit workspace, per-account live usage, ElevenLabs one-click connect, fewer notices |
| Sync with origin | ## main...origin/main |
| Source version (package.json) | 5.7.1 |
| Published version (live feed) | 5.7.1 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.7.1 | yes (N:\CodingStuff\omnex-build\5.7.1\src-tauri\target\release\bundle\nsis\Omnex_5.7.1_x64-setup.exe) |
| Newest tags | v5.7.1, v5.7.0, v5.6.11, v5.6.10, v5.6.9, v5.6.8 |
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
- bbed14c 2026-12-01 5.7.1: Carbon Pro theme, edit workspace, per-account live usage, ElevenLabs one-click connect, fewer notices
- 4739fee 2026-12-01 Carbon Pro replaces Aurora Glass as the default theme (line icons via NavGlyph and an emoji-to-line-icon font, muted colors); Edit workspace (name, initials, photo, synced); live tokens and context tracked for every Claude/ChatGPT account and recorded under the right account; telemetry tagged per account folder; dashboard token total uses the live logs for today
- fcb026a 2026-12-01 Docs: Carbon Pro looks, five professional variations on six real Omnex screens, plus the line-icon set (design proposals, not applied)
- 9a3fabb 2026-12-01 Docs: five Graphite x Aurora theme looks on real Omnex screens (design proposals, not applied)
- f04d2b8 2026-12-01 Fewer usage notices: one per 15% step by default (10/15/20/25 in Smart alerts), remembered across restarts and reset with each window; context alerts at most every 30 minutes; weekly summary once per week even after restarts; stop clearing and re-setting plan-usage limits every second
- 9978670 2026-12-01 ElevenLabs: one-click Connect that picks up the copied key (checks it, saves it, clears the clipboard), permissions checked without spending credits and learned from refusals, features shown as off with Fix connection instead of errors; audio only plays when you click (no replay on tab or page switches)
- f3334dd 2026-12-01 Handoff: 5.7.0 published on every platform
- b4657c6 2026-12-01 5.7.0: Live foundation (dashboard, history, telemetry, Inbox, insights), Voice Studio with ElevenLabs, version switcher
- 7adc4e5 2026-12-01 5.7 fix: allow the new notice types (agent, pace, context, spike, weekly, reset) found in the real-app test; voice picker fits its card
- 48847cc 2026-11-30 ElevenLabs: explain missing key permissions, fallback model list; log
- 5ac7c9b 2026-11-30 5.7 work: ElevenLabs integration. Voice Studio (speak, my voices, Voice Design, instant cloning with recording, Voice Library, voice changer, audio isolation, speech to text, sound effects, history), ElevenLabs tab in Accounts, card on Connections, Read aloud in chat, previews fetched safely by the backend
- 6dc683d 2026-11-30 5.7 work: version switcher UI (Settings ΓåÆ Developer) with test data choices, GitHub download and downgrade with confirm, test-copy banner, portable exe in releases, test-info command

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.