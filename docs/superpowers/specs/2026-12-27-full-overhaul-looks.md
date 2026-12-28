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

## As built: round 2, the finalists deliverable (2026-12-27)

- **PDF:** `docs/Omnex_Overhaul_Finalists.pdf`, 120 landscape pages (1500 x 1040 px), vector screens with in-document links. It starts with Purpose and EX, then the brief and assumptions, the same hub map as round 1, an overview, one chapter per finalist (intro, then per version: an intro page, 9 hub screens and a light sample), 9 "hub by hub" pages, a comparison table, a "what each version does best per hub" grid, next steps and IEEE references.
- **Clickable preview:** `docs/overhaul-looks/preview/finalists.html` (linked from the round-1 `index.html`). One screen is `finalist.html?v=CS-A&h=chat[&t=light][&m=adv][&c=<category>]`; hub links, gears, Settings categories and Simple / Advanced work, and the arrow keys change the version.
- **Generator:** `node docs/overhaul-looks/build.mjs --r2` (with `PLAYWRIGHT_CORE`) writes the PDF; `--r2 --png DIR [--adv]` renders all 90 screens and checks overflow and cut text; `--r2 --pages DIR` renders PDF pages. Round-2 files: `preview/r2-core.js|css` (registry, screen renderer, shared atoms, the one-press local AI block), `preview/r2-<cs|la|or>-<a|b|c>.js` (one file per version: shell, Home and all 8 hub bodies), `preview/r2-cs.css`, `r2-la.css`, `r2-or.css`, `pdf-doc-r2.js`, `pdf-r2.css`. Round 1 is unchanged apart from link routing in `parts.js` and two helper exports in `hubs.js`.
- **The 9 versions:** Clean Slate A Pill Tabs (refined round 1: title and tabs on one row, main area plus a soft side column), Clean Slate B Ask Bar (every hub opens with its own ask box; one centered column), Clean Slate C Side Tabs (hub tabs, gear and Simple / Advanced in a soft left list; content as a board of soft cards); Launcher A Dock & Hero (dock with live status; a hero card above big tiles), Launcher B Shelves (compact floating dock plus a Continue card; every hub is horizontal shelves), Launcher C Big Picture (big dock plus a tab sub-dock; one focus panel and four voice tiles with the phrase to say); Orbit A Ring Menu (ring of hubs with live status rings; center plus satellites), Orbit B Argus Rail (Argus atop a curved hub rail; a HUD rail of Argus's live panels on every hub), Orbit C Top Halo (hubs on a halo arc around Argus; every hub opens with a ring strip of round gauges; Home is a clock dial).
- **Calls made:** What Launcher and Orbit keep is the coordinator's call (marked as an assumption in the PDF). Every version draws its own layout for all 9 hubs; only small atoms (message bubbles, gesture rows, steps, diff, the kept Live Stage, Downloads bar and HUD panels) are shared. The AI hub in every version opens with the one-press "Best models for this PC" (owner's 5 answers on local AI); model sizes and fit bars are estimates. Sample data are realistic examples, not live values. Only each hub's first tab is drawn.
