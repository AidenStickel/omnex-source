# Autonomy scripts: zero-touch Omnex on this PC (2026-12-28)

Owner goal: Omnex and Argus improve and update themselves 24/7, starting with **zero-touch Omnex** (updates, backups,
health checks). The guardrails are the owner's 20 answers in memory `omnex-decisions-autonomy.md` and
`omnex-decision-update-main-local.md`. This spec covers the **deterministic PowerShell side** in `scripts/auto/`. The
Omnex app side (Inbox, Stop button, Lab button, voice "Argus, stop all work") is built in parallel and must match the
file contract below.

All scripts are Windows PowerShell 5.1, ASCII only, and make **no AI calls, no downloads and no network requests**.
Node helpers use only Node built-ins (`node:sqlite`, `node:test`, `fetch`, `WebSocket`).

## Guardrails the scripts enforce

| Rule (owner answer) | Where |
|---|---|
| This PC installs automatically after every check passes (2, 16) | `update-pipeline.ps1` steps checks, cargo, live-check, benchmark |
| Install only when away (idle 20+ min) or 03:00-06:00, never with a full-screen app (11) | `Test-InstallWindow`, step wait; re-checked after the backup |
| Rollback is never automatic (6) | health failure writes a `problem` report with a Rollback action and stops |
| Backups to G: before every install and daily, keep the newest 30 (5) | `backup-omnex.ps1`, `daily-backup-task.ps1` |
| Never publish, push or touch the signing key (2, 13) | no git push anywhere; `tauri build` with `createUpdaterArtifacts=false`; signing env vars are cleared for every child process |
| Never spend money, small downloads only (4) | the scripts download nothing |
| Lab runs only when the owner starts it (7) | `lab-start.ps1` is never scheduled |
| Report every change to the Inbox and a change log (9, 19) | `Write-AutoReport` + `changelog.md` |
| Stop switch (17) | `STOP` file checked before every step |
| Pause at 95% weekly usage (12, handoff answers) | `handoff-check.ps1` |

Inference (flagged): answer 11 also says "never while using Omnex", so the 03:00-06:00 window still needs 5 idle minutes.

## File contract (shared with the app)

