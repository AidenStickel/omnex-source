# Omnex handoff: continue here (written 2026-12-01, weekly usage nearly out on Claude account 2)

Open this in the other account first. Then run `powershell -ExecutionPolicy Bypass -File scripts\handoff-status.ps1` and read `STATUS.md`, `PROJECT_CONTEXT.md` ("Resume here") and the newest `DEVELOPMENT_LOG.md` entries.

## Where things stand

| Release | State |
|---|---|
| 5.7.1 (Carbon Pro theme, Edit workspace, per-account live usage) | Published on **every** platform |
| 5.8.0 (Claude/ChatGPT in Omnex + agents) | Published for **Windows + Android + server kit**. No Mac build (GitHub had no macOS runners); Macs skip straight to 5.8.1 |
| 5.8.1 (the account in use follows activity) | Published on **every** platform (Mac done, run 46711688737) |
| 5.8.2 "Phone and polish" | Not started; planned in `docs/roadmap.json` |

Everything is committed and pushed to `main` (origin `AidenStickel/omnex-source`). Releases live on the public repo `AidenStickel/Omnex`. Nothing is uncommitted except other sessions' idea PDFs (`docs/Omnex_200_New_Ideas.pdf`, `docs/Omnex_Roadmap_Next_Chapter.pdf`, `docs/ideas-next-200/`, `docs/roadmap-next/`). Leave those alone.

## Step 1: DONE (Mac 5.8.1 published, latest.json has all three platforms signed)

GitHub Actions run **46711688737** (repo omnex-source). Apple Silicon built; the Intel job was re-run because no Intel runner was available.

```powershell
gh run view 46711688737 -R AidenStickel/omnex-source --json conclusion -q .conclusion
```
- If `success`:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\publish-mac.ps1 -Version 5.8.1 -RunId 46711688737
```
  Then check that `https://github.com/AidenStickel/Omnex/releases/latest/download/latest.json` lists `windows-x86_64`, `darwin-aarch64` and `darwin-x86_64`, all signed.
- If Intel failed again with "job was not acquired by Runner": `gh run rerun 46711688737 --failed -R AidenStickel/omnex-source` and wait (GitHub's macOS capacity problem, not our code).
- Afterwards: add a line to `DEVELOPMENT_LOG.md`, update "Resume here" in `PROJECT_CONTEXT.md`, run `scripts\handoff-status.ps1`, commit `STATUS.md`.

## Step 1b: Mac sign-in fix: RELEASED as 5.8.2 for Windows + Android; **Mac still to publish**

Run 46748112591 (omnex-source). If it succeeded: `scripts\publish-mac.ps1 -Version 5.8.2 -RunId 46748112591`, then check latest.json has windows + both darwin. If it shows "not acquired by Runner": `gh run rerun 46748112591 --failed` (GitHub macOS capacity). Then ask the owner to sign in on the MacBook again.

(Original notes:)

Owner report: signing in to a Claude account in Omnex on the MacBook never shows it as signed in. Cause: on macOS Claude Code keeps a saved account's sign-in in the keychain item `Claude Code-credentials-<first 8 hex of sha256(profile folder path)>`; Omnex only looked for `.credentials.json` (never there on a Mac) or the default `Claude Code-credentials`. Fix committed in `plan_usage.rs` (`claude_keychain_service`, plus a fallback that treats the account recorded in the folder's `.claude.json` as signed in) and `accounts.rs` (sign-out deletes the right item). Not tested on a real Mac.

Do: release it as **5.8.2** (bump like 5.8.1; changelog: "Claude accounts added on a Mac now show as signed in"), rename the roadmap release "Phone and polish" from 5.8.2 to **5.8.3** in `docs/roadmap.json` and run `node docs/build-roadmap-pdf.mjs`. Then ask the owner to try signing in on the MacBook again. If it still doesn't show, on the Mac run `security dump-keychain | grep "Claude Code-credentials"` to see the real item name.

## Step 1c: release the ElevenLabs "Add to my voices" fix as 5.8.3 (committed, not released)

