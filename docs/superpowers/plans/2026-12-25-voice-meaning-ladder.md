# Voice meaning ladder and self-teaching — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Voice commands understand ordinary wordings and context on the first try, and the system teaches itself (within the owner's limits) with a safety net, proof and undo.

**Architecture:** The sync `resolve()` keeps its rungs and gains a synonym rewrite and a context check; a new async `understandMore()` adds meaning-match (LM Studio embeddings + the owner's own small model), the home AI (5 s) and "Did you mean". Learning, training, tuning and the safety net live in new `src/lib/voice/v3/*` modules; the controller (at its size cap) gets one-line hooks. Rust adds embeddings, PC context and two store kinds.

**Tech Stack:** TypeScript/React (Vite), Rust/Tauri 2, LM Studio OpenAI-compatible API on 127.0.0.1:1234 (`/v1/embeddings` with `text-embedding-nomic-embed-text-v1.5`, `/v1/chat/completions`), node:test UI tests, cargo tests.

**Spec:** `docs/superpowers/specs/2026-12-25-voice-meaning-ladder-design.md` (read it first; its "Calls made after the builder check" section is binding).

## Global Constraints

- Work on branch `overhaul` (or a worktree reset to it); never merge to main or push. AUTO.md rules.
- Every task: tests first; done only when `npm run build`, `node --test tests/ui`, and in `src-tauri` `cargo test` and `cargo clippy --all-targets` (0 warnings) pass. Use `CARGO_TARGET_DIR` on G: and `CARGO_BUILD_JOBS=2` (the PC ran out of memory with parallel builds).
- `src/lib/voice/controller.ts` must stay under its cap in `tests/ui/file-size-caps.json` (14,500 tokens ≈ 58,000 chars; it is ~56,200 chars now): one-line hooks only.
- No new file over ~8,000 tokens (chars/4). New Tauri commands go in `src-tauri/src/handlers.rs`. Start-up JS ≤ 1,500 KB (new UI lazy).
- Built-in commands stay < 0.5 s from end of speech: nothing async runs before the sync rungs miss.
- Risky steps (`asksFirst` / `risk !== "safe"`) always ask, whatever the ladder decides.
- Quiz, retrain and tuning run only when the owner says ("train yourself", buttons). Commands Omnex makes by itself (existing `autoCommands`) are unchanged.
- LM Studio or the embedding model missing → rungs 5–6 skipped quietly; no error popups.
- Plain, simple English in all UI text; never `window.confirm` (use `askYes`).

## Review Focus

1. LM Studio not running / embedding model not loaded → the ladder still answers from rules, synonyms, learned meanings, context and "Did you mean" without a 5 s wait (Task 3 test: embed call rejects → `understandMore` returns within 200 ms).
2. A risky command reached by a guess (e.g. "nuke notepad" → close with unsaved work) → it asks, never acts (Task 4 test).
3. A learned meaning that would steal a built-in ("open notes" learned as something else) → built-ins win; learned meanings only fill misses (Task 5 test).
4. Store growth: thousands of quiz wordings → the embedding store stays under the 4 MB `MAX_STORE` (Task 3 test with 3,000 examples).
5. "forget that" right after a correction removes exactly that one learned meaning and nothing else (Task 8 test).

---

### Task 1: Synonym list and the "unpause" gap

**Files:**
- Create: `src/lib/voice/v3/synonyms.ts`
- Modify: `src/lib/voice/v3/resolve.ts` (step 3, before `understand`)
- Test: `tests/ui/voiceLadder.test.mjs`

**Interfaces:**
- Produces: `rewriteSynonyms(text: string): string | null` — a known-command wording for `text`, or null.

- [ ] Write failing tests: `resolve("unpause")`, `"keep playing"`, `"resume the song"`, `"continue the music"` → `{kind:"run", steps:[{action:"media", args:{op:"play"}}]}`; `"kill notepad"`, `"quit notepad"` → the same steps as `"close notepad"`; `"crank it up"` → the same as `"volume up"`; `rewriteSynonyms("open notes")` → null (already known). Cover at least one wording for every group of built-ins in `commands.ts` (media, volume, windows, pages, theme, timers).
- [ ] Run `node --test tests/ui/voiceLadder.test.mjs` → FAIL.
- [ ] Implement the table (regex → canonical phrase) and call it in `resolve()` only when `understand()` misses; `via: "synonym"`.
- [ ] Tests pass; full checks; commit "Voice: synonym list (unpause, keep playing, kill…)".

### Task 2: PC context and the context check

**Files:**
- Create: `src/lib/voice/v3/context.ts`, `src-tauri/src/voice3/context.rs`
- Modify: `src-tauri/src/voice3/mod.rs`, `src-tauri/src/handlers.rs`, `src/lib/voice/v3/resolve.ts`
- Test: `tests/ui/voiceLadder.test.mjs`, Rust tests in `context.rs`

**Interfaces:**
- Produces (Rust): Tauri command `voice3_context() -> PcContext { media: "playing"|"paused"|"none", last_media: Option<String>, front_app: Option<String>, open_apps: Vec<String> }` (Windows media session via the `windows` crate `Media::Control` if already a dependency, otherwise the cheapest reliable source; cached 1 s).
- Produces (TS): `interface PcContext { media: "playing"|"paused"|"none"; lastMedia?: string; frontApp?: string; openApps: string[]; timerRinging: boolean; lastCommand?: string }`, `getContext(): Promise<PcContext>`, `applyContext(d: Decision, text: string, c: PcContext): Decision & { picked?: string }`.

- [ ] Failing tests: "stop" with `media:"playing"` → media pause, `picked:"stopped the music"`; "stop" with `timerRinging` → stop the timer; "unpause" with `media:"none"` and `lastMedia` → resume that, with a `picked` line; with no `lastMedia` → `{kind:"none"}` with reply "Nothing is paused right now."; any other built-in unchanged.
- [ ] Implement; the two-meaning word list per spec call 3 ("stop", "close it", "pause", "next", "open it", "unpause"). `ResolveCtx` gains optional `pc?: PcContext`; the controller passes the last cached context (refreshed on each wake/command start, never awaited on the hot path).
- [ ] Tests pass; full checks; commit.

### Task 3: Embeddings and meaning-match

**Files:**
- Create: `src-tauri/src/voice3/embed.rs`, `src/lib/voice/v3/meaning.ts`
- Modify: `src-tauri/src/voice3/mod.rs` (`KINDS` += `"meanings"`, `"brainmodel"`), `src-tauri/src/handlers.rs`
- Test: `tests/ui/voiceMeaning.test.mjs`, Rust tests in `embed.rs`

**Interfaces:**
- Produces (Rust): `voice3_embed(texts: Vec<String>) -> Vec<Vec<f32>>` (POST `http://127.0.0.1:1234/v1/embeddings`, model `text-embedding-nomic-embed-text-v1.5`, batches of 64, 3 s timeout; error text "The meaning model isn't running").
- Produces (TS): `type Example = { phrase: string; steps: Step[]; source: "builtin"|"custom"|"learned"|"app"|"quiz" }`; `class MeaningIndex { build(ex: Example[], embed: (t: string[]) => Promise<number[][]>): Promise<void>; match(vec: number[]): { best: Example; score: number; second: number } | null; toStore(): string; static fromStore(s: string): MeaningIndex }` (int8-quantized vectors, base64).

- [ ] Failing tests with a fake embed (deterministic bag-of-words vectors): best/second scores; `toStore()` of 3,000 examples < 4 MB; `fromStore(toStore())` round-trips.
- [ ] Implement; rebuild the index when commands/learned/apps change (hash of the example list), not per phrase.
- [ ] Tests pass; full checks; commit.

### Task 4: The async ladder, sureness and the guess setting

**Files:**
- Create: `src/lib/voice/v3/ladder.ts`
- Modify: `src/lib/voice/controller.ts` (one hook in `command()`), `src/lib/voice/v3/switches.ts` or a new `ladderPrefs.ts` (settings), `src/components/voicepage/SwitchesSheet.tsx` (controls)
- Test: `tests/ui/voiceLadder.test.mjs`

**Interfaces:**
- Produces: `type GuessMode = "guess" | "ask"` (setting `device.voice.guessMode`, default `"guess"`), `sureness: number` (setting `device.voice.sureness`, 1–10, default 6 = "fairly sure"), `understandMore(text: string, d: Decision, deps: LadderDeps): Promise<Decision & { via?: string; say?: string }>` where `LadderDeps = { index: MeaningIndex | null; embed; model: BrainModel | null; askAi: (t: string) => Promise<Step[] | null>; pc: PcContext; mode: GuessMode; sureness: number; risky: (s: Step[]) => boolean }`.

- [ ] Failing tests: a meaning-match above the bar and margin with mode "guess" → `run` with `say` ("Played the music."); same with mode "ask" → `ask`; two close matches → `ask`; a risky best match → `ask` even in "guess"; embed rejects → falls to AI; AI slower than 5 s → `ask`/`none` (fake clock); embed + AI both unavailable → returns within 200 ms.
- [ ] Implement; home AI limit 5 s with "Still thinking…" at 1 s (find where the controller sets the understanding limit and set it from `GIVE_UP_MS`); clear `ui.plan` when the result is `none` (the stale "Say what's playing" bug).
- [ ] Controls on the Mic & switches sheet: "When I'm not sure" (Do the closest safe guess / Always ask) and the sureness slider.
- [ ] Tests pass; full checks; commit.

### Task 5: Learning sources (AI→rule, corrections, ✗, voice box, watch 15 s)

**Files:**
- Create: `src/lib/voice/v3/watch.ts`
- Modify: `src/lib/voice/v3/learning.ts`, `src/components/VoiceControl.tsx` (✗ button), `src/lib/voice/controller.ts` (hooks)
- Test: `tests/ui/voiceLearnMore.test.mjs`

**Interfaces:**
- Produces: `learnFromAi(b: Brain, said: string, steps: Step[]): Brain` (reuses phrasings with `PHRASING_AFTER = 2`; tags `source: "ai"`); `startWatch(failed: string, before: PcContext & { page: string }): void`; `endWatch(after): { said: string; steps: Step[] } | null`; links stored with a count; used only at count ≥ 2.
- [ ] Failing tests: an AI answer seen twice with no correction → a learned meaning; once → not yet; corrected in between → never; "wrong"/"undo" → undo + ask; ✗ with "play the music" → correction learned; a watch link seen twice → used, once → not; a learned meaning never overrides a built-in (Review Focus 3); typed voice-box text learns like speech (switch "learnFixes" off → nothing learned).
- [ ] Implement; tests pass; full checks; commit.

### Task 6: The owner's small model

**Files:**
- Create: `src/lib/voice/v3/brainModel.ts`
- Test: `tests/ui/voiceMeaning.test.mjs`

**Interfaces:**
- Produces: `class BrainModel { static train(x: number[][], labels: string[], opts?: { epochs?: number }): BrainModel; predict(v: number[]): { label: string; p: number; second: number }; toStore(): string; static fromStore(s: string): BrainModel }`; `heldOutScore(model, x, labels): number` (0–1).
- [ ] Failing tests: trains on 3 separable fake clusters → ≥ 0.95 held-out; 2,000 examples × 768 dims trains in < 5 s; round-trips through the store; used in `understandMore` only when its held-out score beats plain nearest-neighbour.
- [ ] Implement softmax regression (plain arrays, no new dependency); store kind `"brainmodel"`; "Retrain brain" button (Task 8 places it).
- [ ] Tests pass; full checks; commit.

### Task 7: Train yourself, tuning and the safety net

**Files:**
- Create: `src/lib/voice/v3/train.ts`, `src/lib/voice/v3/safety.ts`
- Modify: `src/lib/voice/commands.ts` (built-in "train yourself", "retrain your brain"), `src/lib/voice/registry.ts`
- Test: `tests/ui/voiceTrain.test.mjs`

**Interfaces:**
- Produces: `type QuizBrain = "home" | "local-big" | "cloud"` (setting `device.voice.quizBrain`, default `"home"`); `trainYourself(deps): Promise<{ before: number; after: number; learned: number; tuned: string[]; rolledBack: string[] }>`; `testSet(b: Brain): { said: string; meant: string }[]`; `keepIfHolds(before: number, after: number): boolean` (drop ≤ 1 point allowed); `startTrial(setting: string, from: string, to: string)` / `trialResult(window: number[]): "keep" | "rollback"` (20 commands vs the 20 before).
- [ ] Failing tests: quiz wordings that the ladder gets right are kept, wrong ones dropped; a batch that lowers the test-set score is rolled back; sureness tuned only if the score holds; an audio-setting trial whose first-try rate drops rolls back; quiz covers built-ins, custom commands, app/project names (incl. home-AI "common actions per app" for installed apps) and question-vs-command; nothing runs unless started.
- [ ] Implement; tests pass; full checks; commit.

### Task 8: Proof, telling and undo

**Files:**
- Modify: `src/components/voicepage/InfoSheets.tsx` (Memory sheet: learned meanings with source, edit/delete; smartness trend; last train before/after; "Train yourself" and "Retrain brain" buttons), `src/lib/voice/v3/learning.ts` (`forgetLast`), `src/lib/voice/commands.ts` ("forget that")
- Test: `tests/ui/voiceTrain.test.mjs`, `tests/ui/voicePageScreen.test.mjs`

**Interfaces:**
- Produces: `forgetLast(b: Brain): { brain: Brain; forgot: string | null }`; `weeklyRecap(b: Brain, now: number): string | null` ("This week: 23 new wordings, 94% understood first try (was 81%)."); a quiet panel note on each learn.
- [ ] Failing tests: "forget that" removes only the last learned meaning (Review Focus 5); recap text from fake week data; Memory sheet lists and deletes a learned meaning; trend renders from snapshots.
- [ ] Implement; tests pass; full checks; commit.

### Task 9: Proposing new abilities

**Files:**
- Create: `src/lib/voice/v3/propose.ts`
- Modify: the Improve bridge (use the existing Rust `improve_propose` via a small Tauri command if none is exposed; check `src-tauri/src/improve.rs`)
- Test: `tests/ui/voiceTrain.test.mjs`

**Interfaces:**
- Produces: `unmetRequests(history): { said: string; n: number }[]` (reuse `failedRequests` from `autoCommands.ts`), `proposeAbility(said: string): Promise<string>` → an Improve-page draft id; a panel note "You asked for X 3 times; I drafted it — open on the Improve page".
- [ ] Failing tests: the third unmet request makes exactly one proposal; nothing changes until approved; a request a custom command can cover becomes a custom-command draft instead of code.
- [ ] Implement; tests pass; full checks; commit.

### Task 10: Live check and log

- [ ] On the test copy (port 1440): "unpause", "keep playing", "stop" (music playing), an unknown wording with LM Studio off, "train yourself" (home AI), "forget that"; record results.
- [ ] Add a DEVELOPMENT_LOG entry and update "Resume here"; commit.
