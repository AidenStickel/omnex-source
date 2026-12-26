# Omnex redesign: Linear Pro + Notion Workspace themes, M2/M3 menus, P2 Companion page

Date: 2026-12-26. Owner's picks after `docs/Omnex_Redesign_5_Concepts.pdf` and `docs/Omnex_Redesign_Menus_and_Companion.pdf`.

## Intent
Owner: "improve the look of every single thing in Omnex, single menu new for every page, all new page looks, more organized". Pain points: too cluttered, inconsistent, hard to find things, looks dated. One consistent design system across all ~42 pages.

## Decisions (owner)
- Build two full look themes: **Linear Pro** (concept c2) and **Notion Workspace** (concept c4). Every page is restyled in both. Each has the variants drawn in the concepts PDF: Linear Pro Graphite (dark default), Snow, Ink; Notion Workspace Soft dark (default), Paper, Sepia.
- Menu: **M2 Sectioned sidebar** is the default. Also build **M3 Top bar + mega-menu**, with a setting (and a quick toggle) to switch between M2 and M3.
- The new menu shows **the same on every page** (one app shell). Today some pages have their own sidebars and menus; those become in-page tabs or sections inside the shell.
- M2 can be **resized horizontally by dragging its edge**: a min width that collapses to an icon rail and a max width, remembered per device, with double-click on the edge to reset. My call: M3 has no width to drag, so its drag applies to the mega-menu panel's height instead.
- Companion page: **P2 Stage hero + cards**. A wide Live Stage with the animation-state chips and an ask line; a "Right now" card (listening, brain/AI, AI usage bars, jobs); settings as cards (Character, Where and when, Calling it, Speech bubble, Seeing, Voice and brain, Play, Status and check-ins, plus Camera and Games); "All settings" links open the full panels.
- Keep as they are, restyled to match: the Companion Live Stage idea, the Downloads bar (Steam Strip), the Neon bubble and CRT Bot style, and the Camera page.

## Constraints
- Start-up JS budget is 1500 KB (now 1450). Theme CSS can be split per theme and loaded lazily; the styles budget is 300 KB (now 283), so the old themes' CSS should be removed or made lazy, not added on top.
- Existing themes: Carbon Pro (current default), Light, Neon and others in Appearance. My call: keep Carbon and Light as choices for now; make Linear Pro Graphite the new default; Notion Workspace is a pick in Appearance.
- File-size cap about 8,000 tokens per file. Checks: `npm run build`, `node --test "tests/ui/*.test.mjs"`, `cargo test`, `cargo clippy --all-targets`.
- The Seven places in `src/lib/places.ts` group the menu (Camera under Chat; Developer marked Advanced).

## Approaches considered
1. Restyle each page's CSS by hand: inconsistent, the cause of today's problem.
2. **One app shell + design tokens per theme, pages built from shared parts** (page header, tabs, cards, rows, lists): chosen. Themes are token sets plus a few theme-specific rules.
3. A component library (shadcn/Radix): too big a dependency change for a Tauri app at its start-up budget.

## Left to the builder
Exact token values (take them from `docs/redesign-concepts/c2.css`, `c4.css` and `mc.css`), the order the pages are converted in, and which old CSS files can be deleted once nothing uses them.
