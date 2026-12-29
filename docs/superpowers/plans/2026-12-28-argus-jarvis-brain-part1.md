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

## As built (2026-12-28, builder on a worktree branch from overhaul 6ee634e)
Built: Tasks 1-7, the owner's extra direction (jobs, goals, home, build, initiative, "first try"), and Tasks 8-12
from live testing. Updates Guide chapter `docs/updates-guide/parts/2026-12-28-argus-jarvis-brain.html`.

- **Task 1.** `brain/abilities.ts` (types, `toOllamaTools`, `coerceArgs`, `validateArgs`, `riskOf` with a forced
  "ask" for delete/send/post/buy/permanent names, builders `act`/`look`/`phraseAct`/`ext`); groups in
  `brain/abilities/{pc,omnex,mind,home}.ts` (74 hand-made); `brain/generated.ts` turns every other ActionDef into an
  ability (A2) and holds the registry `allAbilities()` (in generated.ts, not abilities.ts, to avoid an import cycle).
  Broad actions (spotify, camera, argus_control, argus_mind, argus_fast) keep their generated ability (`covers: []`).
  Not built: file move/rename/delete (no existing Omnex code; part 2 with computer use).
- **Task 2.** `brain/loop.ts` `runBrain` (async generator; invalid tool → one retry → ask; risk gate via
  `ctx.confirm`; 8-step cap; fast → smart on `[[SMART]]`, 2 failed steps, > 3 steps or a model error; text tool calls
  parsed; streamed text gated so `[[SMART]]` and tool-call text are never spoken; honest "can't" = `unmet`).
  `brain/pick.ts` (core 20 + best by words and nomic vectors, max 30). Rust `argus_talk/tools.rs`
  `argus_brain_turn` (multi-message, tools, streamed text + tool calls). **FAST_CTX raised 4096 → 8192** everywhere
  (chat, intent, tools) so the tool list fits and the fast model is never reloaded between talking and acting.
- **Task 3.** `voice/v3/reflex.ts` `isReflex` + `routeFor` (reflex / brain / old; instant shortcuts setting keeps
  exact built-ins at once; "several" sentences and unknown app names go to the brain). No controller change: the
  existing `convo.take` hook (convo/runtime.ts) calls `brain/take.ts brainTake` after canned replies; the old ladder
  stays the fallback (brain off, no model, model error with cloud help "never"). Custom commands moved under an
  Advanced `<details>` in Voice settings. Routing test: 132 phrasings, 100% coverage, word picker 83%.
- **Task 4.** `brain/knowledge.ts` + Rust `argus_talk/know.rs` (`argus_know_search`: folders, readmes/text,
  modified-time cache, keyword scoring; TS re-ranks by nomic; `argus_wiki`: Omnex's ZIM reader on the set archive,
  Library folder fallback). Idle re-read a minute after a request (at most every 30 min), not a persistent index.
- **Task 5.** `brain/memory.ts` (setting `device.argus.brain.memory`, 300 entries; plain-rule fact extraction;
  top-5 relevant in the system prompt; voice3 brain.json facts included; forget falls back to `forgetFact`).
- **Task 6.** `brain/persona.ts` (JARVIS prompt, initiative by proactivity, awareness line, plan hint, progress
  lines), `brain/settings.ts`, `components/argus/BrainRows.tsx` on the Argus talk card. Proactivity default changed
  to "very" (often) in talk and guardian settings. Cloud help: on a model error, never / ask / auto → "use the cloud …".
- **Task 7.** `brain/skills.ts` (second success of the same plan → skill with slots; a matching request runs the
  steps with the loop's checks), wishes setting; `components/argus/BrainSkillsRows.tsx` under Improve, Advanced.
- **Extra (owner direction).** `brain/jobs.ts` + `brain/jobRun.ts` (goal → plan via argus_intent JSON → spoken plan
  → ~3 s to object → background job on the smart brain, own panel, check-ins = risky-step asks, report, queue on
  shared resources, 16 steps). Home abilities (`abilities/home.ts`: SignalRGB, Home Assistant, performance, protocols,
  build_something → Argus Mind build). Awareness from `lastContext()` (front app, open apps, media). First-try score
  (`brain/firstTry.ts`, Analytics card, voice). Interview (`brain/interview.ts`, "get to know me").
- **Task 8.** `argus/talk/hudLayout.ts` `layoutPanels` + `HudPanels.tsx` rewrite (two even columns, 3 a side,
  "+N more", below the bubble, × everywhere, drag remembered in localStorage per monitor, "tidy the panels");
  MAX_PANELS 5 → 9; the bubble narrows to the center while panels show. Drag stays inside the companion window.
- **Task 9.** `resolve.ts splitApps` + routing (several apps → brain; built-in opens each).
- **Task 10.** `lib/newsNotes.ts` merges the Updates Guide (newest first) with the changelog for the panel and briefing.
- **Task 11.** Rust `argus_talk/hud_layer.rs` (WorkerW parent via 0x052C, HWND_BOTTOM fallback, always-on-bottom
  off Windows) + `argus_hud_edit`; HUD window built non-focusable, not on top.
- **Task 12.** `argus/hud/edit.ts` + `components/argus/hud/HudEdit.tsx` (drag/resize/×, Add to HUD, Reset, Done),
  setting `device.argus.hudLayout`, voice abilities hud_edit / hud_add / hud_remove / hud_reset; widget buttons go
  back to the main window as "do:<phrase>".
- **Part 2 / left:** computer use and vision, Playwright browser, accounts (Gmail, Calendar, Discord, Steam),
  clipboard / selected text / recent files in awareness, always-on screen summary, pointing + voice, panels dragged
  outside the companion window, a persistent folder index, jobs longer than 16 steps, a weekly first-try report
  push, typing URLs in the HUD picker (the HUD window takes no keyboard; voice works).
- **Needs the owner's live test:** ability choice quality on qwen3:4b, the 8192 context on the RX 6600, the 1 s
  first word with tools, goals and jobs, the HUD behind windows on this Windows build, panel dragging, the interview.
