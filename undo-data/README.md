# Baseline before Claude account 2 (2026-11-29)

This branch is the exact project state from before the second Claude account started helping:
commit e26c462 plus Codex's uncommitted 5.0 Developer Studio files
(lib.rs, App.tsx, Sidebar.tsx changes; studio.rs, StudioPage.tsx, studio.css new).
Those six files are committed here only so they can be restored; on main they were uncommitted.

`memory/` holds the two Claude memory files as they were before that session.
Restore everything with `scripts\undo-claude-account-2.ps1` on main.
