# STATUS (generated 2026-12-28 05:13 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.12.0 is published.

| Item | Value |
|---|---|
| Branch / HEAD | overhaul / 53ae7b2 Handoff 2026-12-28 05:15: main Omnex on 61fcce8, pipeline stopped on glovesScreen flake |
| Sync with origin | ## overhaul...origin/overhaul |
| Source version (package.json) | 5.12.0 |
| Published version (live feed) | 5.12.0 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.12.0 | yes (N:\CodingStuff\omnex-build\5.12.0\src-tauri\target\release\bundle\nsis\Omnex_5.12.0_x64-setup.exe) |
| Newest tags | v5.12.0, v5.11.1, v5.11.0, v5.10.1, v5.10.0, v5.9.0 |
| Sync server | NOT reachable at https://desktop-o4rslts.tail8b74d9.ts.net (is this PC on, Docker running, Tailscale connected?) |
| Docker containers running | 0 |
| Newest server backup | omnex-db-20261228-023002.sql.gz (2026-12-28 02:30) |

## Uncommitted changes
```nM DEVELOPMENT_LOG.md
 M PROJECT_CONTEXT.md
R  HANDOFF_NOW.md -> docs/handoffs/HANDOFF_2026-12-28_0515.md
 M scripts/auto/run-ui-tests.mjs
```

## Last commits
- 53ae7b2 2026-12-28 Handoff 2026-12-28 05:15: main Omnex on 61fcce8, pipeline stopped on glovesScreen flake
- a87f8f0 2026-12-28 Pipeline: the installed exe carries the NSIS bundle-type stamp, so check size and time instead of an exact hash
- b3062fd 2026-12-28 Pipeline: a maximized Claude, Omnex or desktop window no longer counts as a full-screen app (it blocked every install)
- 3edff52 2026-12-28 Golden baseline records the installed commit; handoff 2026-12-28 finished and archived; dev log and Resume here
- 25cce76 2026-12-28 Merge floating Automation button: movable always-on-top pill with on/off switch and a card (task, usage, reports, backup), show/hide on the Autonomy page and by voice
- 309a6fc 2026-12-28 Updates guide: chapter for the floating Automation button
- 9f44138 2026-12-28 Smart Glove Guide: correct the Wi-Fi reset step (press EN, then hold BOOT right after; holding it at power-up starts upload mode)
- 3bec29a 2026-12-28 Merge branch 'overhaul' into worktree-agent-a969b018c8605b0d3
- 07b410b 2026-12-28 Omnex index: refresh data for the automation widget
- fff923e 2026-12-28 STATUS.md refresh (handoff)
- fb9fbdb 2026-12-28 Handoff 2026-12-28: HANDOFF_NOW.md (autonomy live, pipeline waiting to install 61fcce8, widget WIP), old handoff archived, dev log + Resume here
- 674be02 2026-12-28 WIP (handoff): floating automation widget, partial: Rust glance/widget window + UI pill/card + tests; not yet checked or built

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.