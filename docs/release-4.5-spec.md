# Omnex 4.5.0 — "Command center" release spec

Source: roadmap release 4.5 (features 11–15, 17–26, 29, 30) plus the user's
`omnexaidashboard.txt` ideas (new IDs N8–N15). Baseline: v4.4.2 (commit 9a7bfce).

## Roadmap features (4.5)
| ID | Feature | Implementation |
|---|---|---|
| 11 | Visual Task Queue | Automation page: drag/arrow reorder (position column), inline edit of queued tasks |
| 12 | Task Priorities | Exists (low/normal/high/urgent); shown as chips |
| 13 | Task Dependencies | `depends_on` task IDs; a task stays `queued` until all predecessors are `completed` |
| 14 | Scheduled Tasks | `run_at` date-time; worker skips until due |
| 15 | Recurring Tasks | `recurrence` = hourly/daily/weekly/weekdays; on completion a new run is cloned with the next `run_at` |
| 17 | Prompt Templates | Saved prompts with `{{variables}}`; insert in chat composer and task form |
| 18 | Task Checkpoints | Each completed attempt can be saved as a checkpoint note in project memory (progress) |
| 19 | Task History | Exists; adds filters (state, project) |
| 20 | Task Approval Gates | `requires_approval` flag: task pauses as `blocked` "Waiting for your approval" before each send |
| 21 | Live Usage Meter | Per-provider: requests/tokens today and this month; plan providers show limit status |
| 22 | Reset Countdown | When a provider reports a usage/rate limit, its reset time is parsed and shown as a live countdown; the queue waits until then |
| 23 | Live Activity Feed | Streaming feed of automation + chat events (from audit log + events) on Automation page |
| 24 | System Tray Controller | Tray icon: open, pause/resume automation, emergency stop, offline toggle, quit |
| 25 | Emergency Stop | Exists; also in tray and global shortcut |
| 26 | Windows Notifications | Native toasts on task completed / failed / needs approval / usage reset |
| 29 | Session Timeline | Chronological timeline per task and global (attempt + audit events) |
| 30 | Global Keyboard Shortcuts | Ctrl+Alt+O open/focus Omnex, Ctrl+Alt+P pause/resume automation, Ctrl+Alt+S emergency stop |

## New ideas from the user's notes
| ID | Idea (user's words, condensed) | What 4.5.0 delivers | Honest limits |
|---|---|---|---|
| N8 | "As many statistics as possible"; storage & drives page with pie chart and graph | **Statistics**: system (CPU, RAM, uptime, OS), Omnex usage stats; **Storage page**: every drive with used/free pie charts, bar graph, and a breakdown by file type for chosen folders (on-demand scan) | Full-drive file-type scan is capped (time/file count) to stay responsive |
| N9 | Connect Slack, Discord or other chat apps to DM people through Omnex | **Messages** page with **Slack** (user's Slack app token): list channels and DMs, read recent messages, send messages and DMs | **Decision (user, 2026-11-27): Slack only in 4.5.0.** Discord deferred (it would require a bot; personal-account automation is forbidden). Token stored in Credential Manager |
| N10 | Mac build; label Windows vs Mac on GitHub | GitHub Actions workflow builds Windows + macOS (Apple Silicon + Intel) and publishes assets named `…_windows_x64` / `…_macos_aarch64` / `…_macos_x64`; code made portable (Keychain, CLI paths) | Unsigned on macOS unless an Apple Developer ID is added; not tested on a real Mac in this session |
| N11 | Detect Claude/GPT usage; when out of usage, detect reset time | Usage-limit detector for API (429 + retry-after / rate-limit reset headers) and subscription bridge (parses "usage limit … resets at …" messages); provider marked "Out of usage until HH:MM" with countdown; queue auto-waits and resumes | Exact reset time only when the provider states it; otherwise a safe backoff estimate is shown and labeled "estimated" |
| N12 | Phone app to queue prompts remotely; send queued prompts when usage resets; remote control | **Not in 4.5.0.** The desktop side it needs ships now (prompt queue that waits for usage resets, N11). | **Decision (user, 2026-11-27): native iOS/Android app in a later release** (planned as release 5.2 "Omnex Mobile"). Remote desktop until then: Windows Remote Desktop / Chrome Remote Desktop |
| N13 | Messages sent in Omnex also show up in the AI app | Subscription-bridge chats are saved as real **Claude Code / Codex sessions**, so they appear in `claude --resume` / `codex resume` | Not possible for the claude.ai / ChatGPT consumer apps: they have no supported API to post into |
| N14 | Sessions/chats from the AI app streamed into Omnex live | **Session Sync**: Omnex watches local Claude Code (`~/.claude/projects`) and Codex (`~/.codex/sessions`) session files and imports/updates them live as conversations | claude.ai / ChatGPT web and desktop chats are cloud-only; use Import (4.2) for those |
| N15 | Let Omnex use the computer: open apps, edit files, change settings | **Computer actions** with approval: the AI can propose actions (open app/URL, read/write files in folders you grant, run a command); each one shows an Approve/Deny card; everything is audit-logged; off by default | Never runs without approval in 4.5.0; system settings changes are limited to opening the relevant Settings page |

## Safety rules (unchanged and extended)
- Every AI request still passes offline switch, budget, privacy firewall.
- Computer actions: off by default; per-action approval; folder grants; command allow-list; full audit log.
- Computer actions: **every action requires approval** (user decision, 2026-11-27); no auto-approve.
- Mac build: GitHub Actions on the private source repo (user approved running it); unsigned until an Apple Developer ID exists.
- Messaging tokens live only in Windows Credential Manager.
