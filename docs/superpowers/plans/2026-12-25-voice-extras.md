# Voice extras Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner's brief: native, one fresh reviewer over the whole branch at the end). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every goal of the voice extras spec (1–12) plus goal 13, the Self-improve autopilot, in one update.

**Architecture:** Pure logic in new `src/lib/voice/v3/*` modules (tested with fakes under `node --test tests/ui`); React parts as lazy chunks under `src/components/voicepage/extras/`; the controller gets one-line hooks only; Rust additions in `src-tauri/src/voice3/extras.rs` and `src-tauri/src/model_slots/bench.rs`, registered in `handlers.rs`.

**Tech Stack:** React 19 + TypeScript (Vite), Tauri 2 (Rust), node:test with the screen harness (`tests/screens/harness.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-25-voice-extras-design.md` (goals, non-goals, anti-goals are binding) and the coordinator's goal 13 message (2026-12-25).

## Global Constraints

- Start-up JS budget 1,500 KB (about 14 KB left): every new sheet, chart and benchmark loads lazily; the panel addition in `VoiceControl.tsx` is a `React.lazy` import plus a few lines.
- `src/lib/voice/controller.ts` cap 14,500 tokens (about 350 left): one-line hooks only.
- No file over ~8,000 tokens (chars/4). New Tauri commands in `handlers.rs`. `askYes`, never `window.confirm`. Plain simple English.
- Charts: one axis, thin marks, labels, a table view, theme variables (`--accent`, `--text-muted`, `--border`, `--bg-elev-2`, `--ok`, `--warn`).
- Analytics come from the existing run log (`Brain.mistakes`, `Brain.days`); new fields go on that log; `MAX_STORE` 4 MB.
- Benchmarks, practice and scheduled practice run only when asked, scheduled by the owner, or by the autopilot the owner turned on; the start-up self-check is the one automatic check.
- Tests use fakes, never live LM Studio or speech servers.

## Review Focus

- A run log written by an older build (no `via`, `ms`, `failed`): analytics and history must treat missing fields as unknown, not crash. → Task 1 test "old entries without new fields still parse and chart".
- Quiet hours that cross midnight ("22:00–07:00") and a blank or broken setting. → Task 4 test "quiet hours cross midnight; broken setting is never quiet".
- Marking a failed entry wrong must not lower today's "ok" count. → Task 1 test "fixing a failed entry leaves ok alone".
- Importing a brain file that is not an Omnex voice brain (or too big). → Task 8 Rust test "import refuses files that aren't a voice brain".
- Autopilot when the owner comes back mid-run: pause at once, resume only after idle again; Stop keeps nothing. → Task 10 tests.

---

### Task 1: Run log fields and analytics math

**Files:** Modify `src/lib/voice/v3/learning.ts` (Mistake fields, `LIMITS.mistakes` 1000, `LIMITS.days` 400 with `ms` dropped after 60 days, `logRun(b, heard, ran, now, extra?)`, `markWrong` skips day stats for failed entries), `src/lib/voice/v3/safety.ts` (`testSet` skips unfixed failed entries); Create `src/lib/voice/v3/turnLog.ts`, `src/lib/voice/v3/analytics.ts`; Test `tests/ui/voiceAnalytics.test.mjs`.

**Interfaces (produces):**
- `Mistake` gains `via?: string; sure?: number; ms?: (number | null)[]` (hear, understand, act, speak), `failed?: "unsure" | "notFound"`, `clip?: string`.
- `turnLog.ts`: `logOk(b, heard, steps, t: StageTimes, now?)`, `logFail(b, heard, kind, t, now?)`, `noteSure(p: number | null)`, `noteClip(path: string | null)`, `speakStart()`, `firstAudio(now?)`, `lastTurn(): Turn | null`, `sourceOf(via: string): Source`.
- `analytics.ts`: `type Range = "today" | "7d" | "30d" | "all"`, `buckets(range, now, firstDay?)`, `firstTryChart(b, range, now)`, `stepSpeed(entries)`, `topCommands(entries, n)`, `mostFailed(entries, n)`, `sources(entries)`, `goalProgress(b, goals, range, now)`, `DEFAULT_GOALS = { firstTry: 95, builtinMs: 400, homeAiMs: 2000 }`, `parseGoals(raw)`, `entriesIn(b, range, now)`.

- [ ] Tests: hour buckets for today, day buckets for 7/30 days, week buckets for all time; first-try %; median and slowest per step; top and most-failed; sources mapping ("built-in"→builtin, "synonym", "your correction"/"your phrasing"/"made for this computer"→learned, "context", "meaning match", "small model", "* AI"→homeAI, ""→asked); goals progress; old entries parse; fixing a failed entry leaves ok alone; `testSet` ignores unfixed failures.
- [ ] Implement; run `node --test tests/ui/voiceAnalytics.test.mjs tests/ui/voiceTrain.test.mjs tests/ui/voice3Learning.test.mjs`; commit.

### Task 2: Controller hooks and ladder sureness

**Files:** Modify `controller.ts` (learnRun → `logOk`, notFound/didYouMean → `logFail`, clip `.then(noteClip)`, `speakStart()` and `quietNow()` in `speak`, `release()` for push-to-talk), `v3/ladder.ts` (`decideMeaning` returns `score`; model wins → via "small model"; `noteSure`), `v3/think.ts` (`noteSure(null)` at start), `v3/context.ts` (via "context" when it adjusts), `v3/speaker.ts` (`firstAudio()` on first play).

- [ ] Tests in `tests/ui/voiceAnalytics.test.mjs`: a fake turn through `logOk` stores via, sure 100 for built-ins, ms array; ladder meaning-match result notes sureness; context-adjusted run has via "context".
- [ ] Implement; run `node --test tests/ui`; check controller under its cap; commit.

### Task 3: Practice controls (goal 2)

**Files:** Modify `v3/train.ts` (`limits` quick = `{ targets: 8, apps: 2 }`, full = `{ targets: 1000, apps: 30 }`; `extra?: QuizTarget[]`; `review?: (kept: Example[]) => Promise<Example[]>` before the safety net), `v3/teachRun.ts` (`runTrain(progress?, opts?: { kind?: "quick" | "full"; review?: boolean; auto?: boolean })`), `v3/trainControl.ts` (`pendingReview`, `askReview(items)`, `answerReview(kept)`), `TeachCard.tsx` (Quick / Full buttons, review list with checkboxes, schedule fields); Create `v3/practicePrefs.ts` (`REVIEW_KEY`, `SCHEDULE_KEY`, `parseSchedule`, `reviewFor(kind, setting, auto)`, `dueSchedule(s, last, now)`).

- [ ] Tests: quick run asks ~10 targets; review keeps only ticked wordings; Stop during review keeps nothing; `reviewFor` default on for Full only and never for auto; schedule fires once a day after its time, never when off.
- [ ] Implement; tests; commit.

### Task 4: Panel buttons, live view, quiet hours, tips (goals 3, 4, 10, 12)

**Files:** Create `v3/quiet.ts` (`QUIET_KEY`, `parseQuiet`, `quietNow(now?)`, `muteFor(ms)`, `mutedUntil()`), `v3/tips.ts` (`tipFor(heard, steps, examples, shown, now)`, `markTip`), `src/components/voice/PanelExtras.tsx` + `panelExtras.css` (lazy: level meter, live words, ladder step, sureness, Repeat, Teach this, Mute 1 h, warnings, tip); Modify `VoiceControl.tsx` (lazy mount, push-to-talk pointer handlers, recap → Inbox), `SetupSheets.tsx` Settings sheet (quiet hours fields via a lazy `QuietHours`).

- [ ] Tests: quiet hours cross midnight; mute for 1 h; tip only when shorter by 2+ words and once per command per day.
- [ ] Implement; tests; commit.

### Task 5: Analytics sheet with charts, goals and history (goals 1, 5)

**Files:** Modify `src/lib/voicePage.ts` (tiles `analytics` "Analytics" and `health` "Health" before "Test my voice"; SECTION_WORDS), `VoicePage.tsx`, `tests/ui/voicePage*.test.mjs` tile lists; Create `extras/AnalyticsSheet.tsx`, `extras/Chart.tsx` (SVG bars + table toggle), `extras/HistoryCard.tsx`, `v3/history.ts` (`filterHistory(entries, f)`), Rust `voice3_clip(name)` in `voice3/extras.rs`.

- [ ] Tests: `filterHistory` by words, date, worked/failed, ladder step; screen test opens Analytics, switches range, toggles table view, edits a goal; Rust test clip names refuse paths.
- [ ] Implement; tests; commit.

### Task 6: Brain view (goal 6)

**Files:** Modify `v3/meaning.ts` (`MeaningIndex.top(vec, k)` distinct meanings); Create `v3/brainView.ts` (`confusions(b, n)`, `modelInfo(raw)`), `extras/BrainView.tsx` in the Memory sheet.

- [ ] Tests: top 5 distinct meanings with scores; confusion pairs counted from fixes; model info reads heldOut/nn/at.
- [ ] Implement; tests; commit.

### Task 7: Health and start-up self-check (goal 7)

**Files:** Create `v3/health.ts` (`checkHealth(deps)`, `fixAll(lights, deps)`, `warnings(lights)`, `selfCheck(deps)`), `extras/HealthSheet.tsx`; start-up self-check from `VoiceControl.tsx` via dynamic import, result in the Health sheet and a panel note only when something is wrong.

- [ ] Tests: lights from fake services; Fix-it starts only what is down; warnings text; self-check result.
- [ ] Implement; tests; commit.

### Task 8: Data — export, import, storage (goal 8)

**Files:** `voice3/extras.rs`: `voice3_export`, `voice3_import`, `voice3_storage`; `extras/DataCard.tsx` in Health; `ladderDeps.resetLadder()`.

- [ ] Rust tests: bundle round trip; import refuses files that aren't a voice brain or too big; storage sums sizes.
- [ ] Implement; tests; commit.

### Task 9: Benchmarks and the winner (goal 11)

**Files:** `model_slots/bench.rs` (`voice_bench_hearing(cases, models?)`), `v3/bench.ts` (`hearingCases(b)`, `thinkingItems(b, quiz)`, `scoreThinking`, `pickWinner(rows, currentId)`, `runBench(kind, deps)`), `extras/BenchCard.tsx` in Analytics.

- [ ] Tests: cases prefer recordings, else past phrases; winner rule (≥10 points better, or as good and ≥30% faster); no winner when current is best.
- [ ] Implement; tests; commit.

### Task 10: Self-improve autopilot (goal 13) and weekly recap (goal 9)

**Files:** `voice3/extras.rs` `voice3_idle` (Windows GetLastInputInfo, Game mode); `v3/autopilot.ts` (`AUTOPILOT_KEY`, `MAX_GB_KEY` default 10, `dueJobs(state, now)`, `idleOk(idle)`, `watchStep(idle, paused)`, `pickDownloads(board, maxGb, busy)`, `runJob(job, deps)`, `startAutopilot()`), switch in TeachCard; recap adds autopilot lines and goes to the Inbox.

- [ ] Tests: idle gating; pause on return and resume; 10 GB limit and one download at a time; switch-with-note; rollback when the score drops (autopilot practice keeps the safety net); recap lists autopilot results.
- [ ] Implement; tests; commit.

### Task 11: Checks, review, log

- [ ] `npm run build`, `node --test tests/ui`, `cargo test`, `cargo clippy --all-targets` (0 warnings).
- [ ] One fresh reviewer subagent over the whole branch; fix findings; re-run checks.
- [ ] DEVELOPMENT_LOG entry; commit.
