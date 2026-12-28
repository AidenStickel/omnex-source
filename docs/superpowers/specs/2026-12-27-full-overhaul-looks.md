# Omnex full visual overhaul: 10 whole-app looks (owner's 15 answers, 2026-12-27)

**Purpose:** Record the owner's decisions for a complete, fresh overhaul of every page, button and element.

**EX:** The owner wants a fresh design that is far more organized and less cluttered, with 39 pages merged into about 9 hubs. The first deliverable is 10 whole-app looks, each shown on every hub as real Omnex screens, in a PDF plus a clickable preview. The owner picks one look, and then it is built.

Owner (verbatim): "cleanup the look of the entirety of omnex app. With every page, button, ui, element, everything changed completely and overhauled. I also want things to be much more organized and less cluttered … make 10 different look examples of every page each with different organizations and looks but make sure each example is much more organized."

| # | Topic | Decision |
|---|---|---|
| 1 | What is still cluttered | Too many buttons per page; too many pages and menu items; settings sprawl. (Dense text was not picked.) |
| 2 | Base | **Completely fresh** (not an evolution of the Dec 26 Linear Pro / Notion restyle). |
| 3 | Visual direction | **Show all in the examples**: the 10 looks cover several directions (e.g. clean JARVIS HUD, minimal Apple-like, pro tool, others). |
| 4 | Density | **Balanced.** |
| 5 | Page count | **About 8–10 hubs** (e.g. Home, Chat, Argus, Code, Create, Camera, Library, System, Settings); old pages become tabs inside a hub. |
| 6 | Hiding extra buttons | **A Simple / Advanced switch** (Simple hides advanced controls app-wide). |
| 7 | Settings | **Both:** one Settings hub with search and about 8 categories, plus a small gear on each hub that opens its section. |
| 8 | Navigation | **Vary it across the examples** (sidebar, top bar, dock, command-first…). |
| 9 | Home screen | **Vary it across the examples** (Argus-first, status dashboard, chat-first…). |
| 10 | Themes | **Near-black + cyan, plus a light version.** |
| 11 | Accent | **Argus cyan (#2fe6ff).** |
| 12 | Motion | **A setting with all three** (subtle / rich JARVIS-style / almost none). **Default: subtle.** |
| 13 | 10 looks | **10 whole-app looks:** each a complete app style shown on every hub. |
| 14 | Format | **A PDF and a clickable preview:** a PDF of real Omnex screens, plus a clickable browser preview. |
| 15 | Must survive (restyled) | **The Companion Live Stage, the Downloads bar and the Argus HUD panels.** The Neon speech bubble was not kept, so it may change. |

Standing rules:
- Concepts are **real Omnex screens** with real nav items, the real logo and real content, in the style of `docs/Omnex_50_Layout_Designs.pdf`. No metaphors (owner rejected those, 2026-11-29).
- Professional, calm and readable.

## As built: the 10 looks deliverable (2026-12-27)

- **PDF:** `docs/Omnex_Overhaul_10_Looks.pdf`, 118 landscape pages (1500 x 1040 px), vector screens with in-document links between hubs.
- **Clickable preview:** `docs/overhaul-looks/preview/index.html` (opens from disk). `look.html?l=1-10&h=<hub>[&t=light][&m=adv][&c=<category>]` draws one screen; hub links, gears, Settings categories, Simple / Advanced and the Look 10 Menu all work.
- **Generator:** `docs/overhaul-looks/build.mjs` (`--png DIR` renders every screen and checks for overflow and cut text; `--pages DIR` renders PDF pages). The PDF and the preview share the same HTML/CSS.
- **Hub map (9 hubs):** Home, Chat, Argus, Camera, Code, Library, AI, System, Settings. Every page id in `src/components/Sidebar.tsx` (46) plus 5 helper screens is mapped to a hub and tab in the PDF's first chapter.
- **The 10 looks:** 1 Argus HUD (icon rail, Argus-first Home, JARVIS HUD), 2 Command (Ctrl K first, palette Home, Raycast-like), 3 Workbench (sectioned sidebar, status dashboard, Linear-like), 4 Clean Slate (centered pill tabs, chat-first, Apple-like), 5 Launcher (bottom dock, launcher grid, calm gaming), 6 Briefing (numbered index, front-page Home, editorial), 7 Orbit (Argus ring launcher, calm sci-fi), 8 Split (top tabs plus an Argus pane, IDE-like), 9 Blocks (top bar plus tab rail, bento board, flat), 10 Focus (Menu button and mega menu, centered column, warm large type).
- **Calls made:** Settings counts as one of the 9 hubs; sample data are realistic examples, not live values; only each hub's first tab is drawn.

## Round 2: three finalists, three variations each (owner, 2026-12-27)

Owner (verbatim): "I've narrowed down my top 3. I want 3 different examples of every page of each 3 … improve upon these 3: clean slate, launcher, Orbit. I really like clean slate so keep that in mind."

| # | Topic | Decision |
|---|---|---|
| 1 | From Clean Slate | **Big greeting + one ask box**, **centered pill tabs on top**, and **its soft, minimal look**. (Lots of empty space was not picked, so density stays balanced.) |
| 2 | From Launcher / Orbit | *Skipped twice; builder's call:* Launcher keeps its **bottom dock + hub tiles + Continue card**; Orbit keeps its **ring around Argus + calm sci-fi glow**. |
| 3 | Hub screens | **Fully different per look**: every hub is redrawn in each variation's own layout, not just a different frame. |
| 4 | Variation | **Clearly different**: the 3 variations of each finalist differ clearly (layout and organization) while staying recognizably that look. |
| 5 | Blend | **Keep each look pure**: Clean Slate, Launcher and Orbit stay distinct; no cross-blending. |

Clean Slate is the favorite, so its 3 variations get the most care. The deliverable is 9 variations × 9 hubs (+ a light sample each), as a PDF plus the clickable preview.
