# Argus Echo device (future) and the complete Omnex + Argus index (owner's answers, 2026-12-27)

**Purpose:** Record the owner's decisions for a future Echo-style device and for the complete index PDF.

**EX:** The Echo device is a later project: a portable dev-kit speaker with a small screen that talks to Argus on the PC. The index PDF is built now. It pairs code-generated lists with written explanations, and a check fails whenever something in the code lacks an entry.

## Part 1: the Argus Echo device (planned, not built yet)
| # | Topic | Decision |
|---|---|---|
| 1 | Hardware | Mic, speaker and light ring **plus a small screen** (Echo Show-like). It shows Argus's ring, answers, timers and HUD panels. The PC does the thinking. |
| 2 | Build path | **Off-the-shelf dev kit** (e.g. an ESP32-S3 voice kit with a screen, or a similar board) flashed with custom firmware. |
| 3 | Range | **All three:** home Wi-Fi, anywhere via Tailscale, and Bluetooth near the PC. |
| 4 | PC off or asleep | **Both:** it wakes the PC (Wake-on-LAN, "Starting up, sir") and handles the basics itself meanwhile (time, timers, alarms). |
| 5 | How many | **One, and portable** (battery-powered, carried around the house). |

Notes:
- **Inference:** a screen plus battery points to kits such as the ESP32-S3-BOX-3 class. Pick the board when the project starts.
- The PC side already has a phone link and a Tailscale path that the device can reuse (see the index's technical chapter).

## Part 2: the complete index PDF (built now)
| # | Topic | Decision |
|---|---|---|
| 1 | Depth | **Everything, user and technical:** every feature, page, setting, voice phrase, gesture and term, plus ports, servers, files, data folders and APIs (needed for the Echo device). |
| 2 | Layout | **An A–Z glossary, a topic index with page links, and complete tables** of every command, setting, gesture, port and file. |
| 3 | Updates | **Both, checked:** a deterministic script (no AI tokens) generates the lists from the code. Written explanations are added on top. A check fails when something in the code has no glossary entry. |
| 4 | History | **A decisions and versions chapter:** every release and every owner decision, dated. |
| 5 | Size | **One big PDF with clickable links** (contents, index entries and cross-references jump to the page). |

## Part 2 as built (2026-12-27)
- **Output:** `docs/Omnex_Complete_Index.pdf`, one PDF with internal links (contents, glossary see-also and "in the lists" links, topic index, citations, table cross-references).
- **Generator (zero tokens):** `docs/omnex-index/collect.mjs` reads the code: phrase lists and actions (imported with Node type stripping; every exported `CatalogEntry[]`/`ActionDef[]` module, after its `install*()` runs), settings (settings.tsx as text; the settings modules' defaults and key functions; every Tune everything tunable; `*_KEY` constants in the app and `*_SETTING`/`*_KEY` constants in Rust), gestures, Tauri commands (`#[tauri::command]` + handlers.rs), event names, ports, app-data files, browser storage keys, pages and places, Ollama models, roadmap releases and features, CHANGELOG versions and tags. `generate.mjs` writes sorted JSON to `docs/omnex-index/data/`.
- **Glossary:** `docs/omnex-index/glossary/*.json` (term, area, definition, see-also, covers). **Check:** `tests/ui/omnexIndex.test.mjs` fails when an item has no covering term. Ports, pages, files, hand gestures, gesture actions and events are matched one by one; large families match a narrow pattern (phrase group, action group, settings area, Rust module).
- **Chapters:** front (Purpose, EX, contents), overview, A–Z glossary, the generated lists, technical reference (parts/50), decisions and versions (parts/60), Echo device (parts/70), topic index, references (refs/*.json, IEEE numbers by first use).
- **Build:** `PLAYWRIGHT_CORE=<playwright-core> node docs/omnex-index/build.mjs [--png <dir> --pages 1,2]` prints with Edge until page numbers stop moving (page numbers come from the PDF's named destinations), then checks links, "@", "BLUF" and blank pages.
- **Re-run after code changes:** `node docs/omnex-index/generate.mjs` (lists what lacks a glossary term), add terms, then build.
