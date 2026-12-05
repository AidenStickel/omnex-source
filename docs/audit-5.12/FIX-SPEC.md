# 5.12 fix pass: shared rules for every fixer

The owner said "Yes, fix everything" for the 317 findings in `docs/audit-5.12/findings/*.json` (complete report: `docs/Omnex_5.12_Audit_Complete.pdf`). Each fixer owns one area's JSON file and works in its own git worktree.

## Do

1. Read `CLAUDE.md`, `ARCHITECTURE.md`, then your area's findings JSON. Read `docs/audit-5.12/verified.json` (findings the lead confirmed).
2. Fix every finding in your file, most severe first. Before changing code, re-read the cited lines: if the finding is wrong, mark it `not-a-bug` with the reason. Keep each fix minimal and in the style of the surrounding code (comments start with `// 5.12:` when a short note helps).
3. Add or update unit tests for every critical and high fix, and for any medium fix where a test is cheap.
4. Record each finding in `docs/audit-5.12/fixes/<area>.json`:
   ```json
   { "area": "<area>", "fixes": [ { "id": "CHAT-01", "status": "fixed", "note": "<one sentence: what changed>", "files": ["src/..."], "test": "<test name or 'none'>" } ] }
   ```
   `status`: `fixed`, `partial` (say what's left), `not-a-bug` (say why), `needs-owner` (needs a real device, account or system the owner has; implement everything you can first), `deferred` (only for large redesigns; say why).
5. Run the checks for what you touched and fix what they find:
   - Rust: in `src-tauri`, `cargo test` and `cargo clippy --all-targets` (must stay warning-free). Set these environment variables first to keep the build folder small: `CARGO_INCREMENTAL=0`, `CARGO_PROFILE_DEV_DEBUG=0`, `CARGO_PROFILE_TEST_DEBUG=0`. The first build in a fresh worktree takes a while; run it in the background and wait for it.
   - Frontend: `npm ci` once in the worktree, then `npm run build`.
   - Phone: in `mobile`, `flutter analyze` and `flutter test`.
   - Extension: `node --check` on changed files.
6. Commit on your worktree branch in logical commits. Message style: `5.12 <area>: <what>`; end every message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push.

## Don't

- Don't bump versions or edit `CHANGELOG.md`, `src/lib/changelog.ts`, `docs/roadmap.json`, `DEVELOPMENT_LOG.md`, `PROJECT_CONTEXT.md`, `STATUS.md`, `KNOWN_BUGS.md` (the lead does these; put KNOWN_BUGS corrections in your fixes notes).
- Don't fix other areas' findings. If you must touch a shared file (`lib.rs`, `Cargo.toml`, `package.json`, `ChatPane.tsx`, `App.tsx`, `gateway.rs`, `notify.rs`), keep the edit small and self-contained so the merge is easy.
- Don't launch the Omnex app (no `tauri dev`, no release exe): helpers in other worktrees share ports. The lead runs the live test after merging.
- Don't run anything that changes the owner's real Docker containers, Tailscale, Claude Code / Codex settings, browser registry entries or Omnex data. Don't push to GitHub, publish, or call paid AI APIs.
- Never write to `N:\Claude-Auto-Resume`. Never read or print secrets (`selfhost/CONNECT.txt`, keys, tokens).

## Ownership of overlapping findings

- `AUTO-01`, `AUTO-02` (including the PDF reader's `getDocument` options), `AUTO-03`, `AUTO-04`, `AUTO-05`, and `CORE-*` → core fixer. `CORE-03` is the same bug as `AUTO-01`.
- `BRW-01` (browser AI calls hit the privacy firewall with no consent path) → browser fixer; it may change `gateway::one_shot_images` minimally.
- `USE-01` (notification kinds) → usage fixer; make sure every kind passed to `notify::push*` anywhere in the code is in `KINDS` (including `chrome`, `chrome_wait`, `chrome_watch`, `server`, `scheduled`, `report`, `usage_fast`, `heat`, `handoff`, `files`), and add a test that scans for them if practical.
- `MOB-14` (remote `commandsSave` then `run`) → code fixer. The mobile fixer owns the PC side of other phone findings (for example `link.rs` body limit for `MOB-03`).
- `UI-05` (a file dropped anywhere attaches to the hidden chat) → chat fixer.

## When done

Reply to the lead with: counts by status, anything `partial`/`needs-owner`/`deferred` with one line each, the branch name, and the final check results (test counts, clippy, build).
