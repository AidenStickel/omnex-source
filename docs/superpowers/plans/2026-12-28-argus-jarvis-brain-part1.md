# Argus JARVIS brain, part 1: understand anything, then act — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Purpose:** Replace "match my sentence to a command" with "understand, then use universal abilities", fully local.

**EX:** The owner wants Argus to work like movie JARVIS: understand anything said, act right away, no command lists to
make or maintain (memory `omnex-decisions-jarvis-brain.md`, 20 answers + "no commands list" direction). Part 1 builds
the brain: a set of universal abilities (tools) wrapping what Omnex already does, a think → act → check loop on the
local model using Ollama tool calling, knowledge from the owner's own files plus the offline Wikipedia already on the
PC, long-term memory, the movie-JARVIS personality, settings with the owner's defaults, and the command matcher reduced
to an invisible reflex layer. Part 2 (later) adds computer use (screen + vision model), Playwright browser tools and app hints.

**Goal:** Any request in natural words is understood and carried out (or honestly answered/asked about) with a first spoken word in ≤ 1 s and no command list involved.

**Architecture:** New lazy module family `src/lib/argus/brain/` (TypeScript) calling Ollama `/api/chat` with `tools`
(qwen3/qwen4 support tool calls) through a thin Rust command, executing each tool call with existing Omnex code, feeding
results back, up to 8 steps per request. The reflex layer (existing built-ins for stop, mute, volume, hands on/off,
"stop listening" guarded) answers instantly and is never shown as a list. Everything else goes to the brain.

**Tech stack:** TypeScript, Rust (Tauri), Ollama 0.40.26 (:11434), nomic-embed-text, the ZIM reader Omnex already has.

