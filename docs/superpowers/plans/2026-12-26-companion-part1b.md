# Companion Part 1b: voice commands and the What's New tour (plan, 2026-12-26)

Spec: `docs/superpowers/specs/2026-12-26-companion-voice-commands.md`, section "Part 1b" and the "What's new tour" bullet. Not the "With Part 2" section. Branch `companion-part1b`, cut from `overhaul` 797ff35, with overhaul 2366a6d (stutter fix) merged in.

## Constraints

- The start-up script budget is 1,500 KB. The branch started at 1,499 KB. The whole companion phrase table (Part 1 and Part 1b) now loads right after start-up: `VoiceControl.tsx` calls `installCompanion`, and `catalog.ts` gets `addCatalog`. Every handler, game, tour and routine loads on first use.
- Existing Omnex features are reused through `runStep`. That covers timers and reminders, notes, memory (`remember_fact` and `memory_save`), downloads (`downloads_list` and `downloads_pause_all`), media keys, volume, quiet hours (`muteFor`), custom commands (`macro_create`), practice (`voice_teach`), model slots (`model_slots`), PC status (`pc_status`), the media session (`now_playing`), web search tabs (`new_tab`) and the Library search.
- `askYes` is used for questions. `window.confirm` is never used. Each source file stays under 8,000 tokens.

## Steps

1. Start-up hooks, each one line: `addCatalog`, a `first` flag on `addActions`, `ranHooks` in `runStep`, `followOverride` in the controller's `idle()`, and App.tsx handing What's New to the companion.
2. Settings: `mode`, `name`, `userName`, `replyLen`, `whatsNew` and `songs`.
3. Phrase table `companionCommands1b.ts`: every group, the name prefix, gated phrases, rules that run first (game moves, tour moves, yes/no for the offer, bye, forget that, what's new, your brain), a teach rule and synonyms.
4. Pure modules: `fun.ts`, `modes.ts`, `ctimers.ts`, `whatsNew.ts`, `plan1b.ts`, `react.ts` and `live.ts`.
5. Runners: `ops1b.ts`, `ops1bMore.ts`, `tourRun.ts`, `newsOffer.ts` and `cmdKit.ts`. `mainBridge` handles mood state, follow-up and the custom wake name.
6. Companion window: `extras.ts` adds the sign, catch, fetch, high five, pointing, flash, sweat, bubble lines, party dancing and game-mode hiding. It respects the runtime's `stopped` flag. `CompanionWindow.tsx` and its CSS render them.
7. Companion page: a Commands panel (confirm style, follow-up seconds, after-update choice, mode status with an End button, answer length, its name, what it calls you) and a "What's new" header button.
8. Changelog entry 5.13.0 "Companion". Its tour steps are in `src/lib/companion/tourSteps.ts`, kept out of start-up.
9. Tests: `companionCommands1b`, `companionFun`, `companionTimers`, `companionModes`, `companionWhatsNew`, `companionPlan1b`, `companionReact` and `companionOpsScreen`.
