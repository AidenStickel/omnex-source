# STATUS (generated 2026-11-30 22:42 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.6.11 is published.

| Item | Value |
|---|---|
| Branch / HEAD | main / 157bc95 Roadmap 5.7-6.0: every recommendation split into four updates (Live foundation, Every AI, Agents and control, Platform); earlier plans move to 6.1/6.2; coverage checked |
| Sync with origin | ## main...origin/main |
| Source version (package.json) | 5.6.11 |
| Published version (live feed) | 5.6.11 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.6.11 | yes (N:\CodingStuff\omnex-build\5.6.11\src-tauri\target\release\bundle\nsis\Omnex_5.6.11_x64-setup.exe) |
| Newest tags | v5.6.11, v5.6.10, v5.6.9, v5.6.8, v5.6.7, v5.6.6 |
| Sync server | NOT reachable at https://desktop-o4rslts.tail8b74d9.ts.net (is this PC on, Docker running, Tailscale connected?) |
| Docker containers running | 11 |
| Newest server backup | omnex-db-20261130-023001.sql.gz (2026-11-30 02:30) |

## Uncommitted changes
```nM DEVELOPMENT_LOG.md
 M PROJECT_CONTEXT.md
 M src-tauri/src/lib.rs
 M src-tauri/src/live_usage.rs
 M src-tauri/src/plan_usage.rs
 M src-tauri/src/storage.rs
?? docs/Omnex_200_New_Ideas.pdf
?? docs/Omnex_Roadmap_Next_Chapter.pdf
?? docs/ideas-next-200/
?? docs/omnex-recommendations/report.html
?? docs/roadmap-5.7-6.0/roadmap.html
?? docs/roadmap-next/
?? src-tauri/src/metrics.rs
```

## Last commits
- 157bc95 2026-11-30 Roadmap 5.7-6.0: every recommendation split into four updates (Live foundation, Every AI, Agents and control, Platform); earlier plans move to 6.1/6.2; coverage checked
- f099704 2026-11-30 5.6.11: read project folder names from Windows and Mac paths on any platform (fixes the macOS test)
- b00890d 2026-11-30 Roadmap: 5.7 gets the live foundation (N68-N75 from the recommendations Phase 1; Dashboard Widgets moved from 5.8)
- 7116447 2026-11-30 5.6.11: live usage every second, live token/context tracker, Settings search + categories
- e8dba1b 2026-11-30 5.6.11 work: live usage every second, live token/context tracker for Claude Code and Codex, account switch refreshes everything, Settings search + collapsible categories, collapse button by the logo, rectangular text boxes, Messages hidden
- b5c49a3 2026-11-30 Docs: recommendations PDF for the multi-AI dashboard (31 pages: top 20, audit, tracking catalog with sources, features, plan)
- 6b9a053 2026-11-30 Handoff: 5.6.10 published on every platform; reels 2-4 posted
- c2c3bfb 2026-11-30 Phone app 5.6.10+13 (version bump for the all-platform 5.6.10 release)
- 1592509 2026-11-30 5.6.10: multiple AI accounts, Accounts page, new look
- 63fbf53 2026-11-30 New look: colored-spaces menu, workspace switcher with local offline workspace, live usage in the menu, avatar chat list, animated new-chat logo (for 5.6.10)
- 842e1e6 2026-11-30 Accounts page with multiple Claude/ChatGPT/GitHub accounts, account switcher, roomier new chat (for 5.6.10)
- fc53555 2026-11-30 Solid panels by default; popups, dialogs and menus always solid (for 5.6.10)

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.