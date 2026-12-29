# Companion Part 1d-A: the companion's chat page and the prompt hub

Spec: `docs/superpowers/specs/2026-12-26-companion-voice-commands.md`, sections "Part 1d: the Companion page as the prompt hub", the "Own chat page" bullet, and "Part 1d, 15 more answers". Branch `companion-part1d-chat`, cut from overhaul dc45f5d. No Rust. No start-up file was changed: the start-up script grows by 9 bytes (one export, so the lazy chat page can reuse ChatPane).

## Where it lives
- **Companion page → Chat tab** (`CompanionPage.tsx`, lazy `CompanionChatPage.tsx`). The tab holds AI Chat's own `ChatPane`, unchanged: thread, composer, model picker, rich answers, code blocks, artifacts, images, tables, attachments, history and projects. The pane uses `label="Right"`, so it ignores AI Chat's voice and quick-entry events.
- **"Ask <name> anything…"** under the live preview on Home (`AskLine.tsx`). It sends into the same thread, and the Chat tab opens to show it.
- **Beside the thread** (`Side.tsx`, `ChatOptions.tsx`):
  - the live mini sprite (`MiniSprite.tsx`, the engine and drawing of the live preview) and its mood
  - its name and a light line of its own
  - which AI is working and its speed
  - Stop, Talk, Use my screen (local vision), Private and Compare with Claude
  - jobs, offline knowledge, saved prompts and the settings

## How a message is decided (`useCompanionChat.ts`)
The page catches the box's Enter and the Send button in the capture phase. It decides, then types the result into the pane's box and presses Send.
1. `/name` → a saved prompt (`prompts.ts`). Built-in chat commands keep their meaning.
2. "remember this / that …" → shared memory (`memory_save`). The AI is not asked.
3. `route.ts`:
   - @claude, @chatgpt, @home: one message only; the picker goes back afterwards
   - @agent: voice control's agent
   - @code, or a coding request: a Code session, or a question about which project and tool first (setting)
   - Private mode: only the home AI, and the chat is temporary
   - Otherwise: the AI in use, then the last one used, then the home AI
4. Typed Omnex commands (`agentSteps.ts`, voice control's rules, no AI tokens):
   - These run through voice control (`run.ts` → `handleTyped`), whose own confirms ask before risky steps.
   - Two or more steps show the plan first (`plan.ts`). It goes after N seconds unless changed (setting, default 4).
5. Anything else goes to the AI. "Use my screen" adds what local vision saw.

## Around it
- **Jobs** (`jobs.ts`, `run.ts`): agent runs, Code sessions (followed every 5 s) and comparisons. Step lines appear above the thread. Jobs longer than 8 s, or that need you, are announced through the bubble, voice and a reaction (the Part 1c path).
- **The line under each answer** (`line.ts`): AI · time · tokens · cost. It is written into AI Chat's answer footers.
- **Answer targets** (settings): this chat, the bubble and voice, the app (AI Chat), and the companion acting it out.
- **One thread** (`hub.ts`, `link.ts`):
  - voice control's chat events are caught in the capture phase while the companion is on
  - the desktop box arrives through `mainBridge` "typed"
  - the global shortcut (Quick entry's key) opens the companion's own type box instead (setting); the window `extras.ts` handles "typebox"
  - the Home line
  - Requests wait until the Chat tab is showing (the hub opens it).
- **Compare with Claude** (`compare.ts`): the thread is branched before the last question and Claude answers there. "Keep Claude's" makes the branch the thread; "Keep this one" deletes it.
- **History**: new threads are tagged "Companion" (`conversation_organize`).

## Deferred
- Library search limited to one picked source. Rust searches all archives; the picker records the choice and the composer's Library toggle does the search.
- The quick box flashes for a moment before the companion's box opens. A Rust option would avoid it.
- Voice "ask …" briefly opens AI Chat before the Chat tab takes over. Changing `registry.ts` would touch a start-up file.

## Tests
- `tests/ui/companionChatRoute.test.mjs`, `companionChatPlan`, `companionChatJobs`, `companionChatCommands`, `companionChatLine`, `companionChatThread`.
- `companionChatScreen.test.mjs` renders the page in the harness: sends, @claude, private, /standup, remember, desktop and voice requests in one thread, the voice hand-over, and the Companion page's tab and Ask line.
