# One-press local AI setup (owner's 5 answers, 2026-12-27)

**Purpose:** Record the owner's decisions for a one-press button that picks, explains, installs and sets up the best local models for the PC.

**EX:** One button detects the PC's hardware and finds the best, smartest and fastest local models from a built-in list plus an online check. It explains each model's strengths, weaknesses and fit, then installs and wires up every local AI feature automatically after the owner says yes. A real speed and logic test after install replaces any model that underperforms. A monthly check offers upgrades.

Owner (verbatim): "a one press button that detects your system specs, searches for all the best, smartest, and fastest models, tells you those models and their strengths and weaknesses and how they fit onto your PC, and asks if you would like to install and set them up. If you choose to install and set them up it's a fully automatic process that sets up every local ai feature with the models needed."

| # | Topic | Decision |
|---|---|---|
| 1 | Sources | **Built-in curated list + online check:** a list that ships with Omnex, plus a check of the Ollama library and Hugging Face for newer models when the button is pressed. |
| 2 | Fit | **Estimate, then real test:** estimates (RAM, VRAM, disk, expected speed) choose the picks. After install, a real speed + logic test runs on the PC (like the Dec 27 bench), and an underperforming model is swapped. |
| 3 | Features | **Every local AI feature by default, with a checklist to untick:** quick and smart chat brains, coding, hearing (speech-to-text), speaking voice, camera/vision, memory search (embeddings), image generation and offline knowledge. |
| 4 | Disk | **Fit a budget on a chosen drive:** shows the total size first, defaults to the drive with the most free space (G: here), stays within a size budget, and asks before removing any old model. |
| 5 | Upgrades | **Monthly check, ask first:** says what is better and by how much, and upgrades only on a yes. |

Notes:
- The online check is the only internet use. It runs only when the button is pressed or the monthly check runs (end-goal answer 2: 100% local, cloud optional).
- Ground truth on this PC (Ryzen 7 5800X, RX 6600 8 GB, 64 GB RAM):

| Model | Speed | Logic score |
|---|---|---|
| qwen4:35b-a3b | 14.2 tok/s | 10/10 |
| qwen3:1.7b | 131.8 tok/s | 8/10 |
| qwen3.5:9b | 8.1 tok/s | 10/10 |
| qwen3:8b | 5.2 tok/s | 10/10 |

  Ollama models live in `G:\Apps\Ollama\models`. The Ollama app's own setting decides that path.

## As built (2026-12-27, one-press builder)

**Where:** Local AI Center → **Best models for this PC** → **Find the best models**. Also by voice: "set up my local AI", "find the best models for my PC", "check for better local models" (opens the panel and scans; nothing installs until **Install and set up** is pressed). The panel (`src/components/onepress/`) and the curated list load only when opened.

**Backend:** `src-tauri/src/onepress/`, one command `onepress_call(op, args)` with ops `scan`, `plan`, `install`, `status`, `settings`, `history`, `upgrade`, `monthly`; progress goes out as `omnex://onepress`.

