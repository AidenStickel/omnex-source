# Architecture

```
React (src/)                                 Rust (src-tauri/src/)
─────────────                                ─────────────────────
pages/*  ──► lib/api.ts ──invoke/Channel──►  commands.rs  (typed commands only)
                                               ├─ gateway.rs    providers, mock adapter, stream cancel
                                               ├─ storage.rs    SQLite, migrations, transactions
                                               ├─ security.rs   Credential Manager vault, redaction
                                               ├─ scheduler.rs  task states (4.4), legacy status read-only
                                               └─ diagnostics.rs health checks
lib/useUpdater.ts ──► tauri-plugin-updater ──► GitHub Releases latest.json (signed)
```

## Data flow (handbook §16)
UI → validated command → gateway checks (model exists and is available) → adapter → `ChatEvent` stream over a Tauri `Channel` → UI and database. Release 4.1 adds permission, budget and offline checks at the gateway.

## Trust boundaries
- **Secrets:** written by `credential_store` into Windows Credential Manager (`Omnex / provider:<id>`). SQLite keeps only `wincred:` references. Commands return `stored` plus the last four characters. `security::read` is backend-only.
- **Errors:** every command error goes through `security::redact` before it reaches React.
- **Filesystem:** no command takes a path from the frontend. `open_data_dir` opens only the app-data folder.
- **Legacy automation:** Omnex reads `N:\Claude-Auto-Resume\control.txt` and never writes to it.
- **Windows:** capability `default` covers `main` and `omnex-*`. Extra windows are capped at 6.
- **Updates:** minisign public key in `tauri.conf.json`. Unsigned or tampered installers are rejected.

## Database (schema v1)
`settings`, `projects` (seeded `default`/General), `conversations`, `messages` (FK → conversations, ON DELETE CASCADE), `providers` (credential refs), `audit_events`.
- Location: `%APPDATA%\com.omnex.app\omnex.db` (WAL mode).
- Messages left `streaming` by a crash are marked `cancelled` at startup.

## Chat streaming
`chat_send` writes the user message and an empty `streaming` assistant row in one transaction, then spawns the adapter. Events are `started` → `delta`* → `finished{status}`. The final content and status are written once, at the end. `chat_cancel` flips the stream's `AtomicBool`. A closed window drops the channel, which counts as a cancel.

## Multi-window and split view
- **Split view** is two `ChatPane`s inside one window. Each pane has its own conversation, model and stream.
- **New window** (`window_open`) opens `index.html?window=secondary`. Secondary windows skip the intro and the auto update check.
- Conversation changes broadcast `omnex://conversations-changed` to every window, so a deletion closes that conversation everywhere.
