# Understand any wording, and the understanding test set (fixes 1 and 5, 2026-12-27)

**Purpose:** Record how Argus now understands new wordings with the quick local model, and how that is measured.

**EX:** A new model step maps sentences no fixed phrase matches to real commands ("make it brighter in here" brightens the lights). On a 256-phrase test set the score rose from 68.8% (rules only) to 80.5% with qwen3:1.7b, at about 0.1 s typical added time. The smart model stays off by default: on the owner's PC each escalation took 10–30 s.

## The problem
The owner said Argus "doesn't do a good enough job with its intelligence and understanding like Siri or Echo Dots do" (2026-12-27). Voice commands match about 530 fixed phrase patterns (`src/lib/voice/catalog.ts`, `commands.ts` and the companion, Argus, gesture and camera catalogs). Paraphrases often end in "Did you mean …?", "I don't have that command", or a chat answer. Examples are "I can't see anything", "pause this" and "hey august, turn on the lights".

## Fix 5: the understanding test set and scorer
- `tests/fixtures/understanding.json` holds 256 real-world phrasings in 19 areas: apps, media, volume, lights, protocols, camera, gestures, companion, monitors, timers, briefings, questions, small talk, noise, whisper mishearings, pages, notes, system and voice. Each phrase has an expected outcome:
  - an action with its key details (`like` names the built-in phrase it means; `any` lists several right answers);
  - `chat` (a conversational reply), `small` (a canned small-talk reply) or `none` (noise: nothing happens).
- `scripts/understanding-score.mjs` runs every phrase through the real path: `resolve.ts`, the conversation router `classify.ts` and the order in `intent/order.ts`. It imports the TypeScript with Node's type stripping and sets the owner's PC state (Argus on; Control, Hands, Mind and the camera on; two protocols). It needs no model calls by default:
  - **rules only** gives the baseline;
  - **with the model step** replays answers recorded on the owner's PC (`tests/fixtures/understanding-recorded.json`), so the score is deterministic and spends zero tokens;
  - `--live` calls the local Ollama, re-records and scores. `--smart`, `--tools`, `--quick M` and `--hard M` measure variants without recording.
- It writes `docs/understanding-score.json` with the per-area and overall numbers and every miss.

## Fix 1: understand any wording
### Where it sits
1. Fixed phrases, the owner's corrections and learned phrasings (`resolve.ts`) come first. A run never reaches the model.
2. The conversation layer's instant routes come next: small talk, "call me …", ratings and self-help.
3. **The model step** looks at any sentence nothing ran. That covers a near miss (before "Did you mean …?"), an unknown part, "unclear", and a chat-bound sentence that shares words with the command lists ("I can't see anything"). After a greeting, the rest of the sentence gets the same check ("hey august, turn on the lights").
4. Today's fallbacks follow: the meaning ladder, "Did you mean …?", "I don't have that command", or the chat brain.

The hook is `src/lib/convo/intentHook.ts`, called from `runtime.ts` take(). `controller.ts` is unchanged because it is at its size cap.

### The tool list
`src/lib/voice/intent/tools.ts` builds the list from the live catalogs every time; nobody edits it by hand. It has 450+ intents. Each intent has a readable id ("lights_on"), a description, a template with slots ("set a timer for {duration}") and one or two examples.
- Catalog examples get their slots from the pattern's named groups. ACTIONS examples get them from the text details.
- Intents that do the same thing are merged. The action list's own wording wins.
- Rendering a template with its example's values must give back the same command; otherwise the intent is skipped.
- Some actions are never offered: sending to an AI chat, typing, pressing keys, macros, and anything that forgets, deletes, wipes or resets.

