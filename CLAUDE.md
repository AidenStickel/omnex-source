# Omnex: notes for Claude Code

- **Starting a session (any account or AI tool):** run `powershell -ExecutionPolicy Bypass -File scripts\handoff-status.ps1`, then read `STATUS.md`, `PROJECT_CONTEXT.md` (start with "Resume here") and the latest entry in `DEVELOPMENT_LOG.md`. `STATUS.md` shows whether the current version is actually published; never infer that from version numbers.
- The release plan lives in `docs/roadmap.json`. The app UI and `docs/Omnex_Build_Roadmap.pdf` are generated from it, so change features or releases only there, then run `node docs/build-roadmap-pdf.mjs`.
- Run checks before reporting done: `npm run build`; then, in `src-tauri`, run `cargo test` and `cargo clippy --all-targets`.
- Release steps (owner must approve publishing): `scripts\release.ps1 -NoPublish` in a per-tag worktree (`git worktree add ../omnex-build/<ver> v<ver>`), then `scripts\publish-staged.ps1 -Versions <ver>`; the tag push builds macOS in GitHub Actions, then `scripts\publish-mac.ps1 -Version <ver> -RunId <run>` signs the Mac update locally.
- Never commit `%USERPROFILE%\.tauri\omnex.key`, databases, logs, legacy state files or `selfhost/CONNECT.txt`.
- Never write to `N:\Claude-Auto-Resume`. It is the live legacy install.
- **Ending a session or switching accounts:** add a `DEVELOPMENT_LOG.md` entry, update "Resume here" in `PROJECT_CONTEXT.md`, commit, then run `scripts\handoff-status.ps1`. The full switching guide is `docs/Omnex_Account_Switch_Guide.pdf`.
