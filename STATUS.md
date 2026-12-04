# STATUS (generated 2026-12-02 22:20 by scripts/handoff-status.ps1 - do not edit by hand)

**Version 5.8.3 is NOT published yet** (live feed: 5.8.2 (windows-x86_64, darwin-aarch64, darwin-x86_64)).

| Item | Value |
|---|---|
| Branch / HEAD | main / a93ef7b Handoff: 5.8.2 published on every platform (Mac done) |
| Sync with origin | ## main...origin/main |
| Source version (package.json) | 5.8.3 |
| Published version (live feed) | 5.8.2 (windows-x86_64, darwin-aarch64, darwin-x86_64) |
| Signed Windows installer built for 5.8.3 | no |
| Newest tags | v5.8.2, v5.8.1, v5.8.0, v5.7.1, v5.7.0, v5.6.11 |
| Sync server | NOT reachable at https://desktop-o4rslts.tail8b74d9.ts.net (is this PC on, Docker running, Tailscale connected?) |
| Docker containers running | 11 |
| Newest server backup | omnex-db-20261202-023001.sql.gz (2026-12-02 02:30) |

## Uncommitted changes
```nM CHANGELOG.md
 M STATUS.md
 M docs/Omnex_Build_Roadmap.pdf
 M docs/roadmap.json
 M mobile/pubspec.yaml
 M package-lock.json
 M package.json
 M src-tauri/Cargo.lock
 M src-tauri/Cargo.toml
 M src-tauri/tauri.conf.json
 M src/lib/changelog.ts
?? docs/Omnex_200_New_Ideas.pdf
?? docs/Omnex_Roadmap_Next_Chapter.pdf
?? docs/ideas-next-200/
?? docs/roadmap-next/
```

## Last commits
- a93ef7b 2026-12-02 Handoff: 5.8.2 published on every platform (Mac done)
- 2862860 2026-12-02 Fix (unreleased): Voice Library Add to my voices shows Adding…/Added or the error on the voice, and is no longer greyed out on a stale permission guess. Handoff: release as 5.8.3
- eb43bae 2026-12-02 Handoff: 5.8.2 published for Windows and Android; Mac pending
- f3a0ac3 2026-12-01 5.8.2: Claude accounts added on a Mac show as signed in; Phone and polish becomes 5.8.3
- fb30896 2026-12-01 Fix (unreleased): Claude accounts added on a Mac show as signed in (per-profile keychain item Claude Code-credentials-<sha256 prefix>; fallback to the account in the folder's .claude.json; sign-out removes the right item). Handoff: ship as 5.8.2, Phone and polish becomes 5.8.3
- adca1c2 2026-12-01 Handoff: 5.8.1 published on every platform (Mac done)
- 94d9163 2026-12-01 Handoff file for the other account: 5.8.1 Mac step, 5.8.2 plan, rules and gotchas (HANDOFF_NOW.md + PDF)
- 9e7dd81 2026-12-01 Handoff: 5.8.1 published for Windows and Android; Mac pending
- a2fe4bd 2026-12-01 5.8.1: the right account, live (in-use account follows activity); Phone and polish becomes 5.8.2
- 47e9487 2026-12-01 Fix: the account in use follows recent Claude Code / Codex activity (30 min), else the one selected in Omnex; plan meters, live view and history follow it (owner saw the wrong account tracked)
- 504f166 2026-12-01 Handoff: 5.8.0 published for Windows and Android; Mac rerun pending
- 40dcfad 2026-12-01 5.8.0: Claude and ChatGPT in Omnex (Artifacts, Canvas, versions, thinking, temporary chats, About you, styles, follow-ups, deep research, images, voice mode) and agents you can steer (approve from Omnex, agents list with Replay, connectors, shared memory, status line), What's New tour

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.