Root: `G:\OmnexWork\auto\` (override: env `OMNEX_AUTO_ROOT`). All JSON is UTF-8 **without** a BOM and written
atomically (a `*.tmp` file in the same folder, then a rename). **The app must ignore `*.tmp` files.**

| Path | Written by | Shape |
|---|---|---|
| `STOP` | app (Stop button, voice), `handoff-check.ps1` | any content; JSON `{ "reason", "at", ... }` or plain text (first line = reason). Present = stop. Delete it to resume. |
| `reports\<id>.json` | every script | `{ id, at, kind, title, body, commit?, version?, actions? }` |
| `status.json` | every script | `{ state, task?, since, usageWeeklyPct?, next? }` |
| `changelog.md` | every script | one line per event: `- YYYY-MM-DD HH:mm:ss \| source \| message` |
| `installed.json` | pipeline, rollback | `{ commit, version, at, via: "pipeline"\|"rollback", snapshot, ... }` |
| `failed.json` | pipeline | `{ commit, step, at, error }`; the same commit is not retried until a new one or `-Force` |
| `builds\<sha7>\` | pipeline | `omnex.exe`, the NSIS installer, `extension\`, `build.json { commit, version, builtAt, installer, exeSha256 }` (newest 5 kept) |
| `bench\last.json` | pipeline | the accepted benchmark bar `{ commit, at, baseline, after }` (moved up only after a good install) |
| `lab\running.json` | lab-start / lab-stop | `{ state: "scenarios"\|"running", pid, exe, commit, version, startedAt, cdpPort, dataDir, lastResults?, passed?, failed?, updatedAt }`; removed when Lab stops |
| `lab\results\<stamp>.json` | lab-start | the scenario result (see cdp-check.mjs) plus `lab\results\<stamp>\` with the Argus test line and a screenshot |
| `quit-request.json` | pipeline, rollback | `{ at, target: "main", reason }` (optional for the app, see below) |
| `logs\` | every script | pipeline, backup, rollback and Lab logs |

Report fields:
- `id`: `YYYYMMDD-HHmmss-<kind>-<6 hex>`, the same as the file name.
- `at`: ISO 8601 with offset, for example `2026-12-28T04:12:09.123-05:00`.
- `kind`: `change` | `approval` | `problem` | `install` | `backup` | `handoff` | `info`.
- `body`: markdown.
- `actions`: `[{ id: "approve"|"decline"|"rollback"|"open", label, arg? }]`. **`arg` is an addition to the contract:**
  for `rollback` it is the snapshot folder to restore; for `open` it is a file or folder path (or `HANDOFF_NOW.md`,
  relative to the project). The key is absent when there are no actions.

Status `state` values: `idle`, `checking`, `building`, `live-check`, `benchmark`, `waiting-install`, `backing-up`,
`installing`, `health-check`, `done`, `failed`, `stopped`, `handoff`, `rolling-back`, `lab-starting`, `lab-running`.
`since` stays the same while `state` and `task` do not change. `usageWeeklyPct` is carried over when a script does not
know it (the worker or the app writes it).

Backups: `G:\OmnexBackups\<YYYY-MM-DD_HHMM>_<version>_<reason>\` (override: env `OMNEX_BACKUP_ROOT`) with `app\`,
`data\` and `manifest.json { version, commit, at, reason, sizeBytes, files, fileCount, app, data, excluded, databases, notes }`.
`files` lists the parts (`["app", "data"]`, like the first pre-install snapshot made by hand on 2026-12-28) and
`fileCount` is the number of files. Only the contract keys are guaranteed in older snapshots.
Reasons: `pre-install`, `daily`, `manual`, `pre-rollback`. Two backups in the same minute with the
same version and reason get `-2`, `-3` after the reason. A backup in progress is named `.partial-<name>` and never
counts as a snapshot.

## What the app builder must match

1. Read `reports\*.json` (skip `*.tmp`), show them in the Inbox, and run actions:
   - `rollback`: `powershell -ExecutionPolicy Bypass -File scripts\auto\rollback-omnex.ps1 -Snapshot "<arg>" -IgnoreStop`
     (`-IgnoreStop`: the click is the owner's own request, so it runs even with the Stop switch on). The script closes
     Omnex itself, so start it detached and let Omnex quit.
   - `open`: open `arg`.
2. Stop button / "Argus, stop all work": write `STOP` (JSON `{ "reason": "owner", "at": ... }`) and run
   `scripts\auto\lab-stop.ps1`. Resume: delete `STOP`.
3. Lab button: run `scripts\auto\lab-start.ps1` (and `lab-stop.ps1` to stop). Show `lab\running.json`.
4. Show `status.json` (state, task, since, next) and offer `changelog.md`.
5. **Test copies (new env vars):** the live check and Lab set `OMNEX_AUTO_COPY=livecheck|lab` and
   `OMNEX_NO_KEY_SEED=1`. The app should honor them:
   - `OMNEX_NO_KEY_SEED=1`: skip `security::seed_test_keys` (today a test copy copies the real API keys into its own
     credential entries on first use; Lab must start without secrets).
   - `OMNEX_AUTO_COPY` set: no microphone or wake word, no sound output, no global shortcuts, no engine autostart, no
     Chrome-extension helper, no notifications, no cloud sync (already off for test copies without `OMNEX_TEST_SYNC`).
   Until then, the scripts already keep those settings out of Lab (see sqlite-tool.mjs), and the live check starts
   from empty data.
6. Optional: when the normal copy (no `OMNEX_DATA_DIR`) sees `quit-request.json` with `target: "main"` and an `at`
   less than 2 minutes old, quit cleanly (as Exit does). The scripts fall back to WM_CLOSE, then a kill of only
   `N:\Omnex\omnex.exe` processes after 30 s. Omnex may hide to the tray on WM_CLOSE, so the quit request avoids the kill.
7. The live check needs these to keep working (scenarios/livecheck.json): `#root` drawn, `.app` without `.app-hidden`,
   a window listener for `omnex:voice-run`, `settings_set` / `settings_get_all`, `omnex:navigate`, and the settings
   `intro.enabled=0`, `device.tutorialDone=1`, `auth.offline=1` taking the app past the intro, tour and sign-in.
   Lab also uses `voice_history_recent`, `voice_speak_server` / `voice_tts_local` and `omnex:camera-tab`.

