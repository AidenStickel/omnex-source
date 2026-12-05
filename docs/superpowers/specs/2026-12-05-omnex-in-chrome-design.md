# 5.11 Omnex in Chrome: design

Owner request (2026-12-05): "an actual Omnex chrome extension so that omnex can access chrome and do tasks inside of chrome... exactly like the claude chrome extension and more". The 20 answers are in the memory file omnex-decisions-chrome-extension. Publishing 5.11 when it is done is approved.

## Intent

Claude or ChatGPT, running through Omnex, does tasks in the owner's real browser with the owner's sign-ins. Tasks start from the Browser page, AI Chat, the side panel, Browser schedules and the phone; Code sessions get browser tools (MCP) instead of tasks. (5.12: Automation has no Chrome task kind yet.) It matches Claude in Chrome (side panel, tab group, approvals, shortcuts, recording, schedules, developer tools) and adds more: many background tasks, chained shortcuts, page watching, page and writing tools, saving into Omnex, browsing memory, AI history search, voice, and purchases after an OK.

## Goals, non-goals, anti-goals

- Goals: the 20 answers; both connection modes; Chrome, Edge, Brave, Arc, Opera, Vivaldi on Windows and macOS.
- Non-goals: Firefox; a Chrome Web Store listing; the extension working without Omnex open; AIs other than Claude and ChatGPT driving the browser.
- Anti-goals: the AI typing a password or card number; acting on instructions found in a page; buying, sending, deleting, publishing or signing in without the owner's OK; a blocked site being used before the owner allows it.

## Approaches

1. Native messaging (chosen as the default): the browser starts `omnex.exe --chrome-host <origin>`, which relays to the running Omnex. Only the pinned extension ID can start it. Registered per browser by Omnex.
2. Local WebSocket (also built, an option): the extension connects to `ws://127.0.0.1:47319/ext`, pairs once with a 6-digit code shown in Omnex, and keeps a long token. Omnex checks the Origin header is the pinned extension.
3. No extension (rejected): Chrome 136+ ignores remote-debugging switches on the default profile, so the owner's sign-ins are lost.

Owner said "Make option for both", so 1 and 2 ship, with 1 as the default and 2 selectable in the extension's settings.

## Architecture

```
Browser: Omnex extension (MV3)        Omnex desktop app (Rust)
  side panel UI  ─┐                     chrome.rs
  service worker ─┼─ native port ─ omnex.exe --chrome-host ─┐
  content script ─┘                                         ├─ ws://127.0.0.1:47319 (local only)
                    └─ WebSocket (paired token) ────────────┘
                                                            ├─ task engine (agent loop, safety, approvals)
                                                            ├─ chrome_call dispatcher (UI, link /v1/chrome for the phone)
                                                            └─ omnex.exe --chrome-mcp (stdio MCP for Claude Code / Codex)
```

- One local server inside Omnex on 127.0.0.1:47319. Clients: the native host relay (authenticates with the host token in the bridge file: `%LOCALAPPDATA%Omnexchrome-bridge.json` on Windows, `~/Library/Application Support/Omnex/chrome-bridge.json` on macOS, `~/.config/Omnex/chrome-bridge.json` on Linux; the newest running copy writes it), the extension in WebSocket mode (paired token + Origin check), and the MCP relay (host token).
- The agent loop runs in Rust, so phone and scheduled tasks run with no Omnex window open.
- The extension is the hands and eyes: tabs, the "Omnex" tab group, page reading, actions through chrome.debugger (trusted input), screenshots, console and network buffers, history search, recording, highlights, writing help, voice capture, text to speech.

## Protocol (JSON; identical over native messaging and WebSocket)

Envelope: `{"id":"<uuid>","type":"req","method":"<name>","params":{...}}`, reply `{"id":"<same>","type":"res","ok":true,"result":{...}}` or `{"id","type":"res","ok":false,"error":"<message>"}`, events `{"type":"event","method":"<name>","params":{...}}`. Native messaging frames are the browser's 4-byte length + JSON (max 1 MB from host; large results are split by the host into `{"type":"part","id","seq","last","data"}` chunks the extension joins).

Handshake: extension sends `hello {version, browser, mode:"native"|"ws", extId}`; Omnex replies `welcome {omnex, settings}`. WebSocket mode first sends `pair {code}` → `{token}` or `auth {token}`.