| Part | What it does |
|---|---|
| `curated.json` (v1) | 44 entries for 9 features: quality per feature, size, quant, params and active params, strengths, weaknesses, license. Speech/voice entries point at model-slot ids; image entries are guided steps; Library entries name Kiwix archives. Also holds the Dec 27 measurements. |
| `specs.rs` | CPU, threads, RAM, card, VRAM, VRAM held by other programs (loaded Ollama/LM Studio models don't count), backend (CUDA/ROCm/Vulkan/Metal/CPU only), drives with free space, OS, Ollama's models folder (`OLLAMA_MODELS`, then the user's saved variable through `reg query`, then `~/.ollama/models`). It reuses model_slots' probe (gpu.rs + sysinfo). |
| `fit.rs` | tok/s = 1 / (active bytes on the card ÷ card bandwidth × 0.8 + active bytes in RAM ÷ RAM bandwidth + 1 ms). Card bandwidth comes from a table (or the VRAM size); RAM is 36.8 GB/s for DDR4 (calibrated), 55 for DDR5 and 25 for 8-thread PCs. Ollama-like split: card free = VRAM − max(600 MB, others + 200 MB); overhead = 1 GB + 120 MB per active B + 2% of the file. Usable RAM = RAM − max(6 GB, 25%). Apple: 65% of shared memory. |
| `pick.rs` | Score = quality, plus or minus a speed term against a target (quick 40, smart 8, coding 10, vision 6 tok/s; hearing 600 ms, voice 1.2 s), +0.5 reuse, +0.3 already installed. Picks claim the card and the budget in this order: quick, hearing, voice, smart, embed, vision, coding, image, knowledge. A current model stays unless the best pick is ≥ 1.0 better. Per-destination room: Ollama folder, Installs folder, Library folder. |
| `writes.rs` | Quick → `argus.quickModel`, `argus.mind.quickModel`, Thinking slot. Smart → `argus.hardModel`, `argus.mind.localModel`, `argus.handsModel` (if it sees pictures). Coding → Smart Router rule "Best for Coding". Vision → Eyes slot. Hearing/Voice → model slots (+ `device.voice.hearingEngine`). Memory search → `kb.embedModel` (+ `device.voice.meaningModel` = Ollama nomic when LM Studio's copy is missing; `voice3_embed` now honors it). |
| `online.rs` | On press or the monthly check only, never offline. Reads `ollama.com/library/<family>/tags` for the 13 curated families and their next-generation names (qwen4 → qwen4.5, qwen5…), and Hugging Face's newest models from Qwen, google, openai and meta-llama (notes only). The requests are plain GETs with no personal data. New sizes get an estimated quality (family + size, +0.4 for a newer generation) and are marked "not rated yet". When offline, or when the check fails, Omnex uses the curated list alone. |
| `run.rs` + `real.rs` | Ollama pulls go through `local_center` (Downloads bar, Ollama's own folder, waits for another Ollama download). Speech and voice use model_slots' new `setup_slot` (verified download → test → switch). Offline knowledge uses the Library's checked download (`find_book`, `job_status`). Settings are written, then read back. Image generation is a guided step: it checks for ComfyUI (8188) or Forge (7860). Old models are deleted only when their own box was ticked. |
| `logic.rs` | The real test: the aitest.py speed prompt and 10 questions, graded by code. Swap rule: under half the estimated tok/s, or below the logic bar (quick and vision 6/10, smart and coding 8/10), means the next-best fitting Ollama candidate is installed and tested, up to 2 swaps, and the step says why. Brains that were kept are not retested. |
| `monthly.rs` + `service::tick` | Runs every 30 days (once a minute check in automation.rs) after the first run, only when the setting is on and Omnex is online. Better picks (≥ 1.0 score) become one `models` notice in the Inbox with the percent gained. The panel shows **Upgrade** / **Not now**; nothing changes without a yes. |
| `store.rs` | `device.onepress.settings` (budget GB, drive, monthly on/off; default on), `.measured`, `.history` (20 runs), `.monthly`. These keys stay on this PC. |

**Owner's PC (estimates from the tests):** Quick = Qwen3 1.7B kept (~131 tok/s, on the card). Smart = Qwen 4 35B-A3B kept (~14 tok/s, in RAM because the voice server and the quick brain hold the card). Coding and Vision reuse Qwen 4 (no download; Eyes moves off LM Studio's always-thinking 4B; a "Best for Coding" router rule). Hearing = Parakeet kept (~150 ms). Voice = Orpheus voice copy kept. Memory search = nomic kept. Image = SDXL Turbo (manual step). Offline knowledge = Wikipedia English with pictures (~115 GB, the only download, fits the default 60% budget on G:).

**Calibration:** qwen4:35b-a3b est 14.3 vs 14.2 measured; qwen3:1.7b 130.9 vs 131.8; qwen3.5:9b 7.9 vs 8.1; qwen3:8b est ~15 vs 5.2 measured. qwen3:8b is the outlier, and the real test and swap rule exist for cases like it.

**Not verified without real downloads:** real Ollama pulls through the run, the Library download wait, Ollama's `DELETE /api/delete`, the live ollama.com page layout (the parser matches the Dec 27 page), Apple and NVIDIA speed estimates (no hardware here), and whether Ollama's nomic gives the same vectors as LM Studio's for the trained voice brain (both are nomic-embed-text v1.5; assumed).
