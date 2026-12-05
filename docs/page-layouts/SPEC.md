# Omnex page layouts: 10 per page (spec shared by every generator)

The owner asked (2026-12-05) for "10 different designs/layouts of each page to make them look more organized and put together", as images, for every Omnex app page.

## Pages (18) and folders

| # | Folder | Page | Real source to read for content |
|---|---|---|---|
| 01 | 01-overview | Overview | src/pages/OverviewPage.tsx, src/components/code/CodeBoard.tsx |
| 02 | 02-chat | AI Chat | src/pages/ChatPage.tsx |
| 03 | 03-code | Code | src/pages/CodePage.tsx, src/components/code/* |
| 04 | 04-inbox | Inbox | src/pages/InboxPage.tsx |
| 05 | 05-history | History | src/pages/HistoryPage.tsx |
| 06 | 06-projects | Projects | src/pages/ProjectsPage.tsx |
| 07 | 07-documents | Documents (with the PDF reader) | src/pages/DocumentsPage.tsx, src/pages/PdfReaderPage.tsx |
| 08 | 08-notes | Notes | src/pages/NotesPage.tsx |
| 09 | 09-automation | Automation (workflows, schedules, autopilot) | src/pages/AutomationPage.tsx, WorkflowsPage.tsx, SchedulesPage.tsx |
| 10 | 10-studio | Studio (images, voice, music, video) | src/pages/StudioPage.tsx, ImagesPage.tsx, VoiceStudioPage.tsx |
| 11 | 11-usage | Usage & Stats (usage, analytics, AI status) | src/pages/UsagePage.tsx, AnalyticsPage.tsx, AiStatusPage.tsx |
| 12 | 12-accounts | Accounts | src/pages/AccountsPage.tsx |
| 13 | 13-connections | Connections (connectors, Slack, GitHub) | src/pages/ConnectionsPage.tsx, SlackPage.tsx |
| 14 | 14-installs | Installs (apps, AI models, AI skills) | src/pages/InstallsPage.tsx |
| 15 | 15-models | AI models (local models, model browser) | src/pages/AiModelsPage.tsx, LocalModelsPage.tsx |
| 16 | 16-settings | Settings | src/pages/SettingsPage.tsx |
| 17 | 17-whatsnew | What's New and Roadmap | src/pages/WhatsNewPage.tsx, RoadmapPage.tsx |
| 18 | 18-developer | Developer tools | src/pages/DeveloperPage.tsx |

## The shell (same in every image)

- Real Omnex, never metaphors (the owner rejected concept art). Carbon Pro dark look.
- The left Split Panel with the big Menu button, as in the app's default (look 7 "Split Panel" with menu 10 "Icon launcher"). Reuse docs/code-page-looks/base.css and the markup in docs/code-page-looks/look.html / app.js for it. Logo: src/assets/omnex-logo.png.
- Each image is 1600x1000 PNG. The left panel stays the same; the page area changes.
- The page's real features, buttons and words come from its source file. Mock data only: the profile is "Alex"; never a real name, email or PC hostname.
- Plain American English.

## The 10 layouts (adapt each to the page's content)

1. **Command header**: a large header with title, a one-line summary, a stats strip and the main action on the right; content below in clean stacked sections.
2. **List and detail**: a filterable list on the left of the page area; the selected item's detail on the right.
3. **Bento grid**: tiles of different sizes; the most important information biggest, at a glance.
4. **Tabs and toolbar**: a tab strip under the title; a toolbar with search, filter and sort; content in a tidy grid.
5. **Inspector**: main content in the center; a right inspector panel with properties and actions for the selected item.
6. **Columns**: content grouped into status or category columns (board).
7. **Table first**: a dense, readable table with a sticky header, a bulk-actions bar and filter chips.
8. **Focus**: one centered column with minimal chrome and a floating action bar at the bottom.
9. **Timeline**: a chronological feed with day separators and a small filter/calendar rail.
10. **Workspace**: three panes (tree or sections / main / preview), like a pro tool.

Every layout must look organized: aligned to an 8 px grid, consistent spacing, clear hierarchy (one primary button per view), no clutter, no overflow, no clipped text.

## Output per page

- `docs/page-layouts/<folder>/layout-01.png` … `layout-10.png`
- `docs/page-layouts/<folder>/manifest.json`: `[{ "n": 1, "name": "Command header", "where": "<where the buttons are, one sentence>", "best": "<best for, one sentence>" }, …]`
- Generator scripts live in the folder of the agent that wrote them (`docs/page-layouts/gen-<a|b|c>/`), so they can be re-run.

Rendering: playwright-core from C:/Users/Aiden/AppData/Local/Temp/claude/e6d89baa0e906ed4/fd153f1d-e438-4e98-98fa-86ac8668d216/scratchpad/node_modules/playwright-core with chromium.launch({ channel: "msedge" }); a tiny static server like docs/code-page-looks/serve.mjs.
