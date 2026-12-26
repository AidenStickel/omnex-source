# Companion Part 1c: AI status and usage commands, and throw to wake (plan, 2026-12-26)

Spec: `docs/superpowers/specs/2026-12-26-companion-voice-commands.md`, sections "Part 1c", "Part 1c, 20 more answers" and "Also requested" (throw to wake). Branch `companion-part1c`, cut from `overhaul` 0bd48b2.

## Constraints

- The start-up script budget is 1,500 KB, and the base was already at 1,499.99 KB. Everything new loads lazily. The phrases go in through the lazy `installCompanion`. Watcher, runners, card and page panel load on first use.
- Shared chunks must not use `import * as` namespace imports or form cycles between lazy chunks. Either one makes the bundler split out a `rolldown-runtime` chunk, which adds about 0.8 KB to start-up.
- Existing data is reused, and nothing new is measured:
  - plans: `ai_accounts` (every saved account) and `plan_pace` (forecast)
  - jobs: `code_call` state (Code page sessions), `agents_live` (Claude Code / Codex outside Omnex), `task_list`, `automation_status`, `improve_status` and `selfbuild_status`
  - money: `usage_report` (today, 7 days, month: API cost and local savings), `plan_value` and `live_usage`
  - home AI: `local_live`, `local_hardware`, `home_ai_queue`, `gpu_mode_get` and LM Studio's `local_models`
  - router stats: `router_learned`
  - quiet hours: `quietNow`
  - account switching: `switchAiAccount`
- Accounts go by nickname only. Emails are dropped when the data is read. `scrub()` runs last on every line and on the card.
- Questions are asked by voice, with a yes / no that needs no wake word (`live.ask`), or with inline Yes / No buttons on the card. `window.confirm` is never used.
- No Rust changes.

## Steps

1. Settings (`settings.ts`): `cardTime`, `statusDetail`, `nearAt`, `alertSound`, `checkIns`, `recap`, `recapAt` and `summaries`, each with the owner's default.
2. Phrases (`companionCommands1c.ts`):
   - the status questions, job control and account switching
   - collision-safe gating: "what's running", "how much have I spent today" and "when do my limits reset" count only while the companion is on
   - synonyms
   - an answer rule that runs first, for yes / no and for switch / pause / keep going
3. Pure modules:
   - `statusFmt.ts`: words, plain times, nicknames, forecast math, best time, stop and switch questions, the card
   - `statusAlerts.ts`: thresholds, alerts, quiet hours, check-ins, recap time
   - `statusLook.ts`: the progress sign, working detection and the working-animation table
4. IO: `statusData.ts` builds one snapshot. Each part fails on its own.
5. Runners:
   - `ops1c.ts`: answers that come short first and then ask "Want details?", the card, job control, switching and card buttons
   - `statusWatch.ts`: a ~45 s watcher started by `mainBridge`, covering alerts, moods, the sign, the working animation, check-ins and the recap at a set time
   - "Good night" gives the recap. "I'm back" gives a status check-in when check-ins are set to "when I come back".
6. Companion window:
   - `StatusCard.tsx` and `statusCard.css`: the Neon mini dashboard
   - `extras.ts`: card state with auto-hide and pin, the progress sign with a % bar, the working flag, usage moods and chimes
   - `runtime.ts`: the window grows while the card shows, the working base, and throw to wake
   - the brain gets `nearLimit` / `limitReset` events and a usage level
   - `sounds.ts` gets three chimes
7. Companion page: a Status panel (`StatusPanel.tsx`) and a "Show status" button.
8. Tests: `companionStatus.test.mjs` and `companionStatusAlerts.test.mjs`.
