# Better hearing and a smarter quick brain (fixes 2 and 3, 2026-12-27)

The owner said Argus isn't as smart as Siri or an Echo. Two of the five fixes are here: hearing (speech to text) and
the quick brain (the small local model that answers short spoken questions). Everything was measured on the owner's PC:
Ryzen 7 5800X, RX 6600 8 GB (Vulkan), 64 GB DDR4, with the Orpheus voice server loaded on the card. Nothing was
downloaded: every model below was already on disk.

## Fix 2: hearing

### Test set

108 clips, each run against a warm server (two warm-up calls first, then one request per clip, timed end to end):

- 24 Argus commands (wake phrases, names such as Spotify, SignalRGB, OBS, RovePlay, Godot, Omnex, ChatGPT, questions,
  "Wake up Argus, daddy's home", "I'm up, Argus"), spoken by the Orpheus clone voice and by the two Windows voices
  (David and Zira), clean and noisy;
- the 6 older bench sentences, clean and noisy;
- noisy = pink noise at 10 dB SNR plus two other clips as quiet babble (-16 dB).

Each server got the same request Omnex sends (hearing.rs): JSON, temperature 0, English, the owner's words as the prompt
(whisper) or the hotwords file (Parakeet), and `audio_ctx` 512 for whisper. Word errors are counted after spelling is
evened out (numbers, "lo-fi", "SignalRGB", British spellings). The Orpheus clips were checked by the voice server's own
gate, which uses base.en, so they lean slightly toward base.en; the Windows voices have no such bias.

### Results (warm servers)

| Setup | Words wrong, clean | Words wrong, noisy | Exactly right, clean | Exactly right, noisy | "Argus" heard | Median | 90th pct |
|---|---|---|---|---|---|---|---|
| whisper base.en, processor (today, 8081) | 1.8% | 9.1% | 88.9% | 68.5% | 97.9% | 175 ms | 194 ms |
| whisper base.en, processor, full window | 2.1% | 8.3% | 88.9% | 74.1% | 100% | 458 ms | 537 ms |
| whisper base.en, processor, no prompt | 8.0% | 15.9% | 74.1% | 57.4% | 72.9% | 170 ms | 202 ms |
| whisper base.en, Vulkan | 1.8% | 9.7% | 88.9% | 68.5% | 97.9% | 59 ms | 71 ms |
| **whisper small.en q8, Vulkan** | **2.1%** | **5.3%** | 87.0% | 83.3% | 95.8% | **175 ms** | 282 ms |
| whisper small.en q8, Vulkan, full window | 2.1% | 5.9% | 88.9% | 83.3% | 97.9% | 497 ms | 632 ms |
| whisper small.en q8, processor | 2.1% | 4.7% | 87.0% | 85.2% | 95.8% | 563 ms | 668 ms |
| whisper large-v3-turbo q5, Vulkan | 9.4% | 6.5% | 70.4% | 81.5% | 87.5% | 309 ms | 320 ms |
| whisper large-v3-turbo q5, Vulkan, full window | 5.3% | 7.4% | 77.8% | 75.9% | 87.5% | 1975 ms | 2211 ms |
| **Parakeet TDT 0.6B v2, hotwords (sherpa-onnx, processor)** | **2.7%** | **4.7%** | 90.7% | 88.9% | 95.8% | **209 ms** | 275 ms |
| Parakeet without hotwords | 4.7% | 7.4% | 85.2% | 77.8% | 81.3% | 172 ms | 238 ms |

Two models at once (Omnex's two-model check: Parakeet answers, whisper's text comes back as the alternative, the
window keeps the one that is a command). Best case, when the right one is always kept:

