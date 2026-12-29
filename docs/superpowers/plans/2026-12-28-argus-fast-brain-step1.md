# Argus Fast Brain, step 1: cloud-like speed on the current PC — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Purpose:** Make Argus answer spoken questions about as fast as cloud assistants, fully local, on the RX 6600 (8 GB).

**EX:** Built-in commands are already fast (measured: hearing 0.1–0.9 s, understanding ~0.01 s). The slow path is open
questions that go to the home AI, plus a slow cloned voice (Orpheus, 0.6× real time). Step 1 measures time-to-first-word,
keeps the fast brain always warm, lets the fast brain answer first, speaks the first sentence while the rest is still
being written, stops Argus the instant you talk over him, and guards against false "stop listening". Target: **first
spoken word ≤ 1.0 s (median) for a question the fast brain can answer.** Bonus task: "highlight the pumpkin" camera boxes.

**Goal:** Time from the end of your question to Argus's first spoken word ≤ 1.0 s median, ≤ 1.6 s at the 90th percentile, all local.

**Architecture:** Reuse what exists: the streaming recognizer (`src/lib/voice/v3/live.ts`, sherpa Nemotron on :8084),
smart end of turn (`turn.ts`), the streamed Ollama chat (`src-tauri/src/argus_talk/mod.rs`, `stream: true`), the
sentence speaker (`speaker.ts`, Kokoro sentence by sentence; clone API streamed), warm-up (`warmAi.ts`), the time rules
(`flow.ts`) and the run log timings (`turnLog.ts` → `voice3/brain.json`, `ms: [heard, understood, done, spoke]`).

**Tech stack:** TypeScript (voice controller), Rust (Tauri commands), Ollama 0.40.26 on :11434, sherpa-onnx, Kokoro.

**Spec:** this file (owner request 2026-12-28: "I want argus to be fully local and still as fast as cloud models ...
plan step 1"; the step list in the chat: streaming, fast brain first, fast reply voice, always loaded, cached
instructions, interrupting).

