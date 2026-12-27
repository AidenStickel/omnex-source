# Argus: a full JARVIS-like system (owner's 20 answers, 2026-12-27)

Argus is the holographic companion (spec 2026-12-27-hologram-companion.md). The owner wants it to be a full
JARVIS-like assistant, as capable as possible, local first. Original name and look; no Marvel names or likeness.
Build order chosen by the owner: **Control first**, then everything else, all in one update.

## The 20 answers

| # | Topic | Answer |
|---|---|---|
| 1 | Proactivity | All three as a Companion setting: speaks up when it matters (default) / very proactive / only when asked |
| 2 | Briefings | Morning briefing, evening wrap-up, on-demand "status report"; each can be turned off |
| 3 | Personality | Dry British butler / strictly professional / adapts to me; all selectable, **default: adapts** |
| 4 | Conversation | Keeps talking without the wake word once started; barge-in (interrupt it); obeys only the owner's voice; whisper mode |
| 5 | Smart home | Full capability (lights/RGB, Home Assistant hub, TV/speakers); the owner only has **SignalRGB** now, so voice control of SignalRGB comes first |
| 6 | Operating apps on screen | Three modes as a setting (ask before risky steps / fully on its own / just explain); **default: fully on its own**; money, purchases and passwords always need the owner |
| 7 | PC guardian | Health (temps, graphics memory, disk, RAM; warns and closes hogs), security (odd logins, unknown programs starting, someone at the PC while the owner is away), performance modes (gaming / AI, auto-switch when a game starts) |
| 8 | HUD panels | Floating cyan panels beside Argus when relevant (weather, timers, PC stats, results, lesson steps), fading when done |
| 9 | Memory | Remembers everything, searchable ("what did I say about X last week?"), local, deletable |
| 10 | Inbox | Read and summarize email, draft replies (approved before sending), calendar (read, add, remind), Discord and texts (approved before sending) |
| 11 | Protocols | Ready-made (Gaming, Work, Night, …) plus the owner's own, made by voice |
| 12 | Gaming | Voice control in games, launch games by voice, performance watch, tips and lookups for the game being played |
| 13 | Builder | Build apps and sites by voice (Code mode), fix PC problems (asks before system changes), make its own skills (approved) |
| 14 | Research | Deep research reports with sources; live web answers |
| 15 | Privacy | Local first; cloud AI for hard questions, saying so |
| 16 | Other devices | Skipped (undecided): don't build |
| 17 | Away | Saves non-urgent things and briefs the owner when the camera sees them return |
| 18 | Four monitors | Setting: follow attention / stay where put / home-and-visit; **default: stays where put** |
| 19 | Self-improvement | Setting: overnight with approval for big changes / fully automatic / only when asked; **default: overnight with approval** |
| 20 | First | Control first |

## Build split (parallel builders, each in its own worktree)

1. **Control: protocols, SignalRGB, smart home, performance modes** (answers 5, 11, 7c, 12 partly)
2. **Guardian and away** (answers 7a, 7b, 17, 12 performance watch)
3. **Hands: operating apps on screen** (answer 6), plus gaming voice control and launcher (12)
4. **Talk: conversation, personality, proactivity, briefings, HUD panels, monitors** (answers 1, 2, 3, 4, 8, 18)
5. **Mind: memory, inbox, research, builder, own skills, self-improvement, cloud fallback, game tips** (answers 9, 10, 12 tips, 13, 14, 15, 19)

Each builder first inventories what Omnex already has (modes, the graphics-card monitor N177, three modes N176,
screen help, memory, research, Code mode, skills, the self-improve autopilot, phone ntfy, camera presence…) and
extends it rather than duplicating it. Each adds an as-built section below.

## As built

### Mind (as built)

Answers 9, 10, 12 (tips), 13, 14, 15 and 19. Logic in `src/lib/argus/mind/`, Rust in `src-tauri/src/argus/mind*.rs`
(module `argus_mind`, loaded with `#[path]` so other parts can add their own files under `src-tauri/src/argus/`),
phrases in `src/lib/voice/argusMindCommands.ts` (one install line in `companionCommands.ts`), UI in the lazy
"Argus mind" card on the Companion page (`src/components/argus/mind/`). Deterministic code decides wherever it can;
the local model writes only summaries, drafts, reports, fix plans and skills.

- **Settings** (`settings.ts`, raw keys): `argus.selfImprove` = overnight (default) / auto / asked;
  `argus.mind.cloud` = hard (default) / never / ask; memory on; embeddings auto (on when Knowledge has an embedding
  model); local model `ollama::qwen4:35b-a3b` (measured 14.2 tok/s, 10/10 logic), quick model `ollama::qwen3:1.7b`
  (131.8 tok/s), cloud `claude-cli::sonnet` (plan sign-in, no API key); LM Studio's always-thinking qwen3.5-4b is not
  used on interactive paths. Live answers on, °F, BBC news; build agent Claude Code with Accept edits in a new empty
  folder (Documents\Omnex Projects); own skills on; Discord/text notifications on; reminders 10 min before.
