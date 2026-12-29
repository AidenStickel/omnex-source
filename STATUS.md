# STATUS (generated 2026-12-28 18:56 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.12.0 is published.

| Item | Value |
|---|---|
| Branch / HEAD | overhaul / bf897f7 Handoff 2026-12-28 18:55: main Omnex on f6a76e9; Mac hand control, Code progress card, 32k context; open owner questions in HANDOFF_NOW.md |
| Sync with origin | ## overhaul...origin/overhaul |
| Source version (package.json) | 5.12.0 |
| Published version (live feed) | 5.12.0 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.12.0 | yes (N:\CodingStuff\omnex-build\5.12.0\src-tauri\target\release\bundle\nsis\Omnex_5.12.0_x64-setup.exe) |
| Newest tags | v5.12.0, v5.11.1, v5.11.0, v5.10.1, v5.10.0, v5.9.0 |
| Sync server | OK (200) at https://desktop-o4rslts.tail8b74d9.ts.net |
| Docker containers running | 11 |
| Newest server backup | omnex-db-20261228-023002.sql.gz (2026-12-28 02:30) |

## Uncommitted changes
None.

## Last commits
- bf897f7 2026-12-28 Handoff 2026-12-28 18:55: main Omnex on f6a76e9; Mac hand control, Code progress card, 32k context; open owner questions in HANDOFF_NOW.md
- f6a76e9 2026-12-28 Code page progress card: what the agent is doing now (reading the instructions, thinking, writing, a step, waiting for you), a bar (to-do progress or moving), each step with a check, the elapsed time, and "Done in m:ss" with files changed; thinking is counted from the agent stream
- b33fe8f 2026-12-28 Code page: a Home session shows the home model (e.g. qwen4:35b-a3b), not "Claude Code", in its header, status, board, list and message box; hover says Claude Code is only the file tool
- 7fbe2b3 2026-12-28 Mac showcase and test guide PDF: setup, hands on screen, mouse, Argus, HUD, chat, sync, limits, troubleshooting
- 7b5b974 2026-12-28 Hands on screen and the hands-free mouse on a Mac: Accessibility API moves, resizes, minimizes and closes windows; Quartz events move, click, double-click and scroll; see-through windows (macOS private API) for the hands overlay and HUD; voice close on Mac
- 0931494 2026-12-28 Spotify card: show "Disconnected" right after the status refresh, before loading the runtime; the screen test waits for it (CI flake)
- 81f1fb6 2026-12-28 Mac workflow: a test build can pick Intel, Apple Silicon or both (tag releases still build both)
- 073500a 2026-12-28 Merge auto-voice: Argus voice 2.1 reads numbers/dates/money in words, 2.4 learns pronunciations by voice
- de40af5 2026-12-28 Argus voice 2.4: learn pronunciations by voice (pronounce, you say it wrong, forget, how do you say)
- 6ef547d 2026-12-28 Argus voice 2.1: read numbers, times, dates, money, units, versions, addresses, files, phones and symbols in words
- e8fff9b 2026-12-28 Argus voice 2.1: 241 reading cases and a copy of the server's text rules, written before any rule change
- 9a86f78 2026-12-28 Merge auto into auto-mute; the guide has the mute button chapter

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.