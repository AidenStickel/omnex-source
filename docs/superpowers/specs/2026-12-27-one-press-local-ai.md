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
