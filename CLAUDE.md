# Omnex: notes for Claude Code

- Read `PROJECT_CONTEXT.md` and the latest entry in `DEVELOPMENT_LOG.md` before starting work.
- The release plan lives in `docs/roadmap.json`. The app UI and `docs/Omnex_Build_Roadmap.pdf` are generated from it, so change features or releases only there, then run `node docs/build-roadmap-pdf.mjs`.
- Run checks before reporting done: `npm run build`; then, in `src-tauri`, run `cargo test` and `cargo clippy --all-targets`.
- Never commit `%USERPROFILE%\.tauri\omnex.key`, databases, logs or legacy state files.
- Never write to `N:\Claude-Auto-Resume`. It is the live legacy install.
- Add a `DEVELOPMENT_LOG.md` entry at the end of each session.