## Scripts

### backup-omnex.ps1 `-Reason pre-install|daily|manual|pre-rollback`
Options: `-AppDir` (N:\Omnex), `-DataDir` (%APPDATA%\com.omnex.app), `-BackupRoot`, `-ExePath`, `-Keep 30`,
`-SearchMaxMB 200`, `-Commit`, `-IgnoreStop`.
1. Copies the app with robocopy.
2. Copies the data without `EBWebView`, `Cache`, `Code Cache`, `GPUCache`, `temp`, `tmp`, `*.tmp`, and without the
   `search` index when it is over `-SearchMaxMB` (it is 22 MB today, so it is kept). Files in use are skipped and
   noted (robocopy code 8); a fatal robocopy error (16) fails the backup.
3. **Databases:** every `*.db` / `*.sqlite` goes through SQLite's online backup API (`node sqlite-tool.mjs backup`,
   Node's built-in `node:sqlite`). Why: it gives a consistent copy while Omnex keeps writing (the backup restarts if a
   page changes), it folds the `-wal` file in, and the copy is switched to a single self-contained file
   (`journal_mode=DELETE`; Omnex turns WAL back on at open, storage/db.rs). A raw copy of a live WAL database can be
   torn, and VSS needs admin. Fallback without Node: copy the `.db` with its `-wal`/`-shm` only when Omnex is closed;
   with Omnex running the backup fails instead. `PRAGMA quick_check` runs on every copy.
4. Writes `manifest.json`, renames `.partial-<name>` to `<name>`.
5. Keeps the newest `-Keep` folders whose names match the snapshot pattern (sorted by name = by time). Nothing else in
   `G:\OmnexBackups` is ever deleted. Stale `.partial-*` folders older than a day are removed.
6. Reports `backup` (with an Open action) and prints the snapshot folder as its last output line.

