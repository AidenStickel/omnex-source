# The Omnex patches: what they do and how to include them

The same text is in Chapter 5 of the blueprint. Codes such as F1 and N190 are explained there.

## The patches you have now

A **patch** is a small file that holds a finished code change. Git reads it and makes the change for you.

| Patch | What it adds | Tests passing with it in | Status |
|---|---|---|---|
| **0001** | Home AI fixes, ComfyUI pictures, share page fix | 538 | Include it |
| **0002** | Rules for the Improve page | 548 | Include it. You will not see a change yet. |
| **0003** | Library page | 557 | Include it |
| **0004** | Learn button | 561 | Include it. It needs 0003. |
| **Public page 0001** | The same share page fix for your public Omnex repository | Checked in a browser | Include it soon |

### Patch 0001: home AI fixes, ComfyUI and the share page

| | |
|---|---|
| What you will notice | Home answers finish. The context number is right. You can open the thinking. ComfyUI is a choice on the Images page. |
| What it changes | `openai.rs`, `tuning.rs`, `providers/mod.rs`, `gateway.rs`, `images.rs`, `ImagesPage.tsx`, `docs/share/s.html`, and new `comfy.rs` |
| Fixes | F1, F2, F3, F4, F5, F6, F12, F13 |
| Try it | Ask a home model for a 2,000-word story. Then make a picture through ComfyUI and chat again. |
| Still open | It has not met your real Strata or ComfyUI. |

### Patch 0002: rules for the Improve page

| | |
|---|---|
| What you will notice | Nothing yet. No page uses it. |
| What it changes | New `improve.rs`, and one line in `lib.rs` |
| What is inside | Picking home or cloud AI, judging a change, protected files, the log, and Undo |
| Try it | Run `cargo test improve` in `src-tauri`. All 10 tests should pass. |
| Still open | The page and the loop. Build N190. |

### Patch 0003: the Library page

| | |
|---|---|
| What you will notice | A Library tab under Installs, with Kiwix, Datasets, Archive tools and On this PC |
| What it changes | New `library.rs` and `LibraryPage.tsx`. Small additions in `hubs.ts`, `Sidebar.tsx`, `App.tsx`, `tour.ts`, `Cargo.toml` and `lib.rs`. |
| Try it | Download ArchWiki. Pause it, restart Omnex and press Resume. |
| Still open | The live Kiwix catalog. Your first search is the first real test. |

### Patch 0004: the Learn button

| | |
|---|---|
| What you will notice | A Learn from the web tab on the Library page |
| What it changes | New `learn.rs`, and additions in `LibraryPage.tsx` and `lib.rs` |
| Try it | Learn two topics. Ask about them in the project named Learned from the web. |
| Still open | It reads the first 3,500 characters of a page. Other chats do not use it yet. |

### Public page patch: the share page

| | |
|---|---|
| Where it goes | Your public **Omnex** repository, not omnex-source |
| What it changes | One line in `docs/s.html` |
| Why it matters | A crafted link can run its own script on your page today. |
| Add it | Copy the kit's `public-page` folder into that repository, then run `git am (Get-ChildItem public-page\*.patch).FullName` |
| Make it live | Push it yourself. The page updates after the push. |

## How to include the patches

The kit has a small installer. It uses no AI. It works on a new branch named `overhaul`, so your main branch stays as it was.

1. Copy everything in the kit's `omnex` folder to `docs\blueprint` in your Omnex source folder.
2. Open PowerShell in the Omnex source folder.
3. See which patches are in:

```
node docs/blueprint/apply-patches.mjs
```

4. Add all of them:

```
node docs/blueprint/apply-patches.mjs --apply
```

5. Check the result:

```
npm install
npm run build
cd src-tauri
cargo test
```

To go slowly, add one at a time with `--apply --upto 1`, then `--upto 2`, and so on. Each step was tested in that order.

| If this happens | Do this |
|---|---|
| It says you have unsaved changes | Commit your work, then run it again |
| A patch does not fit | The installer leaves it out and tells you. Paste its message to Omnex, and Omnex can build that change by hand. |
| You want out | Run `git switch main`. Your old version is untouched. |
| You want to remove one patch later | Run `git log --oneline`, copy its code, then run `git revert CODE` |
| Everything works | Run `git switch main`, then `git merge overhaul` |

**Or let Omnex do it.** Paste this on the Code page:

```
Run: node docs/blueprint/apply-patches.mjs
Tell me which patches are missing and what each one changes for me.
Wait for my OK, then add them one at a time with --apply --upto 1, 2, 3, 4.
After each one run npm run build, cargo test and cargo clippy --all-targets.
Stop at the first failure and explain it in plain words. Do not push or publish.
```

## The patches to make next

These are not written yet. Omnex builds each one from its spec in Chapter 7 of BLUEPRINT.md.

| Patch | Feature | Size | When |
|---|---|---|---|
| 0005 | **N175** Home engine manager | M | First, so home AI starts with one click |
| 0006 | **N176** Three modes: Code, Images, Game | M | After 0005 |
| 0007 | **N177** Graphics card monitor for every brand | S | Any time |
| 0008 | **N178** Graded benchmark | M | Before the router and Improve |
| 0009 | **N179** Ollama memory setting | S | Any time. Skip it if you do not use Ollama. |
| 0010 | **N182** Any coding agent (ACP) | L | Any time |
| 0011 | **N183** Proof before done | M | Early. The biggest quality gain. |
| 0012 | **N184** Plan in the cloud, build at home | M | After proof before done |
| 0013 | **N185** Router that learns from results | M | After the benchmark and proof |
| 0014 | **N187** Your AI reads the library | M | After patch 0003 |
| 0015 | **N189** Learn from my browsing | M | After patch 0004 |
| 0016 | **N190** Improve page | L | After the engine manager and benchmark |
| 0017 | **N191** Improve: settings track | M | After the Improve page |
| 0018 | **N192** Improve: knowledge track | M | After the Improve page and Learn |
| 0019 | **N193** Improve: Omnex code track | L | After the Improve page and proof |
| 0020 | **N194** Improve: model training track | L | Last |

Releases 6.0 to 6.3 continue from patch 0021. N181 needs no code to start, so it has no patch here.

**Prompt for each new patch.** Change the two numbers:

```
Build N175 from docs/blueprint/BLUEPRINT.md as patch 0005.
Read only its spec and the files it names. Show me the plan and wait for my OK.
Write the tests first. Make one commit, with "N175" in its title.
When everything passes, save it as a patch:
  git format-patch -1 --start-number 5 -o docs/blueprint/patches
Do not push or publish.
```

The installer picks up new patches in that folder by itself. This lets you add the same change to another copy of Omnex.