Omnex → extension (requests the extension answers):
- `tabs.list {}` → `[{tabId,url,title,active,windowId,inGroup}]`
- `tabs.open {url, background, taskId}` → `{tabId}` (adds the tab to the purple "Omnex" tab group)
- `tabs.close {tabId}`, `tabs.focus {tabId}`
- `page.navigate {tabId,url}` → `{url,title}` after load (15 s cap); `page.back {tabId}`
- `page.read {tabId, maxChars}` → `{url,title,text,elements:[{id,tag,type,label,href,value,checked,sensitive}]}`; ids are `data-omnex-id`, as in browser_agent.rs; `sensitive` marks password, card and one-time-code fields
- `page.act {tabId, op, id?, text?, key?}` with op click | type | select | enter | scroll | key | hover | check → `{ok,msg}`; click and type use chrome.debugger Input events at the element's center; the extension refuses typing into sensitive fields whatever Omnex says
- `page.screenshot {tabId}` → `{jpeg (base64), width, height}`
- `page.eval {tabId, code}` → `{value}` (only for Code sessions)
- `page.console {tabId, since}` → `[{level,text,ts,url}]`; `page.network {tabId, since}` → `[{method,url,status,type,ts}]`
- `page.focusField {tabId, id}` (focus a login field so the owner's password manager or Chrome autofill can fill it)
- `history.search {text, days, max}` → `[{url,title,lastVisit,visits}]`
- `tts.speak {text}`; `notify {title, message}`

Extension → Omnex (requests Omnex answers):
- `chat.ask {text, tabIds, tool}` with tool ask | summarize | translate | extract → `{reqId}`, then events `chat.delta {reqId,text}` and `chat.done {reqId,text,file?}` (extract makes an Excel/CSV/Word/PDF file in Omnex and returns its path)
- `task.start {goal, tabId?, shortcutId?}` → `{taskId}`; `task.list {}`; `task.decide {taskId, allow}`; `task.continue {taskId}`; `task.stop {taskId}`; event `task.update {task}`
- `save.page {url,title,text,selection?,screenshot?,target:"notes"|"project",projectId?}`
- `highlight.save {url,text,note,color,anchor}`; `highlight.list {url}`; `highlight.delete {id}`
- `memory.add {fact, source}` (only when browsing memory is on)
- `write.assist {op: fix|rewrite|shorten|translate|reply, text, context?}` → `{text}`
- `form.profile {}` → profile fields (never passwords or card numbers)
- `shortcut.list|save|delete|run`, `recording.save {name, steps}`; a shortcut can list other shortcuts to chain
- `schedule.list|save|delete`, `watch.list|save|delete`
- `stt.transcribe {audio (base64), mime}` → `{text}`
- `settings.get {}` / `settings.set {...}`
- `sites.allow {host}` / `sites.block {host}`

## Task engine (Rust)

Each task: goal, tab, status (running, waiting, done, failed, stopped), steps, pending approval, the AI (provider and model; only claude-cli, codex-cli, anthropic, openai), source (chat, code, automation, phone, panel). Many run at once; a limit in Settings (default 4).

Step loop: read the page (text first) → ask the AI for one JSON step → check it → act → record. Actions: click, type, select, enter, scroll, key, go, back, newtab, look (a screenshot for the next step), ask, buy, signin, done. Screenshots go to the AI only after `look` or when the page has almost no text.

Safety, independent of the AI:
- Page text is data. The system prompt says so, and actions must use element ids from the last read.
- Risky steps always wait for the owner: send, post, publish, delete, buy, pay, book, accept, sign in or out, settings changes (the 5.9 word list plus the AI's own flag).
- Purchases (`buy`): the approval card shows item, total and the card's last four digits read from the page; after the OK the click happens.
- Sign-in (`signin`): three methods, chosen in settings: the owner signs in and presses Continue; Chrome's password manager (Omnex focuses the field, the owner picks the saved login); a password manager extension (same, with its shortcut named). The AI never sees or types a password.
- Blocked until allowed one by one: banks, payments and crypto; health portals; government and ID; adult and pirated. A built-in host list plus keywords; `sites.allow` adds a host.
- 60 steps per task at most; a stuck page (the same page text five reads in a row) stops with a question.

Approvals reach the extension's panel, Omnex's Inbox and the phone.

## Everything else

- Shortcuts and recordings: recorded steps (click/type/navigate with labels, not coordinates), edited in the panel, saved in Omnex, run as a task with the steps as a plan, chained by listing shortcuts.
- Schedules: Browser → Schedules & watching (and the side panel's Schedule view) hold browser schedules; Omnex opens the browser that connected last when no extension is connected and waits up to 60 s. (Automation's "Chrome task" kind was not built.)
- Page watching: a URL, an optional CSS selector, an interval; Omnex reads the page text in a background tab of the group, compares a hash, and notifies (Inbox, phone) with the change.
- Code sessions: `omnex.exe --chrome-mcp` is a stdio MCP server with tools chrome_tabs, chrome_open, chrome_navigate, chrome_read, chrome_act, chrome_screenshot, chrome_console, chrome_network, chrome_eval. Claude Code gets it through `--mcp-config`; Codex through `-c mcp_servers.omnex_chrome.command=...`. It is a connector in the environment's Skills and connectors panel, on by default.
- Phone: link endpoint `/v1/chrome` (list, start, decide, stop); a Chrome tasks screen in the app.
- Page tools, writing help, saving, highlights, browsing memory (opt-in, off by default), AI history search, voice (push-to-talk, talk and hear back, or off) as in the protocol.
- Install from Omnex: Browser → Setup shows Install: Omnex copies the extension to `<data>/chrome/extension`, shows the folder, and walks the owner through Developer mode → Load unpacked; then it registers the native host for every installed browser. Each Omnex update refreshes the folder (by a hash of its files, stamped in `omnex-build.txt`) and the extension reloads itself.
- Code page: its start screen takes the AI Chat look (hex logo, "<time of day>, <name>", "What should we work on today?", the same composer style).

## Left to the builder

Exact UI layout of the side panel (Carbon Pro look), the blocked-host list, the CSS of highlights, the recorder's step format details, and the MCP tool schemas.
