# STATUS (generated 2026-12-01 10:23 by scripts/handoff-status.ps1 - do not edit by hand)

Version 5.8.1 is published.

| Item | Value |
|---|---|
| Branch / HEAD | main / a2fe4bd 5.8.1: the right account, live (in-use account follows activity); Phone and polish becomes 5.8.2 |
| Sync with origin | ## main...origin/main |
| Source version (package.json) | 5.8.1 |
| Published version (live feed) | 5.8.1 (windows-x86_64) |
| Signed Windows installer built for 5.8.1 | yes (N:\CodingStuff\omnex-build\5.8.1\src-tauri\target\release\bundle\nsis\Omnex_5.8.1_x64-setup.exe) |
| Newest tags | v5.8.1, v5.8.0, v5.7.1, v5.7.0, v5.6.11, v5.6.10 |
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
- a2fe4bd 2026-12-01 5.8.1: the right account, live (in-use account follows activity); Phone and polish becomes 5.8.2
- 47e9487 2026-12-01 Fix: the account in use follows recent Claude Code / Codex activity (30 min), else the one selected in Omnex; plan meters, live view and history follow it (owner saw the wrong account tracked)
- 504f166 2026-12-01 Handoff: 5.8.0 published for Windows and Android; Mac rerun pending
- 40dcfad 2026-12-01 5.8.0: Claude and ChatGPT in Omnex (Artifacts, Canvas, versions, thinking, temporary chats, About you, styles, follow-ups, deep research, images, voice mode) and agents you can steer (approve from Omnex, agents list with Replay, connectors, shared memory, status line), What's New tour
- fe4be0e 2026-12-01 Fix: answer versions reload when a reply finishes even without a new stream id (found by the 5.8 real-app test)
- 9de8254 2026-12-01 Roadmap: 5.8 ships now; phone parity, phone device updates, data-analysis sandbox, release channels and account health move to 5.8.1 (owner's choice)
- 869c9c0 2026-12-01 5.8 (N101): session replay: a step-by-step timeline (prompts, replies, tool calls, tokens) of any Claude Code or Codex session from today, from the agents list
- ecf357f 2026-12-01 Fix: MemorySuggest component (missed in the previous commit)
- 1e0b1b1 2026-12-01 5.8 (N53): Remember from this chat: the AI suggests up to 6 durable facts, you edit and pick which to save to memory (none in temporary chats)
- 168787c 2026-12-01 5.8 (N103, N109): Habits (weekday x hour heatmap in your time zone, prompts per day, tokens per AI) and Automation runs (success rate, time, tokens, failures by cause) on Spending & charts
- f869094 2026-12-01 5.8 (N61): images in chat: Image toggle makes a picture from your message (local engine first, then cloud), saved as a turn of the chat and shown inline (read only from Omnex's images folder)
- 3b58780 2026-12-01 5.8 (N59): Deep research in chat (Web button, click twice): the AI plans 3-5 searches, Omnex reads up to 12 sources and the answer is a structured, cited report; same offline/project/privacy rules

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.