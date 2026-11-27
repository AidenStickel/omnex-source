# Project context (AI handoff)

Read this first when you resume work in any AI tool.

## What Omnex is
A Windows desktop app that puts every AI provider (Claude, ChatGPT, Gemini, Ollama, LM Studio…), project memory, task automation and developer tools in one place. It replaces the PowerShell "Claude Auto-Resume 3.0" project (`N:\Claude-Auto-Resume`). That project becomes Omnex's automation module in release 4.4.

## Source documents
- `N:\Downloads\Omnex_Master_Roadmap_and_Build_Guide.pdf`: the original handbook, with 110 features, the architecture and a step-by-step build guide.
- `docs/Omnex_Build_Roadmap.pdf`: the release plan that assigns all 110 features plus 6 new ones to releases 3.1–6.0. It is generated from `docs/roadmap.json`.

## Where we are (2026-11-27)
- Release **4.0.0 Windows foundation** is built. This covers handbook steps 2 and 3, plus new features N1–N6.
- Next up is release **4.1 Unified chat** (handbook step 4): real Ollama, LM Studio, OpenAI and Anthropic adapters, together with the privacy firewall, the offline switch and spending limits.
- Handbook step 1 (legacy recovery, release 3.1) is only partly done. `control.txt` is OFF and the scheduled task is not registered, but the 113 MB `State\current_task.json` has not been inspected yet.

## Decisions
| Decision | Why |
|---|---|
| Tauri 2 + React + TS, Rust backend | Handbook §16 recommendation. Small binaries and a Rust security boundary. |
| Plain CSS with theme tokens, no Tailwind | Fewer dependencies. Dark, light and OLED themes come from CSS variables. |
| Page state in React, no router library | Desktop app with no URLs. Ctrl+1..8 shortcuts. |
| `rusqlite` (bundled) with `PRAGMA user_version` migrations | Transactional, no external SQLite install. |
| `keyring` → Windows Credential Manager | Secrets never reach SQLite or React (handbook step 3.04). |
| Mock adapter only in 4.0 | Handbook step 3.05: prove streaming, stop, regenerate and persistence before networking. |
| Tauri updater + GitHub Releases | Same model as NestEgg (public releases repo, hourly check, skip version, notes + progress dialog). Tauri adds signature verification. |
| Synthesized intro sound (Web Audio) | No audio asset and no license question. |
| Extra windows created in Rust | All WebView2 windows must share the same browser arguments. |
| Dev mode unlocked by tapping the version 7× | Same pattern as NestEgg. |

## Assumptions to confirm
- Releases publish to the public repo `AidenStickel/Omnex` (confirmed 2026-11-27; `gh` is signed in as AidenStickel). Its `main` branch already has content, and Omnex source has not been pushed there.
- Source lives in the **private** repo `AidenStickel/omnex-source` (remote `origin`), following NestEgg's split between a public releases repo and a private source repo. Tag each published version (`v4.0.0`, …).
- The updater signing key has no password. Consider adding one and setting `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- Trademark and domain checks for "Omnex" have not been done (handbook p.1).
