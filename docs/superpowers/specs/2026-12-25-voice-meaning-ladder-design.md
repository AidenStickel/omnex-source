# Voice: the meaning ladder and a voice system that teaches itself

Date: 2026-12-25 · Branch: `overhaul` · Owner's answers: memory `omnex-decisions-voice-control-3` (sections "Smarter, self-teaching voice", "15 more", "Meaning ladder + self-teaching").

## Why

The owner said "unpause" and Omnex answered "I don't have that command", then "The AI took too long." Two causes: the built-in rules had no "unpause", and the home AI gets only 1 s. The owner wants voice control that understands ordinary wordings without being taught each one, uses judgement from what is happening on the PC, and **gets smarter by itself**, with proof that it is getting smarter and a safety net when it doesn't.

## Goals

1. Ordinary wordings work on the first try: "unpause", "keep playing", "resume the song", "kill notepad".
2. Judgement from context: paused media, the app in front, what is open, the last command.
3. It teaches itself (within the owner's limits below) and keeps a change only if it doesn't make it worse.
4. The owner can see it improve (trend, before/after, weekly recap) and undo anything it learned.
5. Built-in commands stay under 0.5 s from end of speech; nothing here slows them.

## Non-goals

- Fine-tuning a speech or language model on the GPU (no CUDA/ROCm on this AMD PC; a dataset export already exists).
- Syncing what it learned to other computers or the phone (this PC only, earlier answer).
- Learning from AI Chat requests or Ctrl+K text (owner picked: the voice box only, plus past commands and app help pages).

## Anti-goals (a failure even if it "works")

- Acting on a risky guess. Risky actions (send, delete, close unsaved, shutdown, spend, publish, security) still ask, always.
- A learned change that lowers accuracy on the owner's past commands staying in place.
- Background training the owner didn't start (the quiz, the retrain and any review run **only when the owner says**).
- Slowing built-in commands or the wake word.

## Constraints

- AUTO.md rules; work on `overhaul`; tests first; `npm run build`, `node --test tests/ui`, `cargo test`, `cargo clippy --all-targets` must pass.
- `src/lib/voice/controller.ts` is at its size cap (~14,050/14,500 tokens): new logic goes in new `src/lib/voice/v3/*` modules; the controller gets one-line hooks only.
- New Tauri commands in `src-tauri/src/handlers.rs`. No file over ~8,000 tokens. Start-up bundle ≤ 1,500 KB.
- All AI is local by default (LM Studio on :1234). Embeddings: `text-embedding-nomic-embed-text-v1.5` (already in LM Studio on this PC). Cloud only where the owner picked it as an option.
- This PC: AMD CPU + RX 6600; the home AI (Qwen 3.5 4B) runs on the CPU in Voice mode.

## Approaches considered

1. **Meaning ladder in the current voice code (picked by the owner).** Each phrase climbs rungs until one is sure; a meaning-match rung compares the phrase's embedding with every command's example phrases, so new wordings work without a rule per wording.
2. Move understanding into the Rust backend so the phone shares it. Rejected for now: bigger rewrite, phone is not the priority.
3. Synonym list + AI only. Rejected: every new wording waits for the quiz or the 5 s AI.

## The design

### A. The ladder (per phrase, first sure answer wins)

1. Built-in rules (today's `understand()`), corrections, phrasings, facts (today's `resolve()` steps 1–3).
2. **Synonym list**: a large built-in table that rewrites wordings to a known command before matching ("unpause|resume|keep playing|continue (the) music" → "play", "kill|quit|exit" → "close", "crank it|louder" → "volume up"…). Plain data, works offline.
3. **Learned meanings**: rules the system made itself (section C), stored in the brain.
4. **Context**: resolves vague or two-meaning words by what is happening, and says which it picked: "stop" with media playing → pause media; a timer ringing → stop the timer; "close it" → the front window; "unpause" with nothing paused → resume the last media played (say so); nothing to resume → say so.
5. **Meaning-match**: embedding of the phrase vs. pre-computed embeddings of all command examples (built-ins, custom, learned, app names). Uses the owner's own small model (section D) when it exists and scores better on the held-out check; otherwise plain nearest-neighbour.
6. **Home AI**: up to **5 s** ("Still thinking…" spoken after 1 s while still listening). Kept loaded while voice control is on.
7. **Ask**: "Did you mean …?" with the closest commands.

**Acting on a guess (rungs 4–5)**: a setting "When I'm not sure" with two choices — **Do the closest safe guess and say what I did (default)** / Always ask "Did you mean…?". A **sureness slider** (default "fairly sure"): act only when the best match clears the bar and beats the second by a margin; otherwise ask. Risky steps always ask.

### B. What it learns from (all on this PC)

- Corrections: "no, I meant …", "wrong" / "undo" (undoes if it can, then asks), and a **✗ button** next to the last action in the panel (with a box for what was meant).
- Typed commands in the **voice box**.
- **Watching for 15 s after a failure**: Omnex buttons/pages clicked, media keys and volume, apps opened or closed, a typed command. A link (phrase → that action) is used only after the **same link is seen twice**.
- **Past commands** (the brain's history) and **app help pages**: the names of apps on this PC and their common actions (builder: start with Start Menu names plus the home AI listing common actions per app during "train yourself"; reading real app menus is a later step if cheap).

### C. Teaching itself

- **AI answers become rules**: when rung 6 handles a phrase and the same phrase gives the same steps **twice with no correction**, it becomes a learned meaning (rung 3).
- **Train yourself** (voice "train yourself" or a button; never automatic): the brain (setting: **home AI default** / a bigger local model loaded just for training / cloud for hard cases) writes many wordings for every built-in command, the owner's custom commands, app and project names, and question-vs-command examples; Omnex tests itself on them; wordings it now gets right are kept as meanings; then the small model retrains (D). Shows a **before/after score**.
- **Tunes its own settings**: sureness, wake sensitivity, end-of-speech pause and mic boost, from mistakes and successes (e.g., many "Sorry, say that again?" on quiet speech → raise the boost a step). Each change goes through the safety net.
- **Proposes new abilities**: when the owner keeps asking for something no command can do (same unmet request 3 times), it drafts a new custom command or an Improve-page code change; a **panel note** opens the **draft on the Improve page**; nothing changes until approved.

### D. Its own small model

- A small intent classifier trained **on this PC, on the processor, in seconds** (e.g., logistic regression / small MLP on the embeddings) from every example: command examples, learned meanings, corrections, quiz wordings. Stored in the voice store.
- Retrains with "train yourself" and with a **"Retrain brain" button**. Used in rung 5 only if it beats plain nearest-neighbour on the held-out set.

### E. Safety net

- A **test set** built from the owner's past commands (what was said → what finally ran, corrections included), plus a held-out slice of quiz wordings.
- Every self-change (new meaning batch, retrained model, tuned setting) is scored before and after; **kept only if accuracy holds** (no drop beyond noise), else rolled back automatically and logged.

### F. Telling and undoing

- A **quiet note** in the voice panel when it learns something; a **weekly recap** ("23 new wordings, 94% understood first try (was 81%)").
- Undo: say **"forget that"** (the last thing learned) and **edit/delete in the Memory tab** (every learned meaning, with where it came from).
- **Proof on the Voice page**: smartness trend (% understood first try, mistakes, learned wordings, week by week) and each train run's before/after score.

### G. Fixes found while looking

- The panel showed "Omnex will: Say what's playing" together with "I don't have that command": a late or stale plan stays on screen. Clear the plan when the answer is "none".
- Default AI limit becomes 5 s (from 1 s); "Still thinking…" stays at 1 s.

## Calls made after the builder check (marked as mine, not the owner's)

1. **When tuning runs and how it's judged.** Self-tuning of sureness, wake sensitivity, end-of-speech pause and mic boost runs as part of **"train yourself"** (matches "only when I say"). Sureness is scored on the text test set. The three audio settings can't be scored on text, so they get a **live trial**: the change applies, and if the first-try rate over the next 20 voice commands drops below the 20 before it, it rolls back by itself and logs why. No clip-replay harness.
2. **Commands Omnex makes by itself (the 2026-12-24 feature) stay as they are**, with their own setting (idle background by default) and the "Omnex makes commands by itself" switch. "Only when I say" covers the new quiz, retrain and tuning. "Propose new abilities" (code changes or commands it can't make safely) always waits for OK.
3. **Context vs. built-in rules.** Context runs as a check on the chosen meaning, not only as a rung after the built-ins. For a short list of two-meaning words ("stop", "close it", "pause", "next", "open it") the built-in result is adjusted by what is happening ("stop" with a timer ringing → stop the timer). All other built-ins are unchanged, so existing behavior and tests hold.
4. **"Watch what I do" needs no system-wide hooks.** No keyboard hook. It compares the state before and after: the Windows media session (playing/paused, track), the volume, the list of open windows and apps (already read by `voice3_windows`), Omnex's own page/button events, and the voice box. A change within 15 s of a failure is the candidate link.
5. **Release.** Built on `overhaul` like the rest of the overhaul, logged in DEVELOPMENT_LOG; the roadmap entry and What's New come when the owner decides to release.
6. **Builder notes from the check:** add a store kind for embeddings and the small model in `voice3_store` (mind the 4 MB cap: store embeddings compactly, e.g. as quantized base64); the embedding and AI rungs are async, so the ladder becomes `resolve()` (sync rungs, unchanged) plus an async `understandMore()` for rungs 4–7; learned meanings extend the existing `phrasings` (same `PHRASING_AFTER = 2` idea) rather than a second store.

## Left to the builder

- Exact synonym table contents (aim for broad coverage of all 200+ built-ins), thresholds and margins, the classifier type, embedding caching (pre-compute command embeddings once per change; cache phrase embeddings), how "watch what I do" hooks into existing events, the recap's timing (weekly from the first use), and the Memory tab layout (match the Voice page Launcher look).
- Where LM Studio or the embedding model isn't running: rungs 5–6 are skipped quietly and the ladder still works (rules, synonyms, learned, context, ask).
