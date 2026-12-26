# Companion Part 1d-B: CRT Bot only, rough-handling reactions and more interactivity (plan, 2026-12-26)

Spec: `docs/superpowers/specs/2026-12-26-companion-voice-commands.md`, sections "Rough-handling reactions" and "More interactivity". Owner: "get rid of the other companions, just keep CRT Bot". Branch `companion-part1d-play`, cut from `overhaul` dc45f5d. A second builder builds the chat page and prompt hub at the same time. This branch keeps its edits to `CompanionPage.tsx`, `settings.ts` and `companionCommands*.ts` small and additive.

## Constraints

- The start-up script budget is 1,500 KB. The base was at 1,499.3 KB. New code loads lazily: the companion window chunk, the page chunk, `bridge1d.ts` on first use, and the phrases through `installCompanion`. Only two small pieces sit in start-up: the mic tap and the prefill `paths` field. Start-up is now 1,499.6 KB.
- Each file stays under about 8,000 tokens. `runtime.ts` only gets hooks. The work lives in `play.ts`, `desk.ts` and `toys.ts`, with pure rules in `src/lib/companion/`.
- New Tauri commands go in `handlers.rs`. On a Mac, the window push and the laser do nothing.
- `askYes` and `window.confirm` are not needed. Nothing here asks a yes/no question.
- CRT Bot's chained music moves stay as they are. Idle toys and desk play never start while music plays.

## Steps

1. **CRT Bot only.** Delete the Vio, Axolotl and Holo Cube character files. `CharacterId` becomes `"crt"`, and the default is `crt`. A saved old choice is no longer a valid option, so it loads as CRT Bot, and `character()` also falls back to CRT Bot. Trim the per-character tables (sounds, WORK_STATE, NEON, tellState and party dance). The wake-name prefixes become `crt bot|crt|robot|bot|companion|buddy`. "Switch to …" replies "I'm the only one here!". The picker becomes a CRT Bot card with room for more characters. Update the tests. `docs/companion-gifs/` stays as it is.
2. **Rough handling.** Pure rules go in `rough.ts`:
   - 5 stages with CRT Bot animations: surprised, worried, facepalm, dizzy, glitch.
   - Patience refills 15 s after the last rough handling.
   - Fed-up modes: sulk (30 s), storm off (60 s) and pixel (10 s).
   - Making up: pet, sorry, treat, or waiting.
   - Triggers: throw and landing (counted as one), a drop without a throw ("Oof!"), a drag, a long drag ("Put me down!"), a wall bounce ("Boing!") and poke spam.
   - Light day memory with jokes at 5, 12, 20, 30, 50 and 100 throws.
   - Effects: stars, a bandage that lasts 90 s, and steam.
   - The toss game: distance in px, cheers and the best distance.

   `play.ts` plays the reactions in the chosen style. The voice style sends a spoken line to the main window, which uses the instant cached voice only while voice is idle. It also handles the pixel snack, the storm-off hide and return, and the pixel throw. The pixel throw uses the overlay "dot" window. Effects are drawn through the new `engine.overlay` hook, with glyphs in `fx.ts`.
3. **More interactivity.** Pure rules:
   - `interact.ts`: the radial menu, drop plans, photo name and hover tracker.
   - `screens.ts`: which screen to use and how to cross.
   - `comments.ts`: local rules with frequency gaps.
   - `micDetect.ts`: clap, laugh and whistle detection.
   - `deskPlay.ts`: peek, climb, nap, push and tag.

   Window glue:
   - `desk.ts`: windows, screens, tag, hide and seek, the laser, blocks and comments.
   - `toys.ts`: ball and yarn, radial, file drop, photo, hover and sounds.
   - `PlayLayer.tsx`: the radial menu, drop question, toy and snack.

   Main window: `bridge1d.ts` handles speak, file choices and the mic tap. AI Chat's prefill event can now carry `paths`.
4. **Rust** (`companion/play.rs`): `companion_windows`, `companion_nudge`, `companion_monitors`, `companion_laser` (a key thread moves the dot), `companion_overlay` (`public/companion-overlay.html` and `.js`), `companion_save_photo` (Pictures\Omnex) and `companion_library_file` (.zim files into the Library folder).
5. **Voice** (`companionCommands1d.ts` → `voiceOps` PART1D → `ops1d.ts` / `plan1d.ts`): sorry, my bad, treats, toss, best toss, throw count, tag, hide and seek, laser, photo, toys, blocks, menu, "come to this screen", comments, peekaboo and climb.
6. **Page:** a "Play" panel (`PlayPanel.tsx`) holds every new setting.
7. **Tests:** `companionPlay.test.mjs`, `companionInteract.test.mjs` and the Rust tests in `play.rs`. Run `npm run build`, `node --test tests/ui`, `cargo test` and `cargo clippy --all-targets`.

## Deferred

- An animated GIF in photo mode. It needs an encoder, so only the PNG is saved.
- Filing any file in the Library. The Library holds offline wikis only, so other files go to AI Chat.
- Narrated "teach me this" lessons, which come with Part 2. AI Chat teaches it for now.
- The full-screen laser on a Mac (Windows only).
