---
name: omnex-project-state
description: "Omnex desktop app status, release process, where the plan lives, and conventions borrowed from the NestEgg app"
metadata:
  node_type: memory
  type: project
  originSessionId: e21b7a15-2af3-4245-a625-06bc73396837
  modified: 2026-11-28T22:12:40.083Z
---

Omnex (Tauri 2 + React + Rust, `N:\CodingStuff\Omnex`) is at release 4.6.1 (2026-11-28), published for Windows and macOS. The plan before 4.0 was made in ChatGPT and could not be read. The original source is `N:\Downloads\Omnex_Master_Roadmap_and_Build_Guide.pdf`.

**Why:** The user wants every handbook feature in the real app, spread across builds, and keeps adding features mid-build.

**How to apply:**
- Release assignments live in `docs/roadmap.json`. After changing it, regenerate the PDF. The proposed next plan (F1–F100, 4.6.2 onward) is in `docs/features-100.json`.
- Release steps: `scripts/release.ps1 -NoPublish` in a per-tag worktree, then `scripts/publish-staged.ps1`. The tag push builds macOS in CI; then run `scripts/publish-mac.ps1 -Version X -RunId N`, which signs the Mac update locally. The user chose to keep the key off GitHub.
- Handoff between accounts/tools: at session start run `scripts\handoff-status.ps1` (writes STATUS.md with published vs. source version, uncommitted files, server health). `scripts\claude-profile.ps1` runs a second Claude account that shares this project's memory and transcripts through a junction. The guide is `docs/Omnex_Account_Switch_Guide.pdf`. Another session (other account/tool) built 4.8.0 on 2026-11-28; always check `git log` before assuming state.
- See [[omnex-self-host-sync]] for the sync server, and [[nestegg-conventions]].
- The user models conventions on their Flutter app NestEgg (`N:\CodingStuff\finance_tracker`): GitHub Releases updates, a 7-tap dev mode and an intro sound.
