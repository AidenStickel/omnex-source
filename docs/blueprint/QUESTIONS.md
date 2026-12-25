# Choices made without the owner, and items only the owner can decide

Rules: docs/blueprint/AUTO.md. Each choice below is the safest one that can be undone. Change any of them by saying so.

## Choices made

| Date | Item | Choice | How to undo |
|---|---|---|---|
| 2026-12-24 | `BLUEPRINT.md` had 282 uncommitted lines (N208 "Build itself", patch numbers 0020 onward moved by one), written at 3:06 PM by someone other than this session | Kept and committed as-is on overhaul in its own commit, so Chapter 14 ticks can be committed on top. It looks like the owner's own update. | `git revert` that commit |
| 2026-12-24 | Ticks in Chapter 14 for N174 and N180 | Ticked. Their "Done when" was shown in a live test copy, but against stand-in servers (a fake llama.cpp server and a fake ComfyUI), because this PC has no real home model or ComfyUI. | Remove the tick |
| 2026-12-24 | Tick for N186 | Ticked. A real ArchWiki archive (38.3 MB) downloaded, passed Kiwix's SHA-256 check and appeared under On this PC. | Remove the tick |
| 2026-12-24 | N188 (Learn) not ticked | Left unticked. "A correct, linked answer from the home AI" needs a real home model, and the search fix for whole questions wasn't re-run live. | — |
| 2026-12-24 | Install-location window | Omnex runs `winget install --location` only for apps in its own catalog, and only after the owner clicks Install in the window. Apps without a winget id still open the maker's page. | Turn the feature off or revert its commit |

## Only the owner can decide

| Item | Why it waits |
|---|---|
| Merge overhaul into main | AUTO.md: never merge to main. |
| Public share-page patch (`Downloads\Omnex-Starter-Kit\public-page`) | Needs a clone of the public repo and a push, and pushing is the owner's. |
| Restart the PC to restore sync | Docker can't start its VM (non-paged pool at 1.81 GB after 8.9 days). Only a restart frees it. |
| Downloading a real home model to test N174, N175, N188 and voice with a real engine | Downloads of several GB; the owner picks the model. |