| Pair | Clean | Noisy | Exactly right, clean / noisy | Median (in parallel) |
|---|---|---|---|---|
| Parakeet + base.en, processor (today's pair) | 1.2% | 2.9% | 92.6% / 88.9% | 209 ms |
| **Parakeet + small.en, Vulkan** | **0.9%** | **2.7%** | 94.4% / 92.6% | 222 ms |
| small.en Vulkan + base.en | 1.5% | 3.8% | 90.7% / 85.2% | 180 ms |

What the numbers say:

- The prompt matters most: without the owner's words base.en misses "Argus" in 1 of 4 clips.
- Noise is where base.en falls apart (9.1%); small.en and Parakeet hold up (about 5%).
- large-v3-turbo is the wrong model for commands here: it is multilingual, mishears names ("Omex", "Arguess") and
  is slower. The earlier CLI bench (6.1% / 2.4%) used 6 clips and included the model load; the warm 108-clip run
  replaces it.
- Parakeet's hotwords are worth 2 to 3 points of word errors and 15 points of "Argus" heard.
- The ggml Parakeet v3 build (parakeet-cli.exe) has no server, so it wasn't benchmarked warm.

### Choice

- **Speech server on 8081: whisper small.en q8 on the Vulkan build** (175 ms median, 5.3% noisy). base.en on the
  processor stays as the fallback. The Orpheus voice gate also uses 8081, so its checks get better at names too.
- **Hearing engine: `auto`** (Omnex's code default: Parakeet with hotwords first, the 8081 server as the second
  opinion). This pair is the most accurate at 222 ms. If the owner keeps `whisper` (whisper only), small.en still
  cuts noisy errors from 9.1% to 5.3% at the same speed.
- The wake-phrase hints keep working: whisper gets them as the prompt and Parakeet as the hotwords file (both built
  from the same list in hearing.rs).

### Built

- `src-tauri/src/installs/speech_server.rs`: Omnex's own speech server start uses small.en when a
  `ggml-small.en-q8_0.bin` (or q5_1, or plain) sits beside base.en, else base.en; it now passes `-l en` and up to 8
  threads. Tested in `uses_small_en_beside_base_en_when_it_is_there`.
- `src-tauri/src/voice3/hearing.rs`: the new measurements in the module notes; the status line no longer says
  whisper.cpp can't use an AMD card (a Vulkan build can).
- On this PC: `G:\OmnexWork\tools\start-speech-server.cmd` (small.en, Vulkan, 8081) and
  `G:\OmnexWork\tools\start-speech-server-base.cmd` (base.en, processor, 8081). Nothing was replaced, so no .bak.

## Fix 3: the quick brain

### Test

`brainbench.mjs` (beside `G:\OmnexWork\scratch\bench\aitest.py`, same 10 logic questions and checks, plus 10 voice
questions: slots, follow-ups, monitors, times, intents, common sense). Thinking off everywhere. Speed is a 200-token
answer; first word is the median of 5 spoken-style questions with Argus's voice system prompt, streamed. Orpheus and
the small.en speech server were on the card for every run.

| Model | Runtime | Tokens/s | First word | Logic (10) | Voice questions (10) | Avg answer | Card memory |
|---|---|---|---|---|---|---|---|
| qwen3:1.7b (today) | Ollama | 129.2 | 46 ms | 8 | 5 | 0.24 s | 1.8 GB |
| **Qwen3 4B Q4_K_M** | llama.cpp Vulkan | **66.7** | **102 ms** | **10** | 7 | 0.32 s | 2.9 GB |
| Qwen3.5 4B Q4_K_M (text only) | llama.cpp Vulkan | 60.5 | 179 ms | 10 | 9 | 0.28 s | 2.9 GB |
| qwen3:8b | Ollama | 5.2 | n/a | 9 | n/a | 1.36 s | spills |
| qwen3.5:9b | Ollama | 8.1 | n/a | 9 | n/a | 1.69 s | spills |
| qwen4:35b-a3b (hard model) | Ollama | 14.2 | n/a | 10 | n/a | 2.95 s | partly |

The 8b, 9b and 35b rows are today's aitest.py results (aitest-64gb.jsonl); they miss the 40 tokens a second bar by
far, so they weren't rerun. LM Studio's qwen3.5-4b scored 0/10 there because it thinks first and never answered within
the limit; with thinking really off (llama.cpp `-rea off`) the same model is the smartest small one.

A 4B model only reaches full speed when all of it is in card memory: with the card full it spilled to shared memory
and ran at 5 to 11 tokens a second. `GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM=1` (the switch the Orpheus server already
uses) kept it on the card.

### Choice

- **Quick model: `qwen3:4b`** (10/10 logic, 66.7 tokens/s, first word in 0.10 s, 2.5 GB pull, text only). It meets
  both bars (40 tokens/s or more, first word within 0.6 s) and beats qwen3:1.7b on logic (10 vs 8) and voice questions
  (7 vs 5).
- `qwen3.5:4b` scored higher on voice questions (9/10) but Ollama's copy is 3.3 to 4.0 GB with its vision part, which
  leaves almost no room next to Orpheus and the speech server on an 8 GB card. It is second on the ladder.
- No two-tier setup is needed: the 4B model passes both bars on its own. qwen3:1.7b stays as the automatic fallback.

### Built

- `src/lib/argus/talk/settings.ts`: Talk's quick model default is `qwen3:4b`.
- `src/lib/argus/talk/route.ts`: `QUICK_LADDER` (`qwen3:4b`, `qwen3.5:4b`, `qwen3:1.7b`). When the picked quick model
  isn't in Ollama, the next one that is answers before the slow hard model does, so the new default works today
  (it answers with qwen3:1.7b until qwen3:4b is pulled). Tests: `tests/ui/argusTalk.test.mjs`.
- `src/lib/argus/mind/settings.ts` and the Mind card: Mind's quick model default is `ollama::qwen3:4b`.
- `src-tauri/src/onepress/writes.rs`: the one-press default for the quick brain is `qwen3:4b`.
- `src-tauri/src/onepress/curated.json`: measured strengths for qwen3:4b and qwen3.5:4b, quick rating 6.8 → 7.2.

## Card memory budget (RX 6600, 8 GB, measured dedicated use)

| Part | Card memory |
|---|---|
| Windows desktop and apps (dwm, browsers, web views, Bionic, AMD tools, SignalRGB low-VRAM) | about 1.5 GB |
| Orpheus voice (llama.cpp, Q4_0) | 2.05 to 2.18 GB |
| whisper small.en q8 speech server (Vulkan) | 0.5 to 0.6 GB |
| Quick brain qwen3:4b (4096 context) | about 2.9 GB |
| **Total** | **about 7.0 to 7.2 GB of 8.0** |

Parakeet runs on the processor (about 1 GB of RAM). The hard model (qwen4:35b-a3b) doesn't fit beside these; Ollama
swaps it in for hard questions. Keep LM Studio's models unloaded while Argus runs.

## Settings for this PC (the coordinator applies these)

1. Speech server: stop the base.en server on 8081, then run `G:\OmnexWork\tools\start-speech-server.cmd`.
2. `device.voice.hearingEngine` = `auto`.
3. Get qwen3:4b into Ollama (owner's OK needed): `ollama pull qwen3:4b` (2.5 GB), or with no download
   `ollama create qwen3:4b -f <Modelfile>` with `FROM G:\OmnexWork\models\qwen3-4b\dl\Qwen3-4B-Q4_K_M.gguf`.
4. Then `argus.quickModel` = `qwen3:4b`, `argus.mind.quickModel` = `ollama::qwen3:4b`, and
   `device.voice.localModel` (the voice Thinking slot, now `lmstudio::qwen3.5-4b`, which thinks first) =
   `ollama::qwen3:4b`.

## Not verified

- Real microphone audio from the owner (all clips are synthetic voices).
- How the window's picker does on the two-model check (the table gives the best case).
- Speech latency while Orpheus or the quick brain is busy on the card at the same moment.
- qwen3:4b inside Ollama (the 4B numbers come from llama.cpp's Vulkan server with the same file; Ollama runs the same
  engine).