### rollback-omnex.ps1 `-Snapshot <folder or name>`
Options: `-AppDir`, `-DataDir`, `-BackupRoot`, `-ExePath`, `-CloseTimeoutSec 30`, `-NoRestart`, `-IgnoreStop`.
Refuses folders outside the backup root, names that are not snapshots, and snapshots without `manifest.json`,
`app\omnex.exe` or `data\`. Closes Omnex (quit request, WM_CLOSE, kill after the timeout; only processes whose
ExecutablePath is the main exe). Takes a `pre-rollback` backup with pruning off (so the oldest snapshot cannot be
pruned while it is being restored). Restores with `robocopy /MIR`; folders the snapshot left out stay as they are;
stale `-wal`/`-shm` files next to restored databases are deleted. Starts Omnex through WMI `Win32_Process.Create`,
updates `installed.json`, reports `install` with "Undo this rollback" (arg = the pre-rollback backup). On a failure
before the app was touched, or after the app was restored, it starts Omnex again so the Inbox works.

### update-pipeline.ps1 `[-Commit <sha>] [-Branch auto] [-RepoPath N:\CodingStuff\Omnex] [-Force] [-NoInstall]`
Other options: `-BuildRoot G:\OmnexWork\omnex-build`, `-TargetDir G:\OmnexWork\target-auto`,
`-CargoLock G:\OmnexWork\cargo-lock` (env `OMNEX_CARGO_LOCK`), `-LiveCheckPort 9345`, `-BenchTolerance 0.5`,
`-AwayMinutes 20`, `-MaxWaitHours 24`, `-LockQuietMin 15`, `-HealthDelaySec 60`, `-MinFreeGB 15`.
One run at a time (`pipeline.lock`, taken over when its owner pid is gone). Steps, each with status + change log +
STOP check:
1. **prepare**: resolve the commit; exit quietly when it is already installed or already failed (unless `-Force`);
   fail when the target drive has under 15 GB free (G: ran out on 2026-12-27).
2. **worktree**: `git worktree add --detach G:\OmnexWork\omnex-build\auto-<sha7>`; `node_modules` is a junction to
   the repo's. Removal always runs `cmd /c rmdir` on the junction first, checks it is gone, then
   `git worktree remove --force` (deleting through a junction would wipe the repo's node_modules).
3. **checks**: `npx --no-install tsc`; `run-ui-tests.mjs` (all `tests/ui`, concurrency at most 8; when the only
   failures are known flaky files, each is re-run alone once: companionChatScreen, voice3Controller,
   voiceCustomScreen, voiceBrainViewScreen, cameraAirScreen, cameraGestureScreen); `npm run build`.
4. **cargo** under the shared lock (mkdir, left empty like the builders' own; a lock left by a killed run is removed
   once no build program ran for `-LockQuietMin` minutes in a row, and only while the folder is empty): `cargo test -q`,
   `cargo clippy -q --all-targets -- -D warnings`, then `npx tauri build --config <auto>\tauri-auto.json`
   (`{"bundle":{"createUpdaterArtifacts":false}}`: no signing key needed). `CARGO_TARGET_DIR=G:\OmnexWork\target-auto`,
   `CARGO_BUILD_JOBS=3`. The live check needs the built exe, so the build moved before it (the task list had it after).
5. **stage**: copies the exe and installer to `builds\<sha7>`.
6. **live-check**: fresh `livecheck-data` and `livecheck-webview` folders, the staged exe started through a launcher
   `.cmd` (WMI, hidden) with `OMNEX_DATA_DIR`, `WEBVIEW2_USER_DATA_FOLDER`, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`
   (`--remote-debugging-port=9345` plus the app's own flags, which the env var replaces), `OMNEX_NO_KEY_SEED=1`,
   `OMNEX_AUTO_COPY=livecheck`. Test copies skip the single-instance guard (startup.rs), so this runs next to the
   main Omnex. `cdp-check.mjs` runs `scenarios/livecheck.json`; then the copy is closed.
7. **benchmark**: `node scripts/understanding-score.mjs` (zero tokens: rules + recorded answers) in the worktree;
   `baseline.overall` and `after.overall` may not drop more than 0.5 points below `bench\last.json`.
8. The worktree is removed (disk) before the wait. With `-NoInstall` it reports a `change` and stops here.
9. **wait**: every 60 s until `Test-InstallWindow` says yes (idle from `GetLastInputInfo`; full screen from
   `SHQueryUserNotificationState` 2/3/4 or a foreground window covering its monitor), up to 24 h.
10. **backup**: `backup-omnex.ps1 -Reason pre-install`, then the window is checked again (back to waiting if the
    owner returned).
11. **install**: closes the main Omnex gracefully, runs `<installer> /S /D=N:\Omnex` through WMI, waits up to 10 min,
    checks that `N:\Omnex\omnex.exe` now has the staged exe's SHA-256, starts Omnex through WMI.
12. **health**: after 60 s the main exe must run with a top-level window titled `Omnex...`. If not: `problem` report
    with Rollback (arg = the pre-install snapshot) and Open log, `failed.json`, status `failed`. No automatic rollback.
13. **report**: `installed.json`, `bench\last.json` from the candidate, an `install` report with Rollback.
Any failure: a `problem` report naming the step with the last 25 log lines; if it happened during install, Omnex is
started again so the Inbox works. The worktree, the cargo lock, the pipeline lock and the live copy are always
cleaned up.

### daily-backup-task.ps1 `-Install | -Remove [-At 04:30] [-DryRun]`
Copies `scripts\auto` (without tests) to `<auto>\bin` and registers "Omnex Auto - Daily Backup": Windows PowerShell
running `bin\backup-omnex.ps1 -Reason daily` daily at 04:30, current user, interactive logon (no stored password, no
admin), StartWhenAvailable, 2 h limit. `-DryRun` prints the plan.

### lab-start.ps1 / lab-stop.ps1
Start: refuses with STOP; picks the newest staged build, copies it to `lab\bin`, resets `lab\data` and `lab\webview`
(unless `-KeepData`), exports non-secret settings (`sqlite-tool.mjs settings`: drops keys matching key, token,
secret, password, auth, session, account, email, sync, cloud, url, path, folder, dir, wake, mic, hotkey, autostart,
engine, chrome, notifications, Spotify, GitHub and more, and values that look like API keys, e-mail addresses, file
paths or blobs; forces intro off, tutorial done, offline sign-in), starts Lab on CDP 9346, writes `running.json`, runs
`scenarios/lab-scenarios.json` (9 hubs, "what time is it", "open the notes page", an Argus line rendered to a file
through the local speech server or Kokoro and never played, the camera page, a screenshot) and reports `info` or
`problem` with a step table. Lab keeps running until `lab-stop.ps1` (or `-StopAfter`). Stop: closes only
`lab\bin\omnex.exe`, removes `running.json`, reports `info`.

### handoff-check.ps1 `[-WeeklyPct <n>] [-Threshold 95]`
No Claude call. Uses `-WeeklyPct` or `usageWeeklyPct` from `status.json`. Below the threshold it only records the
number. At or above: writes `STOP` `{ reason: "handoff", at, weeklyPct }`, status `handoff`, one `handoff` report.
Exit 3 when the handoff is on. The worker writes the real handoff (HANDOFF_NOW.md, the PDF, the Inbox note).

### Helpers
- `lib/auto-common.ps1`: paths, atomic JSON, reports, status, change log, STOP, idle and full-screen checks,
  process close/start (WMI), test-copy launcher, mkdir locks, logged child processes.
- `lib/pipeline-lib.ps1`: worktree + junction, benchmark compare, staged builds.
- `cdp-check.mjs`: scenario runner over CDP (steps: waitPage, settings, reload, eval, invoke, listeners, navigate,
  voice, speakToFile, screenshot, noConsoleErrors; `soft` steps only warn; `ignoreConsole` regexes).
- `sqlite-tool.mjs`: online backup and the Lab settings filter. `run-ui-tests.mjs`: UI tests with the flaky re-run.

## Safety notes
- Only processes whose ExecutablePath equals the given exe are closed or killed; the same file name elsewhere never
  matches. Test copies run from `builds\<sha7>\omnex.exe` and `lab\bin\omnex.exe`, so they never collide with the
  main install.
- `Remove-SafeDir` deletes only folders strictly inside a given root (never the root or a drive).
- Every child process gets the Tauri signing env vars removed. The key file is never read.
- Nothing here runs `git push`, `gh`, a release script or a publish script.
- `Start-Process` from a sandboxed shell can see a stale virtual AppData, so everything that runs in the owner's real
  environment (Omnex, the installer, test copies) starts through WMI.
- Robocopy `/XJ` never follows junctions.

## Tests
`powershell -ExecutionPolicy Bypass -File scripts\auto\tests\run-all.ps1` runs each `*.tests.ps1` in its own
PowerShell 5.1 process (temp `OMNEX_AUTO_ROOT`, `OMNEX_BACKUP_ROOT` and fake app/data folders under
`G:\OmnexWork\tmp`) and `auto-node.test.mjs`. Nothing installs, no real Omnex is closed, no scheduled task is
registered. `cdp.tests.ps1` drives a headless Microsoft Edge (already on Windows) against a stand-in page;
`process.tests.ps1` uses a copy of node.exe named `omnex-fake.exe`.

## Not tested on real hardware yet
- A full pipeline run (build, live check of a real build, NSIS silent install, health check).
- `backup-omnex.ps1` / `rollback-omnex.ps1` against the real `N:\Omnex` and `%APPDATA%\com.omnex.app`.
- Registering the real scheduled task.
- Lab against a real build (the hub, voice and camera steps may need selector updates once the app side lands).
