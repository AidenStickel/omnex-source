# STATUS (generated 2026-12-28 04:49 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.12.0 is published.

| Item | Value |
|---|---|
| Branch / HEAD | overhaul / 25cce76 Merge floating Automation button: movable always-on-top pill with on/off switch and a card (task, usage, reports, backup), show/hide on the Autonomy page and by voice |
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
R  HANDOFF_NOW.md -> docs/handoffs/HANDOFF_2026-12-28.md
 M scripts/auto/baseline-omnex.ps1
```

## Last commits
- 25cce76 2026-12-28 Merge floating Automation button: movable always-on-top pill with on/off switch and a card (task, usage, reports, backup), show/hide on the Autonomy page and by voice
- 309a6fc 2026-12-28 Updates guide: chapter for the floating Automation button
- 9f44138 2026-12-28 Smart Glove Guide: correct the Wi-Fi reset step (press EN, then hold BOOT right after; holding it at power-up starts upload mode)
- 3bec29a 2026-12-28 Merge branch 'overhaul' into worktree-agent-a969b018c8605b0d3
- 07b410b 2026-12-28 Omnex index: refresh data for the automation widget
- fff923e 2026-12-28 STATUS.md refresh (handoff)
- fb9fbdb 2026-12-28 Handoff 2026-12-28: HANDOFF_NOW.md (autonomy live, pipeline waiting to install 61fcce8, widget WIP), old handoff archived, dev log + Resume here
- 674be02 2026-12-28 WIP (handoff): floating automation widget, partial: Rust glance/widget window + UI pill/card + tests; not yet checked or built
- 016b5f1 2026-12-28 Autonomy: every new build goes to Desktop\Omnex Stuff\Versions with its installer and a "What changed" PDF
- 61fcce8 2026-12-28 Merge hand mode 30 fps (hand model alone on GPU, 640 px, drag-tuned), clap wake (relative to room), mic by name + in-use display, health follows real providers, autopilot 5 GB cap; plus pinned golden baseline (code bundle + local AI/voice setup) run by the pipeline after the next install
- 8d06f0a 2026-12-28 Camera + voice fixes: hands on screen at up to 30 fps, double clap wakes, the mic in use is shown, health follows Ollama
- 1dacb51 2026-12-28 Docs: rebuild Updates Guide with the Beginner Glove Guide entry

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.