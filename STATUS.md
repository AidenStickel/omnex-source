# STATUS (generated 2026-12-03 18:37 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.8.4 is published.

| Item | Value |
|---|---|
| Branch / HEAD | main / 816097c Handoff: sync server back up after WSL restart |
| Sync with origin | ## main...origin/main |
| Source version (package.json) | 5.8.4 |
| Published version (live feed) | 5.8.4 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.8.4 | yes (N:\CodingStuff\omnex-build\5.8.4\src-tauri\target\release\bundle\nsis\Omnex_5.8.4_x64-setup.exe) |
| Newest tags | v5.8.4, v5.8.2, v5.8.1, v5.8.0, v5.7.1, v5.7.0 |
| Sync server | OK (200) at https://desktop-o4rslts.tail8b74d9.ts.net |
| Docker containers running | 11 |
| Newest server backup | omnex-db-20261203-023001.sql.gz (2026-12-03 02:30) |

## Uncommitted changes
```nM DEVELOPMENT_LOG.md
 M PROJECT_CONTEXT.md
?? docs/Omnex_200_New_Ideas.pdf
?? docs/Omnex_Roadmap_Next_Chapter.pdf
?? docs/ideas-next-200/
?? docs/roadmap-next/
```

## Last commits
- 816097c 2026-12-03 Handoff: sync server back up after WSL restart
- 3f1f7b9 2026-12-03 Handoff: 5.8.4 built, not published
- 03d4282 2026-12-03 5.8.4 Phone and polish (built, not released)
- a93ef7b 2026-12-02 Handoff: 5.8.2 published on every platform (Mac done)
- 2862860 2026-12-02 Fix (unreleased): Voice Library Add to my voices shows Adding…/Added or the error on the voice, and is no longer greyed out on a stale permission guess. Handoff: release as 5.8.3
- eb43bae 2026-12-02 Handoff: 5.8.2 published for Windows and Android; Mac pending
- f3a0ac3 2026-12-01 5.8.2: Claude accounts added on a Mac show as signed in; Phone and polish becomes 5.8.3
- fb30896 2026-12-01 Fix (unreleased): Claude accounts added on a Mac show as signed in (per-profile keychain item Claude Code-credentials-<sha256 prefix>; fallback to the account in the folder's .claude.json; sign-out removes the right item). Handoff: ship as 5.8.2, Phone and polish becomes 5.8.3
- adca1c2 2026-12-01 Handoff: 5.8.1 published on every platform (Mac done)
- 94d9163 2026-12-01 Handoff file for the other account: 5.8.1 Mac step, 5.8.2 plan, rules and gotchas (HANDOFF_NOW.md + PDF)
- 9e7dd81 2026-12-01 Handoff: 5.8.1 published for Windows and Android; Mac pending
- a2fe4bd 2026-12-01 5.8.1: the right account, live (in-use account follows activity); Phone and polish becomes 5.8.2

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.