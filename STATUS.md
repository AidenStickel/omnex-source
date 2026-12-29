# STATUS (generated 2026-12-29 08:33 by scripts/handoff-status.ps1 - do not edit by hand)

**Version 5.12.0 is NOT published yet** (live feed: unknown (offline?)).

| Item | Value |
|---|---|
| Branch / HEAD | overhaul / 1e18741 Docs: Updates Guide PDF rebuilt with today's chapters (Justin on demand, snap to buttons, 60 fps, flicks + full screen, big hands-on update) |
| Sync with origin | ## overhaul...origin/overhaul |
| Source version (package.json) | 5.12.0 |
| Published version (live feed) | unknown (offline?) |
| Signed Windows installer built for 5.12.0 | yes (N:\CodingStuff\omnex-build\5.12.0\src-tauri\target\release\bundle\nsis\Omnex_5.12.0_x64-setup.exe) |
| Newest tags | stable-2026-12-29, v5.12.0, v5.11.1, v5.11.0, v5.10.1, v5.10.0 |
| Sync server | NOT reachable at https://desktop-o4rslts.tail8b74d9.ts.net (is this PC on, Docker running, Tailscale connected?) |
| Docker containers running | 0 |
| Newest server backup | omnex-db-20261228-023002.sql.gz (2026-12-28 02:30) |

## Uncommitted changes
```nM DEVELOPMENT_LOG.md
 M PROJECT_CONTEXT.md
 M STATUS.md
R  HANDOFF_NOW.md -> docs/handoffs/HANDOFF_2026-12-28_1855.md
?? HANDOFF_NOW.md
```

## Last commits
- 1e18741 2026-12-29 Docs: Updates Guide PDF rebuilt with today's chapters (Justin on demand, snap to buttons, 60 fps, flicks + full screen, big hands-on update)
- 4614662 2026-12-29 Hands on update, part 3: Updates Guide chapter, index and glossary, mouse mode drops a pinch the layer takes over
- 87f3d89 2026-12-29 Hands on update, part 2: wired into both modes, settings, moves recorder, point and talk
- 0435bc9 2026-12-29 Hands on update, part 1: the logic for every new gesture, tested at 30 and 60 fps
- 1ac1c02 2026-12-29 Hands on screen: flicks that work and full screen again
- d29dd62 2026-12-29 Merge hands on: snap to buttons (cursor eases onto nearby controls, clicks land on them) and 60 fps hand tracking with automatic drop to 30
- 5255d5d 2026-12-29 60 fps hand tracking: checks up to 60 a second with a 60 fps camera, drops to 30 by itself when it can't keep up or the camera gives about 30 and retries later, shows the real camera rate, same feel at 30 and 60
- 4319a78 2026-12-29 Desk mode plan built to match the projector desk demo video: 13 chapters mapped to features, 6 phases (1-3 need no projector); desk plan PDF section 8 rewritten
- c9b2eaa 2026-12-29 Snap to buttons for the hands-free mouse: the cursor eases onto the nearest button, link, tab, checkbox or text box; pinches land on its center; green ring while snapped; Hands on screen taps snap too
- 3e3b14d 2026-12-29 Docs: projector desk plan adds drag tabs and windows onto the desk (Windows layout steps + Desk mode extras)
- 0ba7336 2026-12-29 Docs: Argus projector desk setup plan PDF (parts, step-by-step setup, uses, Desk mode plan)
- 87cad2c 2026-12-29 Chrome extension: back off while Omnex is closed; the wait survives service-worker wake-ups (was a new omnex.exe helper every 30 s), 2-minute tries after 5 minutes closed

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.