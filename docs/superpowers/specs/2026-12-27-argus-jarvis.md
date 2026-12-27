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
