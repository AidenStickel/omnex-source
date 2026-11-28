# Testing

## 4.8.0 validation (2026-11-28)

- npm run build: pass (existing bundle-size advisory).
- cargo test: 134 passed, zero failures.
- cargo clippy --all-targets: pass; pre-existing portability.rs type-complexity warning only.
- Browser workflow checks with mocked Tauri IPC: GitHub import and enable, edit locking, before/after review, expected account + SHA commit fields, account switching, benchmark display; Local AI Center in dark, aurora, bento, synthwave, orbit and workbench.
- Local HTTP fixtures cover model download completion, bounded GitHub responses and task cancellation. Privacy tests cover disabled/local-only skills; account tests cover default/named limit isolation and subscription profiles without API keys.
- Roadmap PDF generated from JSON; 4.8 pages visually inspected.
- Not exercised against real external accounts: new Claude/Codex sign-in, live GitHub commits, multi-GB model downloads, live model benchmarks. These need configured runtimes/accounts; tests do not imply live verification.

First-use checklist: add two named accounts; sign in through the official CLI browser flow; switch and verify provider identity; try GitHub on a disposable branch; review/import a small SKILL.md; load and benchmark an already-downloaded local model; confirm cancelling an Ollama pull and unloading a model. LM Studio download cancellation is performed in LM Studio.


## Automated (run before every release)
| Command | Covers | 2026-11-27 result |
|---|---|---|
| `npm run build` | TypeScript strict type check, Vite production build | Pass |
| `cargo test` (src-tauri) | Migrations, adapters, automation state machine, usage-limit parsing, session sync, computer-action parsing and folder grants, CLI quoting | 91/91 pass (4.6.0): adds sync outbox triggers, newest-edit-wins apply, gid rows and blobs, local-only settings, E2E vault crypto, PKCE (RFC 7636 vector), OAuth callback parsing |
| `cargo clippy --all-targets` | Rust lint | Clean after fixes |
| `node docs/build-roadmap-pdf.mjs` | Every feature assigned to exactly one release | Pass (125 features, 15 releases) |

## Manual Windows checklist (release 4.0)
| # | Step | Expected |
|---|---|---|
| 1 | Launch | Logo intro and sound play; click or Esc skips; app fades in |
| 2 | Settings → turn off intro, relaunch | No intro |
| 3 | AI Chat → send "hello" | Reply streams word by word; title becomes "hello" |
| 4 | Send, then press Stop | Reply ends with a "stopped" badge and survives restart |
| 5 | Send `/error hi` | Error badge and "Simulated provider error" |
| 6 | Regenerate | Last reply is replaced |
| 7 | Split view | Two panes; each model selector is independent; both can stream at once |
| 8 | New window | Second Omnex window opens on Chat with no intro |
| 9 | Delete a conversation open in another window | Confirm dialog; it closes in both windows |
| 10 | Delete all | Confirm dialog; list empties |
| 11 | Close the app mid-stream, relaunch | That message shows "stopped" (Interrupted) |
| 12 | Connections → save a test key | "key …abcd" shown; key is in Credential Manager under "Omnex"; not in omnex.db |
| 13 | Tap the version 7× in Settings | Developer page appears; diagnostics all green |
| 14 | Settings → Check for updates (before any release exists) | "No update has been published on GitHub yet." |
| 16 | Publish a higher version, then open the older install | "Update available" dialog with notes; Download and install shows progress, installs and restarts on the new version |
| 15 | First launch after an upgrade | What's New opens automatically |

Record actual results, build version and hardware here for each release (handbook §26).