### The model step (`intent/layer.ts`)
1. **Remembered:** a wording understood before runs at once from an in-memory cache (200 entries, 30 minutes). Every success also feeds `learning.ts` `learnFromAi`. After two uses the wording is a learned phrasing that `resolve.ts` runs at once, even after a restart, with no model call.
2. **Rewrite:** the quick model (Talk's `quickModel`, qwen3:1.7b) rewrites the sentence as a plain command. The answer is strict JSON held to a schema through Ollama's `format`. For command-like sentences, the prompt lists the ten closest built-in phrasings. The rewrite runs only when it shares a word with what was said and runs through the normal matcher, or is a near miss of a built-in. Its details must also come from what was said.
3. **Confirm:** an indirect rewrite ("turn on the lights" for "I can't see anything") shares no word with the sentence. Then the quick model picks from the 16 closest intents in strict JSON; only those ids are allowed. The command runs only when that pick agrees with the rewrite.
4. **Smart model (setting, off by default):** a pick that isn't confirmed goes once to `hardModel` (qwen4:35b-a3b).
5. **Checks (`intent/check.ts`):** the pick must be one of the intents shown. Its slots must be filled with words that were said ("three" counts as 3), and the rendered phrase must run as exactly that intent. `resolve.ts` `grounded` must also pass. Risky actions keep their confirm rules because the steps go through the controller's `plan()`.
6. **Offline-safe:** with Ollama off, the setting off, an error, or no answer within 4.5 s, voice control behaves exactly as before.
7. **Silent success:** nothing extra is said; the steps run like the built-in phrase.

The model call goes through a new Rust command, `argus_intent` (`src-tauri/src/argus_talk/intent.rs`), because the page may not reach 127.0.0.1:11434 itself. The call is non-streamed with thinking off, temperature 0, an optional `format` schema or `tools`, and size checks. The audit entry names only the model.

### Settings
These sit in the Conversation block of `argus/talk/settings.ts`, with toggles in `components/argus/ConvoCard.tsx`:
- **Understand any wording** (`argus.understand`, on).
- **Ask the smart model when unsure** (`argus.understandSmart`, off).

All new code loads lazily on the first miss. Start-up JavaScript stays at 1499 / 1500 KB.

## Measurements (owner's PC, 2026-12-27)
| Area | Phrases | Rules only | With the model |
|---|---|---|---|
| apps | 28 | 71.4% | 89.3% |
| briefings | 6 | 50% | 50% |
| camera | 15 | 46.7% | 66.7% |
| companion | 16 | 81.3% | 81.3% |
| gestures | 8 | 75% | 75% |
| lights | 17 | 41.2% | 64.7% |
| media | 18 | 61.1% | 77.8% |
| mishear | 14 | 0% | 85.7% |
| monitors | 8 | 87.5% | 87.5% |
| noise | 14 | 71.4% | 71.4% |
| notes | 5 | 100% | 100% |
| pages | 9 | 88.9% | 88.9% |
| protocols | 8 | 62.5% | 62.5% |
| questions | 25 | 76% | 72% |
| smalltalk | 20 | 90% | 90% |
| system | 8 | 100% | 100% |
| timers | 14 | 50% | 78.6% |
| voice | 7 | 85.7% | 85.7% |
| volume | 16 | 100% | 100% |
| **overall** | **256** | **68.8% (176)** | **80.5% (206)** |

- **Live vs recorded:** the live run with qwen3:1.7b scored 80.5%. The zero-token replay of its answers gives the same 80.5%.
- **Added time:** in an uncontended run, the model step took a median of 91 ms, p90 240 ms and at most 709 ms per sentence that reached it. That is about 150 ms for the rewrite, plus about 250–450 ms when a confirm pick is needed. In a run where another program loaded qwen3:4b in Ollama at the same time, the median was 0.9 s and the p90 2.6 s.
- **Wrong actions:** 22 of 256 phrases ran the wrong command with the model step, against 15 with rules only. Most of the 15 are bugs in the fixed phrases, such as "open up my downloads" opening an app called downloads. With precision first, the model adds 7.
- **Lone quick picks are off:** before the agreement rule, the quick model's own picks were right 5 times and wrong 13 times in 18. A pick now runs only when the rewrite agrees.
- **Smart model:** qwen4:35b-a3b took 6–15 s per call on this PC (prompt reading at about 25–60 tokens/s, partly on the CPU), plus 43–64 s to load. With qwen3:8b as the escalation model, sentences took 10–31 s, because the quick and smart models don't fit in video memory together and each swap reloads one. Escalation is therefore built and tested, but off by default.
- **Function calling vs strict JSON:** with Ollama `tools`, the score was 80.1% and the confirm picks went 0 right and 2 wrong. Strict JSON (`format`) scored 80.5%, with confirm picks 2 right and 2 wrong. JSON is the default; `mode: "tools"` remains for measuring.
- **Honest examples:** the prompts' examples are not phrases from the test set. Using test phrases there had raised the score.

## Not verified
- The live voice path (`argus_intent` from the app, speaking and listening) is covered by unit tests and the Rust tests only. A spoken check on the PC is still open.
- Latency was measured with Node calling Ollama directly, not through Tauri, and partly while other builders used Ollama.
- The meaning ladder's embedding rung was left out of the scorer because it needs a running embedding server.

## Update 2026-12-28: Argus Brain 2, phase 1
**Purpose:** Record what changed in understanding and answers, and the measured numbers.

**EX:** Two plain-code steps now run before any model: exact answers (`src/lib/convo/exact.ts`, `exactDates.ts`) and plainer wordings (`src/lib/voice/intent/plainer.ts`). The understanding score rose from 78.1% to 95.3%.

- **Order:** fixed phrases, then an exact answer, then a plainer wording that runs as a built-in, then the routes above. A plainer wording may also replace a catch-all match (`open_app`, `window`, `play_media`…), never the owner's own phrasings.
- **Bug fixed:** `intentHook.ts` passed `h.decide` without its controller. It lost `this`, threw, and the catch hid it, so no model rewrite ever ran in the app. The scorer passes its own `decide`, so the scores never showed it. `tests/ui/convoController.test.mjs` now runs the step through the real controller.
- **Bug fixed:** `hearGuard.ts` `isGarbled` counted short numbers as letter soup and dropped spoken sums.
- **Quick model:** qwen3:4b, 71.4 tokens/s and 0.10 s to the first word with the voice model on the card. Two quick models loaded together drop both to about 12 tokens/s, so only one may be used.
- **Understanding (256 phrases):** rules only 89.5%, with the model 95.3% (recorded with qwen3:4b, median 0.24 s when the model is asked).
- **Held-out phrases (`understanding-heldout.json`, 61):** 27.9% before, 100% after with rules only. The same session wrote the phrases and the rules, so this is not an independent test.
- **Spoken answers (`answers.json`, 160; `scripts/answer-score.mjs`):** 85.0% before (136), 98.75% after (158). Before, 4 of 22 date questions were right; the model wasn't told the date.
- **Smart model:** a median of 13 s per spoken answer on this PC. Plan step 3.1 should send it less.
- **Not verified:** nothing here was tried with the real microphone.
