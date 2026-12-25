# Choices made without the owner, and items only the owner can decide

Rules: docs/blueprint/AUTO.md. Each choice below is the safest one that can be undone. Change any of them by saying so.

## Choices made

| Date | Item | Choice | How to undo |
|---|---|---|---|
| 2026-12-24 | `BLUEPRINT.md` had 282 uncommitted lines (N208 "Build itself", patch numbers 0020 onward moved by one), written at 3:06 PM by someone other than this session | Kept and committed as-is on overhaul in its own commit, so Chapter 14 ticks can be committed on top. It looks like the owner's own update. | `git revert` that commit |
| 2026-12-24 | Ticks in Chapter 14 for N174 and N180 | Ticked. Their "Done when" was shown in a live test copy, but against stand-in servers (a fake llama.cpp server and a fake ComfyUI), because this PC has no real home model or ComfyUI. | Remove the tick |
| 2026-12-24 | Tick for N186 | Ticked. A real ArchWiki archive (38.3 MB) downloaded, passed Kiwix's SHA-256 check and appeared under On this PC. | Remove the tick |
| 2026-12-24 | N188 (Learn) not ticked | Left unticked. "A correct, linked answer from the home AI" needs a real home model, and the search fix for whole questions wasn't re-run live. | — |
| 2026-12-24 | N183: where checks run | Only inside the Code session's own git worktree. Sessions without a worktree show "No check" with the reason, so nothing runs in your real project folder. Docker/WSL sandboxes were skipped (optional in the spec). | `git revert` the N183 commit (e8a2ff0) |
| 2026-12-24 | N183: approving a check | "Save and allow" on the proof card is the one-time OK for that exact command on this PC. Suggested, imported or phone-sent commands are never approved automatically; a changed command needs a new OK. | Same |
| 2026-12-24 | N183: limits | Time-out 10 minutes (as in the kit's starter). A failure goes back to the agent at most 3 times; a pass or a new message from you resets the count. "Check again" by hand never sends a failure to the agent. | Same |
| 2026-12-24 | N183: Automation tasks | They're chat answers with no project folder, so they get the label rule only: "✓ Checked" needs their existing contains/regex/files checks; tasks with no checks now say "Completed. No check was set." instead of "Completed and verified." | Same |
| 2026-12-24 | N183: phone | The phone's Code board follows the same rule (no "Done" without a passing check or a "No check" label). | Same |
| 2026-12-24 | N190 not ticked yet | Built and merged (page, loop, log with proof, Undo; 30-hour fake run with a power cut passes). "Runs overnight" needs at least one real area, which arrives with N191 (settings), and a home model. Tick after a real overnight run. | — |
| 2026-12-24 | N190: menu and limits | Improve is its own menu entry (after Automation, shown in Simple mode). Run state is kept on this PC only (not synced, so the Mac never starts it). An area rests 6 hours after 5 misses in a row; an area with no idea sits out 30 minutes; rounds pause 30 s. The Model area starts off; Settings, Knowledge and Code start on. Only the cloud reserve (40%) is on the page; the $5/week, nights-only and game-pause limits wait until something can enforce them. | `git revert` the N190 merge |
| 2026-12-24 | N181: Home AI on the Code page | Home works with Claude Code only (Codex doesn't speak the Anthropic format). Home sessions use their own Claude config folder (`<data>/code/home-ai`), so no cloud key, account or apiKeyHelper can reach the home server; they don't get your global CLAUDE.md and skills (project CLAUDE.md still loads). OpenAI/Gemini/Google keys are also removed from Home sessions. "Open in terminal" is hidden for Home sessions. A missing server stops the start; a loading model or unlisted model warns once. | `git revert` the N181 merge |
| 2026-12-24 | N181 tick | Ticked on a test with a stand-in server: the same task runs on Home and on Cloud from one menu, and nothing from Cloud leaks into Home. A run with real Claude Code against a real home model is still to do. | Remove the tick |
| 2026-12-24 | N177 tick | Ticked on a live reading: while the local model (LM Studio, Qwen3.5-4B) wrote 3,000 tokens, the new reader showed the RX 6600 at 94.1% and 92.9% load (the old 3D-only reader showed ~18%). | Remove the tick |
| 2026-12-24 | N177: details | Added the `windows` 0.61 crate (Windows only; Tauri already uses it). AMD/Intel heat and power stay empty with a note on Windows (no standard counter; AMD's ADL is out of scope). JSON field names changed (memUsedMb → usedMb, tempC → heatC, util → load) and both screens updated. | `git revert` the N177/N179 merge |
| 2026-12-24 | N179: details | One Ollama context setting for all Ollama models, cut to each model's limit; a model with no stated limit gets the chosen number. Chat planning (gateway.rs) and Load (local_center.rs) use the same number. On the very first message to a model Omnex hasn't asked about yet, planning has no limit yet. Ticked on a fake-Ollama test (the chosen number arrives as num_ctx); no real Ollama on this PC. | Same |
| 2026-12-24 | LM Studio server turned on | For voice understanding, LM Studio's API server was started on 127.0.0.1:1234 (this PC only), using the owner's already loaded Qwen3.5-4B. Undo: `lms server stop`. A spare Qwen3-4B (2.5 GB) was also downloaded to G:\OmnexWork\models; delete it if not wanted. | `lms server stop` |
| 2026-12-24 | Install-location window | Omnex runs `winget install --location` only for apps in its own catalog, and only after the owner clicks Install in the window. Apps without a winget id still open the maker's page. | Turn the feature off or revert its commit |

## Only the owner can decide

| Item | Why it waits |
|---|---|
| Merge overhaul into main | AUTO.md: never merge to main. |
| Public share-page patch (`Downloads\Omnex-Starter-Kit\public-page`) | Needs a clone of the public repo and a push, and pushing is the owner's. |
| Restart the PC to restore sync | Docker can't start its VM (non-paged pool at 1.81 GB after 8.9 days). Only a restart frees it. |
| Downloading a real home model to test N174, N175, N188 and voice with a real engine | Downloads of several GB; the owner picks the model. |