- **Memory (9)**: every voice turn (heard text through a new `heardHooks` list in `v3/turnLog.ts`, replies through
  `ranHooks`) and every companion-chat turn (not private chats) goes into `argus_turns` + FTS5 `argus_turns_fts` in
  the main DB; embeddings (local only, 10-minute back-off after a failure) add meaning search. "What did I say about
  the GPU last week?" is parsed by plain code (time windows: today, yesterday, last week, 3 days ago, on Monday…).
  The Memory tab searches, browses by day, deletes by item / day / all (asks first).
- **Inbox (10)**: email over IMAP/SMTP (hand-written client on rustls + webpki-roots, already in the tree) with an
  app password stored in Windows Credential Manager (`keyring`, entry `argus-mail`); MIME / quoted-printable /
  base64 / encoded words parsed in TS; summaries and reply drafts from the local model; `argus_mail_send` refuses
  without `approved` (the card's Send or a spoken yes to the `argus_send` action, which always asks first).
  Outlook.com needs OAuth, which is not built. Calendar: an .ics feed (read only, with daily/weekly/monthly/yearly
  repeats) plus events added by voice (kept on this PC), spoken agenda and reminders. Discord and phone texts are read
  from a copy of Windows' notification database (`wpndatabase.db`, read only; texts arrive there through Phone Link);
  replies are approve-first and never automated: Argus copies the reply and opens Discord / Phone Link for the owner
  to press Enter (Discord's terms forbid automating a personal account; Phone Link has no send API).
- **Research (14) and game tips (12)**: "deep research on X" runs three key-less DuckDuckGo searches, reads the top
  pages (`research::web`), has the local model write a cited report, and saves it in Documents. Live answers come
  from a fixed list of key-less feeds (Open-Meteo, BBC/NPR/Google News RSS, ESPN's public scoreboard, DuckDuckGo
  instant answers, Wikipedia summaries) through `argus_feed`; they replace the companion's open-the-browser weather and
  news only while live answers are on. Game tips read the game's name from the window in front.
- **Builder (13)**: "build me a timer app" makes a free folder, a Code mode environment and a session (agent and mode
  from the settings) and opens the Code page. "Fix my PC problem: …" reads the last day's Critical/Error events
  (`wevtutil`) plus memory and disk facts, the local model proposes up to 4 PowerShell steps as JSON, plain rules mark
  system changes, and each step runs only after the owner's approval; Rust refuses formatting, partitions, boot
  changes, security off, restore-point deletion, downloads and similar steps even when approved.
- **Own skills and self-improvement (13, 19)**: things Argus couldn't do (failed voice turns, "I can't…" replies)
  are noted by gist; the job (overnight 1–6 am while idle 10+ min and not in Game mode, once a night, skipping while
  the voice autopilot runs) drafts a local skill for misses asked twice, saves it off, tests it with the local model,
  and leaves it waiting for the owner's OK (overnight) or turns it on when the test passes (auto; never trusted, never
  risky tools). "Asked" runs only on "improve yourself".
- **Cloud (15)**: plain-code hardness score (proofs, code, long-form, comparisons, length); hard questions go to the
  cloud model and the answer starts "I asked Claude for that." "Ask Claude / ChatGPT …" and "think hard about …"
  force it, "answer locally …" and "keep everything local" keep it here, offline mode always stays local; a cloud
  failure falls back to the local answer.
- **Phrases**: about 50 entries in the "Argus" group (recall, ask Claude/ChatGPT/the cloud, weather/news/scores/quick
  facts, deep research, tips, email/texts/Discord, send it, calendar, build me, fix my PC, run fix step N, learn how
  to, improve yourself + modes, new skills). Tests: `tests/ui/argusMind*.test.mjs` (5 files, 29 tests, one a screen test of the card) and Rust unit
  tests in `mind.rs`, `mind_mem.rs`, `mind_mail.rs`, `mind_notes.rs`.
- **Checked on the owner's PC**: the notification database copies and opens, and its tables and columns match the
  query (counts only, no content read); Open-Meteo, ESPN and DuckDuckGo answer in the shapes the parsers expect.
- **Not verified on real accounts / hardware**: IMAP/SMTP against Gmail and others, Phone Link texts and Discord
  toasts end to end, Code mode start from voice, the overnight job across a real night, embeddings with a pulled
  model, qwen4's fix plans from real `wevtutil` output, and the voice flow in the running app.