**Spec:** memory `C:\Users\Aiden\.claude\projects\N--CodingStuff-Omnex\memory\omnex-decisions-jarvis-brain.md` and
`omnex-decisions-understanding.md`; the Fast Brain plan `2026-12-28-argus-fast-brain-step1.md` (already built: two
brains, speak while writing, barge-in, self-echo guard, what's new, panels).

## Global constraints
- Fully local by default. Cloud help only through the new setting (never / ask each time / automatic; **default ask each time**).
- Start-up JS is 1496/1500 KB: everything new is lazy. Respect `tests/ui/file-size-caps.json`; `controller.ts` is at its cap → call into the brain from a tiny hook only.
- Safety: act without asking only for undoable actions. **Always ask** before deleting, sending, posting, buying, or anything permanent. Signed-in browser accounts may be read and prepared; sends/buys ask (owner A6).
- Never require the owner to create commands. Never show a command list as the way to use Argus (keep existing pages reachable from Settings → Advanced).
- Personality = movie JARVIS (calm, dry British wit, "sir", short); reply length matches the question; details go to HUD panels.

## Review focus
1. A request that needs two abilities in one sentence ("turn the music down and open RovePlay") runs both, in order.
2. A request no ability covers ("order me a pizza" in part 1) gets an honest, helpful answer and a logged wish — never silence, never a fake "done".
3. The model invents a tool or bad arguments: rejected by validation, retried once, then Argus asks.
4. A risky action (delete/send/buy) is never run without a spoken yes.
5. The reflex layer still wins instantly for stop/mute/volume, and echo of Argus's own voice never triggers anything.

---

### Task 1: The ability registry (universal abilities as tools)
**Files:** create `src/lib/argus/brain/abilities.ts` (types + registry), `src/lib/argus/brain/abilities/*.ts` (groups), test `tests/ui/brainAbilities.test.mjs`.
**Interfaces:** `interface Ability { name: string; description: string; params: JSONSchema; risk: "safe" | "undoable" | "ask"; run(args, ctx): Promise<AbilityResult> }`; `AbilityResult = { ok: boolean; say?: string; panel?: PanelSpec; data?: unknown; undo?: () => Promise<void> }`; `toOllamaTools(list: Ability[]): object[]`; `validateArgs(a: Ability, args: unknown): string | null`.
- [ ] Groups wrapping EXISTING Omnex code (find each in the codebase; do not reimplement): apps (open/close/focus by name), windows (minimize/maximize/move to monitor/snap where supported), audio (system + per-app volume, mute, media keys), Spotify (play/queue/like/what's playing), time (reminders, timers, alarms), notes, files (find/list/move/rename/create folder — with undo; delete = risk "ask"), web (search + fetch page text; open URL), system (settings pages, lock — ask, battery/CPU/disk stats), Omnex (open pages, start a code session, HUD panels show/hide, camera on/off, hands on/off), speak/ask (short question with 2–3 choices), memory (remember/recall/forget — Task 5), knowledge (search my stuff, wiki — Task 4).
- [ ] Tests: every ability has a unique snake_case name, a description ≤ 160 chars, a valid schema; `validateArgs` rejects wrong types; `toOllamaTools` shape matches Ollama's `tools` format.

### Task 2: The think → act → check loop
**Files:** create `src/lib/argus/brain/loop.ts`, `src/lib/argus/brain/pick.ts`; Rust: extend `src-tauri/src/argus_talk/mod.rs` with a tools-capable chat call (non-streamed tool turns, streamed final answer); test `tests/ui/brainLoop.test.mjs` with a FAKE model.
**Interfaces:** `runBrain(utterance: string, ctx: BrainCtx, model: ModelCall): AsyncIterable<BrainEvent>` where `BrainEvent = { kind: "say" | "step" | "panel" | "ask" | "done" | "error"; ... }`; `pickAbilities(utterance, all): Ability[]` (top ~30 by nomic-embed similarity + always-on core set).
- [ ] Loop: send utterance + picked tools; for each tool call: validate → risk gate (ask for "ask") → run → append result; stop at a final answer or 8 steps; then speak (Fast Brain's speak-while-writing). Fast brain (`device.voice.localModel`) first; hand over to the smart brain (qwen4) on `[[SMART]]`, on 2 failed steps, or for multi-step plans > 3 steps.
- [ ] Say something within 1 s (existing "Let me check." cache) when the first tool takes longer.
- [ ] Live steps on a HUD panel by default; setting to also narrate every step (owner A5).
- [ ] Tests (fake model scripts): two-ability sentence runs both in order; invented tool name → rejected → retry → ask; risky ability → asks and waits; 8-step cap; final answer spoken.

### Task 3: Reflex layer and routing (commands out of sight)
**Files:** create `src/lib/voice/v3/reflex.ts`; one call-site hook in the controller; test `tests/ui/brainRouting.test.mjs`.
**Interfaces:** `isReflex(text: string): boolean` (stop, cancel, mute/unmute, volume up/down/n%, hands on/off, camera on/off, "stop listening" with the Fast Brain guard, yes/no answers to Argus's question).
- [ ] Reflex → existing built-in path (instant). Everything else → `runBrain`. The old meaning ladder stays as a fallback only if the brain errors.
- [ ] Settings → Voice: move custom-command and phrase-list screens under an "Advanced" section; Argus never tells the owner to make a command.
- [ ] Routing test set: ≥ 120 natural phrasings (owner-style: "crank it", "what's new", "open my game project", "is it gonna rain", "close everything but chrome") with the expected first ability, run against the fake model's deterministic picker + `pickAbilities` coverage (expected ability must be in the picked set).

### Task 4: Knowledge (own stuff + offline Wikipedia)
**Files:** create `src/lib/argus/brain/knowledge.ts`; Rust if needed for file scanning/ZIM search (reuse the existing ZIM reader in `src-tauri/src/everything.rs` / `context.rs` / library code); test `tests/ui/brainKnowledge.test.mjs`.
**Interfaces:** abilities `search_my_stuff(query)` (notes, chats, Omnex guides, folders the owner picks; default Documents + N:\CodingStuff project READMEs) via nomic-embed index, incremental, local; `wiki_lookup(topic)` over `G:\Apps\library\wikipedia_en_all_mini_2026-09.zim` (setting: ZIM path).
- [ ] Answers cite the source on an Answers panel. Index rebuilds while idle. Tests with small fixture files and a tiny fixture ZIM if one exists in tests (else mock the reader).

### Task 5: Long-term memory
**Files:** create `src/lib/argus/brain/memory.ts`; test `tests/ui/brainMemory.test.mjs`.
- [ ] After each conversation, keep useful facts (preferences, people, projects, habits) as short entries (local, this PC); abilities `remember`, `recall`, `forget`. Relevant memories are added to the brain's context each turn (embedding search, top 5). "Forget that" works. Reuse `voice3/brain.json` facts where they exist.

### Task 6: Personality and settings
**Files:** create `src/lib/argus/brain/persona.ts`, settings rows in the Argus/Voice settings; tests `tests/ui/brainPersona.test.mjs`, `tests/ui/brainSettings.test.mjs`.
- [ ] Movie-JARVIS system prompt (short, witty, "sir", reply length matches the question, details to panels); stays consistent with the reply voice setting.
- [ ] Settings with defaults: proactive (`often` default; off / important / often), cloud help (`ask` default; never / ask / auto), real-world tasks (`checkout` default; open site / up to checkout / all the way with yes), step narration (panel default; panel + voice).

### Task 7: Skills he writes himself (invisible)
**Files:** create `src/lib/argus/brain/skills.ts`; test `tests/ui/brainSkills.test.mjs`.
- [ ] When the same multi-step plan succeeds 2+ times, save it as a skill (steps with ability names + parameter slots) so the next request skips planning. Skills are never shown as commands; the Improve page lists them under Advanced with remove. Unmet requests ("I can't do that yet") are logged as wishes for the 24/7 worker (owner: self-learning automatic).

## As built (fill in)