Owner: in Voice Studio → Voice Library, "Add to my voices" did nothing. Causes: success only refreshed My voices silently, errors showed at the top of the page out of view, and the button was greyed out whenever Omnex had guessed (possibly stale) that the key lacks voices_write. Fix in `src/pages/VoiceStudioPage.tsx` (`addFromLibrary`): the button shows Adding… / ✓ Added to My voices, or the error under that voice, and it always tries. Not tested against the owner's real ElevenLabs account (adding changes their voice list).

Do: bump to **5.8.3** (copy the 5.8.2 bump; changelog: "Add to my voices in the Voice Library now shows that it worked, or why not"), rename roadmap "Phone and polish" from 5.8.3 to **5.8.4**, release on all platforms. If the owner still sees an error, it will now say why (likely the key needs the Voices write permission: Fix connection).

## Step 2: next update, 5.8.3 "Phone and polish"

The owner chose to release 5.8 now and move these five items here (`docs/roadmap.json`, release `5.8.3`):
- **N107 phone parity:** agents, approvals (Allow/Deny from the phone), meters and widgets in Omnex Mobile (`mobile/`, Flutter). The desktop side already exists: `src-tauri/src/approvals.rs` (`agent_permissions`, `agent_permission_decide`), `telemetry::agent_sessions`.
- **N50:** update other computers from the phone.
- **N60:** data-analysis sandbox (Python on uploaded files, charts in chat). Safest route is Codex with `--sandbox workspace-write` in a per-chat temp folder; be careful with security.
- **N108:** Beta/Stable release channels, opt-in crash reports (no message content), performance budgets.
- **N110:** account health (sign-in state and expiry per account, which account did which work, key age).
- Also unfinished from 5.8: **visible reasoning** (N55 has the thinking-level control but doesn't yet show the AI's reasoning).

After 5.8.2 comes 5.9 "Every AI, every account", then 6.0 (see `docs/roadmap.json` and `docs/Omnex_Build_Roadmap.pdf`).

## Owner rules (also in memory and CLAUDE.md)

- Run checks before saying done: `npm run build`, then `cargo test` and `cargo clippy --all-targets` in `src-tauri`. Only commit when `tsc` has no errors.
- Release: bump script (copy `scratchpad`-style `bump581.cjs`: package.json, tauri.conf.json, Cargo.toml, Cargo.lock, mobile/pubspec.yaml, src/lib/changelog.ts, CHANGELOG.md) → commit, tag `v<ver>`, push → `git worktree add ../omnex-build/<ver> v<ver>`, `npm ci` → `scripts\release.ps1 -NoPublish` → `flutter build apk --release` in `mobile/` → `scripts\publish-staged.ps1 -Versions <ver>` → upload `Omnex-Mobile.apk` + `dist\Omnex-Server-Kit.zip` (`scripts\server-kit.ps1`) with `gh release upload v<ver> … --clobber -R AidenStickel/Omnex` → Mac: `scripts\publish-mac.ps1 -Version <ver> -RunId <run>`.
- Never commit `%USERPROFILE%\.tauri\omnex.key`, databases, logs or `selfhost/CONNECT.txt`. Never write to `N:\Claude-Auto-Resume`.
- The owner wants: a progress bar and ETA on long work; whole updates; the Carbon Pro look (less colorful, line icons); popups for decisions; and at 98–99% weekly usage, a handoff file like this one.
- Real-app testing without touching the owner's data: set `OMNEX_DATA_DIR=<scratch folder>`, `WEBVIEW2_USER_DATA_FOLDER=<another scratch folder>` (needed while the installed Omnex runs) and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`, then `npx tauri dev`, and drive it with playwright-core `connectOverCDP`.
- Inside the Claude desktop app, `%APPDATA%\com.omnex.app` is a stale sandbox copy (Packages\Claude_*\LocalCache). The owner's real Omnex database can't be read from there.

## Gotchas learned this session

- In the Bash tool, `\n` and `'` inside `node -e` or heredocs get mangled. Write scripts with the file editor and run them.
- Files in the repo are CRLF on disk. Exact-string edits through scripts need `\r\n` normalised.
- Vite sometimes serves a stale module after an in-place `sed`. Touch the file.
- The artifact preview frame logs "reading 'plugins'". That's expected and shows the frame has no IPC.