## Global constraints
- Fully local: no cloud AI, no new online service.
- Start-up JavaScript is at **1500/1500 KB**: every new module is lazy (dynamic import), never in the start-up bundle.
- Capped files must not grow past their caps (`tests/ui/file-size-caps.json`): `controller.ts`, `speaker.ts` are near caps → new code goes in new modules.
- **Owner decides voice/personality changes** (memory: always ask before changing Argus's voice). The reply-voice switch ships as an option; the default stays the cloned Justin voice until the owner picks.
- Every task: `npm run build`, its UI tests, `cargo test`, `cargo clippy --all-targets` when Rust changed.

## Review focus
1. A question asked while Argus is still speaking: the old answer must stop and the new one must not be dropped.
2. Ollama restarted or a model unloaded mid-conversation: no stall (seen 2026-12-28 18:30); voice must recover within 5 s.
3. "Stop listening" misheard from normal talk (run log: 8 times on 2026-12-28): must not mute Argus by accident.
4. The fast brain is wrong or unsure on a hard question: it must hand over to the smart brain, not bluff.
5. Echo: Argus hearing his own voice through the speakers must not count as you interrupting.

---

### Task 0 (do first): Understanding fixes (owner answers 2026-12-28, memory omnex-decisions-understanding.md)
Owner: "it understands the words i say pretty well but it falls short on actually understanding it". Examples: "hey argus what's new" → "Understanding…" then nothing; "hey argus <task>" said while Argus is already listening is not understood.
**Files:** create `src/lib/voice/v3/address.ts`, `src/lib/voice/v3/whatsNew.ts`; modify the wake phrase default/migration, `think.ts` (time limits + never silent), the built-in command list (add "what's new"); tests `tests/ui/voiceAddress.test.mjs`, `tests/ui/whatsNew.test.mjs`.
**Interfaces:** `stripAddress(text: string, names: string[]): string` removes a leading "hey argus", "argus", "ok argus", "hey pal" (and the configured wake phrase), with punctuation/fillers ("um", "so"), before ANY matching. `whatsNew(ctx): Promise<string>` builds one spoken briefing.
- [ ] Wake phrase: set `device.voice.wakePhrase` to "Hey Argus" (owner chose; change it while Omnex is closed or through the app's own settings call, never by writing the DB under a running app). Accept plain "Argus" as an address everywhere.
- [ ] `stripAddress` runs on every utterance (wake-word path AND while already listening). Tests: "Hey Argus, open Spotify" → "open Spotify"; "Argus open notepad and spotify" → "open notepad and spotify"; "argus" alone → "" (just listen); "Hey Pal, what's new?" → "what's new?"; "I like Argus" → unchanged.
- [ ] "What's new" (and "what's up", "anything new", "what did I miss", "catch me up") = built-in: a ≤ 20 s briefing: time + weather (if on) + next reminders/timers + what happened while away (away briefing) + Omnex changes since last asked (Updates Guide / changelog entries newer than a stored date) + messages and alerts (Inbox unread, worker reports, finished downloads). Plain code; the AI only smooths wording if it answers within 1 s.
- [ ] Never silent: every turn says something within 1 s ("Let me check…" from the pre-rendered cache) when the answer isn't ready. If the home AI fails or times out, Argus says what he heard and offers 2–3 likely commands ("Did you mean: open settings, or what's new?"). Never end on "Understanding…" with nothing.
- [ ] Best guess, then ask: when the meaning match is fairly sure (sureness ≥ the current threshold) act and say what was done; when unsure ask ONE short question with 2–3 choices.
- [ ] Find and fix the cause of the silent "Understanding…" (likely the 5 s home-AI limit hit by a cold model load after the 32k change: confirm with the run log, then keep the fast brain warm — Task 2 — and give the AI step its own `num_ctx: 4096`).

### Task 1: Speed meter (measure first)
**Files:** Create `src/lib/voice/v3/speedMeter.ts`; modify `turnLog.ts` (one field); test `tests/ui/voiceSpeed.test.mjs`.
**Interfaces:** Produces `firstWordMs(t: { speechEndAt: number; firstAudioAt: number | null }): number | null` and
`speedSummary(runs: { ms: (number | null)[]; firstWordMs?: number | null; via?: string }[]): { p50: number | null; p90: number | null; n: number; byVia: Record<string, { p50: number | null; n: number }> }`.
- [ ] Test: `speedSummary` of [400, 800, 1200, 2000, null] → p50 1000, p90 ≈ 1680, n 4; `byVia` splits "built-in" and "asked".
- [ ] Record `firstWordMs` (speech end → first audio frame playing) in the run log for every spoken reply.
- [ ] Show "Time to first word: median / 90%" on the Analytics sheet; voice command "Argus, speed check" reads it out.
- [ ] Baseline: record 20 typical questions before Task 2; write the numbers into this plan's Results section.

### Task 2: Always warm, and recover after Ollama restarts
**Files:** Modify `warmAi.ts`, `src-tauri/src/argus_talk/mod.rs` (`keep_alive`), create `src/lib/voice/v3/stallWatch.ts`; test `tests/ui/voiceStall.test.mjs`.
**Interfaces:** `chat_body(..)` sends `"keep_alive": -1` for the fast brain and the meaning model (`nomic-embed-text`); smart brain stays `"30m"`. `stallWatch({ now, lastFrameAt, micOpen, phase }) → "ok" | "restart-mic"`.
- [ ] Test: mic open, phase "wake", no frames for 6 s → "restart-mic"; frames flowing → "ok"; mic closed → "ok".
- [ ] Warm the fast brain at start-up and again when the health check sees Ollama come back (it was restarted).
- [ ] Fast-brain requests send `options.num_ctx: 4096` so the global 32k (for the Code page) doesn't slow it.

### Task 3: Fast brain first, smart brain when needed
**Files:** Create `src/lib/voice/v3/twoBrains.ts`; modify `think.ts` (call site only); test `tests/ui/twoBrains.test.mjs`.
**Interfaces:** `pickBrain(q: string, ctx: { followUp: boolean }): "fast" | "smart"` (plain rules: length > 18 words, "why/explain/compare/plan/write/code/calculate", follow-up to a smart answer → smart); `HANDOFF = "[[SMART]]"` (the fast brain's system prompt says to answer only that when unsure).
- [ ] Test: "what time is it in Tokyo" → fast; "explain why the sky is blue in detail" → smart; a fast answer of exactly `[[SMART]]` → hand over.
- [ ] Smart path: say a pre-rendered filler at once ("Let me think about that.", cached by `prerender.ts`), then stream the smart answer.
- [ ] Fast brain = `device.voice.localModel` (qwen3:4b today, fully on the card); smart = qwen4:35b-a3b.

### Task 4: Speak while writing
**Files:** Create `src/lib/voice/v3/firstSentence.ts`; modify the Argus talk caller to feed chunks; test `tests/ui/firstSentence.test.mjs`.
**Interfaces:** `nextSpeakable(buf: string, first: boolean): { say: string; rest: string } | null` (first chunk: a clause of ≥ 4 words ending in , . ! ? or ≥ 60 chars; later chunks: whole sentences, joined up to 220 chars like `speakPlan`).
- [ ] Test: "Sure, Tokyo is 17 hours ahead" streamed token by token → first chunk "Sure, Tokyo is 17 hours ahead" not before the clause ends; abbreviations ("Dr.", "3.5") don't split.
- [ ] Wire: each streamed token from `argus_talk` goes through `nextSpeakable`; chunks go to the speaker queue in order.

### Task 5: Reply voice switch (owner decides the default)
**Files:** Modify the voice settings panel (new row), create `src/lib/voice/v3/replyVoice.ts`; test `tests/ui/replyVoice.test.mjs`.
**Interfaces:** `replyVoiceFor(kind: "set-line" | "answer", setting: "clone" | "fast" | "auto"): "clone" | "kokoro"`; `auto` = clone for set lines (pre-rendered), Kokoro for generated answers.
- [ ] Test the three settings for both kinds. Default `clone` (unchanged) until the owner chooses; the panel explains the speed difference with the measured numbers from Task 1.

### Task 6: Talk over Argus to stop him
**Files:** Create `src/lib/voice/v3/bargeIn.ts`; modify the speaker stop path (call `stop()`); reuse `hearGuard.ts` for echo; test `tests/ui/bargeIn.test.mjs`.
**Interfaces:** `bargeIn({ speaking, micLevelDb, echoLevelDb, msAbove }): boolean` — true when mic speech exceeds the echo estimate by ≥ 8 dB for ≥ 180 ms while Argus speaks.
- [ ] Test: Argus speaking + echo only → false; owner speech 10 dB over echo for 200 ms → true; not speaking → false.
- [ ] On true: stop speech within 150 ms, start listening, keep the words already heard.

### Task 7: No accidental "stop listening"
**Files:** Modify the built-in command for stop listening (rule only); test in `tests/ui/voice3Controller.test.mjs`.
- [ ] "Stop listening" mutes only when said as a whole command (not inside a longer sentence) **and** either after the wake phrase or with high sureness; otherwise Argus asks "Stop listening?" and waits for yes.
- [ ] Test: "I told him to stop listening to that song" → no mute; "Argus, stop listening" → mute.

### Task 8 (bonus, from the owner's video): "Highlight the pumpkin" — camera boxes
**Files:** Create `src/lib/camera/highlight/*` (lazy) and a Rust or onnxruntime-web detector wrapper; tests `tests/ui/cameraHighlight.test.mjs`.
**Interfaces:** `highlight(names: string[])`, `clearExcept(names: string[])`, boxes drawn on the camera view/HUD.
- [ ] Detector: open-vocabulary, local: YOLO-World (ONNX) for speed, Florence-2 or a Qwen-VL model in Ollama as fallback for odd names. **Model download needs the owner's OK (file, source, size).**
- [ ] Voice: "highlight the X (and the Y)", "add the Z", "clear everything except X", "clear"; Argus answers with a short line ("Three for three.").

## Results (fill in)
| Measure | Before (Task 1 baseline) | After |
|---|---|---|
| First word, fast-brain questions (median / 90%) | | |
| First word, smart-brain questions (median / 90%) | | |
| Commands (median) | 0.1–0.9 s hearing (2026-12-28 log) | |
