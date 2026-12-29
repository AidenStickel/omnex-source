# Pill Tabs: the whole app as Clean Slate A (phase 1 foundation, 2026-12-27)

**Purpose:** Record how the owner's pick, Clean Slate A "Pill Tabs", became the real Omnex shell, and how phase 2 restyles every hub on top of it.

**EX:** Omnex now opens in the Clean Slate look: the logo, eight hub pills on one centered bar, the Settings gear, and Simple / Advanced. Pointing at a pill opens a dropdown of that hub's pages under it. Inside a hub, its pages are pill tabs on the title row. Every page id is unchanged. The classic looks stay in Advanced → Appearance → "Classic looks" and load only when picked. Five phase 2 builders restyle the hubs' pages with no shared files.

Owner (verbatim): "I want to go with the new theme as pill tabs. Everything in the examples to be pill tab and all of omnex to be the same as examples. I want the option to hover over each menu button however and it come with the other pages with a drop down menu under the original button with the other pages."

The example is `docs/overhaul-looks/preview/finalist.html?v=CS-A&h=<hub>` (`r2-cs-a.js`, `r2-cs.css`, `r2-core.*`, `base.css`). The earlier decisions in `2026-12-27-full-overhaul-looks.md` still hold: about 9 hubs, Simple / Advanced, near-black + Argus cyan (#2fe6ff) with a light version, and the Companion, Downloads bar, HUD and Live Stage stay.

## What was built

| Part | Files |
|---|---|
| Hub map (9 hubs, page ids unchanged) | `src/lib/pillHubs.ts` |
| Header, hub pills, Simple / Advanced, title row, pill tabs, hub gear, `HubActions` slot | `src/components/pills/PillShell.tsx`, `HubPill.tsx`, `useHoverMenu.ts`, `PillIcon.tsx` |
| Home (greeting, one ask box, 4 suggestions, Tonight / Waiting for you / This PC) | `src/components/pills/PillHome.tsx`, `src/lib/pillHome.ts` |
| Tokens and the soft-pill restyle of every shared part | `src/pills.css` |
| Look "slate" (Dark, Light), default, one-time switch | `src/lib/themes.ts`, `src/lib/settings.tsx` (`ui.pillTabsApplied`) |
| Classic menus split out of start-up | `src/components/shell/Classic.tsx` (lazy), `allNav` moved to `src/lib/hubs.ts` |
| Appearance | `src/components/ThemePicker.tsx`: Clean Slate Dark / Light first; "Classic looks" only in Advanced mode |
| Ctrl+K, Ctrl+1..9, tour | `CommandPalette.tsx` (`pillPalette`), `App.tsx` (`pillNav`), `lib/tour.ts` step "pills" |
| Tests | `tests/ui/pillHubs.test.mjs`, `tests/ui/pillShell.test.mjs` |

## Hub map (every page → hub)

Tabs marked A show only in Advanced mode (Ctrl+K finds every page in either mode; an Advanced page that is open still shows its tab). The first page of each hub is what its pill opens. Ctrl+1..9 open the hubs in this order.

| Hub (Ctrl) | Page id → tab label |
|---|---|
| Home (1) | `overview` Today · `inbox` Inbox · `report` Weekly report · `whatsnew` What's New · `roadmap` Roadmap (A) · old `messages` → Inbox |
| Chat (2) | `chat` Chat · `multi` Multi-AI · `images` Images · `history` History · `chatgpt` ChatGPT (A) · `slack` Slack (A) |
| Argus (3) | `companion` Stage · `voicecontrol` Voice · `voice` Voice Studio (A) |
| Camera (4) | `camera` with its own sections in the menu: Live, Gestures, Face & body, Games, Scan & record, Calls (A); opened with the `omnex:camera-tab` event. No pill tabs (the Camera page keeps its tab row for now). |
| Code (5) | `code` Sessions · `browser` Browser tasks · `automation` Queue & autopilot · `workflows` Workflows · `schedules` Schedules (A) · `github` GitHub (A) · `studio` Developer (A) |
| Library (6) | `projects` Projects · `notes` Notes · `documents` Documents · `pdf` PDF reader · `library` Offline Library |
| AI (7) | `models` Models · `aimodels` Get models · `connections` Connections · `usage` Usage · `analytics` Spending · `improve` Improve · `skills` AI skills (A) · `aistatus` AI status (A) · `selfbuild` Build itself (A) |
| System (8) | `server` Server · `installs` Apps · `downloads` Downloads · `storage` Storage · `pcsetup` New PC setup (A) · `developer` Developer tools (A, developer mode) |
| Settings (9, the gear) | `settings` Settings · `accounts` Accounts · `profile` Profile |

Each hub's gear opens its settings: Home and Argus → Settings General, Chat → Privacy & spending, Code → Live sync, Library → Data, AI → Account & sync (API keys), System → Startup (the category opens unfolded), Camera → the Camera page's Settings tab.

## Hover menu rules

- Pointing at a pill opens its menu after 120 ms (`OPEN_MS`); leaving the pill and the menu closes it after 250 ms (`CLOSE_MS`). A transparent bridge covers the gap, so moving down into the menu never closes it. While one menu is open, pointing at another pill switches at once.
- The menu sits directly under its pill (the Settings gear's menu aligns right). Each row is the page icon and name, an "A" for Advanced-only pages and a count for the Inbox. The open page is marked (`aria-current="page"`, cyan tint).
- Clicking a page opens it and closes the menu. Clicking the pill opens the hub's first page.
- Keyboard: keyboard focus, Enter, Space or ArrowDown open the menu and focus its first page; ArrowUp opens on the last. In the menu, ArrowUp / ArrowDown move (wrapping), Home / End jump, Enter opens, Esc closes and returns focus to the pill, Tab closes. ArrowLeft / ArrowRight move between pills.
- Touch: the first tap on a pill opens its menu; a second tap opens the hub's first page.
- Simple mode hides Advanced-only pages; developer tools also need developer mode.
- ARIA: pill `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`; menu `role="menu"` with `role="menuitem"` rows.

## Tokens (`data-look="slate"`)

| Token | Dark | Light |
|---|---|---|
| page `--rd-bg` | #0b0c0e | #f5f5f7 |
| panel `--rd-surface` | #16181b | #ffffff (shadow 0 1px 3px rgba(0,0,0,.06)) |
| raised `--rd-surface2` | #1e2125 | #ececef |
| line `--rd-line` | #24272c | #e3e3e8 |
| text / muted / dim | #f1f2f4 / #979ba3 / #696d75 | #1d1d1f / #6e6e73 / #9d9da3 |
| accent `--rd-acc` / text accent `--rd-acc2` | #2fe6ff / #2fe6ff | #2fe6ff / #007f99 |
| on-accent `--px-on` | #00161b | #00161b |
| ok / warn / bad | #3ddc97 / #ffb547 / #ff6b78 | #1f9d63 / #b8730a / #d93f4c |

Radii: panels 16 px, inputs 10 px, tab strips 11 px with 8 px tabs, buttons, chips and the Downloads bar fully round. Type: Segoe UI Variable (Display for titles: hub title 26 px, greeting 42 px), body 13 px. Header 64 px; title row 40 px side padding; page body 16 px 40 px.

Shared parts restyled app-wide in `pills.css`: cards and widgets (soft panels, no borders), buttons (pills; primary cyan with dark text), every `role="tablist"` and `.seg` (soft pill tabs), inputs, chips and badges, dialogs, meters (cyan, warn amber), checkboxes as the example's 32 × 18 switches, the Downloads bar as a soft floating strip, and the Chat / Code side panels (their logo row, switch and Menu button hide; the hub pills replace them). The legacy names (`--bg`, `--accent` …) keep coming from `--rd-*` in `tokens.css`.

## Calls made

- **Classic looks are kept, not deleted:** Advanced → Appearance → "Classic looks" (Linear Pro, Notion, Carbon Pro, Light with their variants and menus). Their menus and the old Overview load only when picked (`Classic.tsx`, lazy `OverviewPage`), which took the start-up script from 1500 to below 1490 KB.
- **One-time switch:** every install moves to Clean Slate once (`ui.pillTabsApplied`); anyone on Light, Snow, Paper or Sepia gets Clean Slate Light.
- **Pages kept their ids**, so App.tsx, NAVIGATE, notifications and voice "open X page" (classic labels, unchanged) all work. Ctrl+K names pages "Hub: Page" in Clean Slate.
- **Not pages yet:** the example's Argus "Control" and "Lessons", System "Health" and Camera "Calls" tabs are cards or sections inside existing pages, so they are not hub tabs (System opens on Server). Phase 2 can turn them into pages or sections.
- **Page banners** (`PageBanner`) are hidden in Clean Slate; the title row says what the hub is.
- **Top right** keeps the bell, profile and Exit (owner: Exit quits without asking) beside search, Simple / Advanced and the gear.

## Phase 2 split (parallel builders, no file overlaps)

Locked to the lead (ask, don't edit): `src/App.tsx`, `src/pills.css`, `src/components/pills/*`, `src/lib/pillHubs.ts`, `src/lib/themes.ts`, `src/lib/settings.tsx`, `src/tokens.css`, `src/looks.css`, `src/carbon.css`, `src/redesign.css`, `src/styles.css`, `src/components/NavGlyph.tsx`, `src/components/code/Ico.tsx`. Each builder puts new rules in its own CSS file named below (scoped with `html:root[data-look="slate"]`), puts page buttons on the title row with `HubActions`, and removes duplicated page titles and banners inside its pages.

| Builder | Hubs | Files it owns |
|---|---|---|
| P2-A | Home, Chat | `components/pills/PillHome.tsx` (handed over), `lib/pillHome.ts`, `pages/InboxPage`, `ReportPage`, `WhatsNewPage`, `RoadmapPage`, `ChatPage`, `MultiAIPage`, `ImagesPage`, `HistoryPage`, `ChatGptPage`, `SlackPage`, `MessagesPage`, `components/ChatPane.tsx`, `ChatSidePanel.tsx`, `ChatTools.tsx`, `ChatWorkbench.tsx`, `ChatExtras.tsx`, `components/chatpane/**`; CSS `chat58.css`, `multi.css`, `messaging.css`, new `pills-home-chat.css` |
| P2-B | Argus, Camera | `pages/CompanionPage`, `CompanionChatPage`, `VoicePage`, `VoiceStudioPage`, `LocalVoiceStudio`, `CameraHost`, `CameraPage`, `components/companion/**`, `components/voicepage/**`, `components/voice/**`, `components/camera/**`, `components/argus/**` (Live Stage and HUD stay working), `src/companion/**`; CSS `companion*.css`, `voicePage.css`, `voice.css`, `camera.css`, new `pills-argus-camera.css`. Owns moving the Camera tab row into the title row. |
| P2-C | Code | `pages/CodePage`, `BrowserPage`, `AutomationPage`, `WorkflowsPage`, `SchedulesPage`, `StudioPage`, `components/code/**` (not `Ico.tsx`), `components/BrowserAgent.tsx`, `AutopilotCard.tsx`, `MissionControl.tsx`; CSS `code.css`, `code2.css`, `browser.css`, new `pills-code.css` |
| P2-D | Library, AI | `pages/ProjectsPage`, `NotesPage`, `DocumentsPage`, `PdfReaderPage`, `LibraryPage`, `LocalModelsPage`, `AiModelsPage`, `ConnectionsPage`, `UsagePage`, `AnalyticsPage`, `ImprovePage`, `AiStatusPage`, `SelfBuildPage`, `components/SkillsStore.tsx`, `components/onepress/**`, `components/localskills/**`, `components/brain/**`; CSS `notes.css`, `connections.css`, `usage.css`, `modelslots.css`, `stats.css`, new `pills-library-ai.css` |
| P2-E | System, Settings | `pages/ServerPage`, `ServerGuidePage`, `InstallsPage`, `DownloadsPage`, `StoragePage`, `PcSetupPage`, `DeveloperPage`, `SettingsPage`, `AccountsPage` (also the Code hub's GitHub tab), `ProfilePage`, `components/server/**`, `components/installs/**`, `components/launcher/**`, `components/backup/**`, `components/startup/**`, `components/DownloadsBar.tsx`, `components/ThemePicker.tsx`; CSS `server.css`, `installs.css`, `launcher.css`, `downloadsPage.css`, `downloadsBar.css`, `pcsetup.css`, `themePicker.css`, new `pills-system-settings.css`. Owns the Settings hub as one page with a category list (example) and a System "Health" view. |

Each builder: render its hubs in Clean Slate Dark and Light, Simple and Advanced, next to `finalist.html?v=CS-A&h=<hub>`, and keep its screen tests passing.

## Phase 2 as built: P2-C (Code)

- **Code page** (Clean Slate only; the classic looks keep the side panel): a 300 px sessions column (`components/code/SessionsColumn.tsx`) with the New session pill, a "By status / By project" switch (remembered), and soft session cards grouped Running / Needs you / Failed / Done / Paused (finished sessions count as Done, a stopped one is Paused; Done shows 6, then "Show N more"). "By project" is the classic environment list with its menus and outside-session import. The device / host switch row stays at the bottom.
- **Soft transcript panel** (`components/code/SlateBits.tsx`): session title with a status line (state dot, agent, model, Cloud / Home, worktree branch, cost, plan, tokens, context), Transcript / Changes / Terminal pill tabs, the other panels as round icon buttons. Consecutive tool calls read as one steps list; the latest change shows as a small diff (first hunk of the first file, click opens Changes); summary chips (files changed, +/−, check, Ready to commit) with Review, Pull request and Merge. Panels (Changes, Terminal, Files…) open inside the soft panel in place of the transcript (`components/code/CodePane.tsx`).
- **Title row:** New environment and Import sit on the hub title row (`HubActions`), only while the kept Code page is on screen (`components/code/useShown.ts`). Same for Queue & autopilot (Emergency stop), Workflows (Autonomy) and Developer ("Review every write").
- **Other pages:** Browser's tabs are a pill tab strip; duplicate page titles hide; card titles lose the carbon line; soft chips and approval cards. Styles: `src/pills-code.css` (lazy, Code page) and the Clean Slate block at the end of `src/browser.css` (start-up, about 2.6 KB raw).
- **Tests:** `tests/ui/pillCode.test.mjs`.
## P2-D as built: Library and AI hubs

| Part | Files |
|---|---|
| Library hub: one search with filter pills (All, Projects, Notes, Documents, PDFs, Offline), up to 3 "Continue" cards (newest note, PDF or document, project), a soft table (6 rows, "Show all"), Ctrl+F focuses the search | `src/components/libai/LibraryHome.tsx`, `src/lib/libHome.ts`; drawn at the top of `projects` in Clean Slate |
| AI hub: the one-press "Best models for this PC" soft hero (this PC, the 5 steps, what the last run set up), "Your models" (job, speed and logic from the last one-press test), "Who answers" (this month's local share, Local first / Any AI = `localFirst.enabled`) and "Cloud AI" | `src/components/libai/AiHome.tsx`, `src/lib/aiHome.ts`; drawn at the top of `models` in Clean Slate |
| Icons and the soft panel | `src/components/libai/ui.tsx` |
| Styles (a lazy chunk, 0 KB at start-up) | `src/pills-libai.css`, imported by the hubs' lazy pages |
| Tests | `tests/ui/libAiHome.test.mjs`, `tests/ui/libAiHubsScreen.test.mjs` |

- Title-row buttons (`HubActions`): Library → "New note" (opens Notes with a fresh note), Advanced "Import"; Notes → Checklist, Note; Documents → Page, Blocks; AI → "Get models", Advanced "Benchmark" (scrolls to the graded benchmark); Connections → Detect again; Spending → Export CSV, Save as PDF; Improve → Start / Stop; Build itself → its switch.
- Duplicate titles hidden in Clean Slate: Notes, PDF reader, Offline Library (hero title), Improve, AI status, Build itself (the banner pages already hid theirs). Classic looks are unchanged.
- A Library row opens its page: a note through `omnex.openNote`, a document through the new `omnex.openDoc`, a project in the list below. The PDF reader now remembers the last 8 PDFs and their page on this device (`omnex.pdf.recent`), so the PDF Continue card works.
- Left out: the example's "Add connection" button (Advanced has 9 tabs and Connections is one); the PDF reader's "Open a PDF…" stays in the page (the page stays mounted while hidden, so a title-row button would show on other pages). A PDF card opens the reader; reopening that file by path needs a Rust `pdf_open(path)` later.
## P2-A as built: Home and Chat (2026-12-28)

- **Chat** (`src/pills-homechat.css`, imported by `ChatPage`): the chat list is one soft 290 px column with a cyan "New chat" pill, a round search, and **Today / Earlier** groups (Clean Slate only; other looks keep Today, Yesterday, Previous 7 / 30 days). Simple mode shows one line per chat; Advanced adds the model line. "Compare AIs" and "Images" leave the list (they are hub tabs). The thread is centered (900 px) with a borderless header, cyan-tint user bubbles, muted answer actions and a 20 px soft composer whose second row lines up on the right.
- **Header "More" menu** (`components/chatpane/PaneMore.tsx`, prop `compactHeader`): in Clean Slate, Remember, About you, Summary, Share, On phone, Export, Actions and Claude Code sit in one "⋯ More" menu. Other looks keep the row.
- **Side panel**: in Clean Slate a chat with no remembered choice opens with no right panel, like the example (`panelFor(id, dflt)` in `lib/workbench.ts`). The toolbar still opens Details, Terminal, Changes, Browser and Files.
- **Duplicate titles**: Inbox, Weekly report, What's New, Roadmap, Multi-AI, Images, History, ChatGPT and Slack hide their own `<h1>` in Clean Slate (`.pg-dup`). Their buttons move to the title row with `HubActions`.
- **Home**: the ask box answers on Home (`components/homechat/HomeAsk.tsx`). The reply streams in a soft card under the box with "Continue in Chat →", which opens the same chat. A model chip shows "Smart pick" or a local model for the next message. Suggestions use real data: "Review “task”" for queue tasks that need you and "Run “schedule”" for the next scheduled prompt.
- **Smart pick** (`lib/smartPick.ts`, rule; `lib/smartPickRt.ts`, installed models; `lib/smartPickKey.ts`, key `smart::local`): the default for Home and new chats (`DEFAULT_MODEL`, `chatShared`). A message is **hard** when it has files, code, math, more than 30 words or 280 characters, more than one question mark, or a reasoning word (explain, why, compare, plan, analyze, summarize, debug, review, design, essay, translate…). Everything else is **quick**. Hard goes to Argus → Mind's local model (qwen4:35b-a3b), quick to its quick model (qwen3:4b). When the pick is missing, the other pick answers, then the biggest (hard) or smallest (quick) local model by name. With no local model, the first model of any set-up AI answers (never the test AI), with a hint to AI → Best models for this PC. No AI call decides. Tests: `tests/ui/smartPick.test.mjs`.
- Budgets: start-up JS +4.0 KB (1491 / 1500), styles +3.3 KB (281 / 300). The chip's list, the answer card and the send load on first use.
