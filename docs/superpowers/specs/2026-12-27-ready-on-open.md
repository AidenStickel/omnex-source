# Ready on open and Close (2026-12-27)

The owner asked: "When I open Omnex I want everything to start up ready to use." Then: "the opposite for when I
close Omnex: everything that needs Omnex closes, to save usage."

## Answers: open

1. **Ready on open, all of these:**
   - **Voice:** the speech-to-text server and Argus's voice server (the voice lab's Orpheus model on 8094 and the
     gated voice API on 8095).
   - **AI brains warmed up:** Ollama running, with the quick and smart models loaded.
   - **Argus out and camera tracking:** the companion on as Argus, voice control listening, and camera presence,
     gestures and expressions on (unless the camera is forced off).
   - **Sync and lights:** Docker (the self-host sync server), Tailscale, and SignalRGB in low graphics-memory mode.
2. **Start on open, stop the heavy ones on exit.** The close answers below replace "sync keeps running".
3. **Load both models now** (quick and smart): a tiny request per model with a keep-alive.
4. **A JARVIS-style boot checklist:** a short "Systems coming online" panel beside Argus with live rows (Voice,
   Brain, Camera, Sync, Lights: ✓, or ✗ with the reason). Then Argus says "All systems ready, sir." (the
   form-of-address setting). A failure is one short line and never blocks the app.

## Answers: close

1. **Shut down on close:** the AI brains (unload every Ollama model and quit Ollama, and LM Studio), the voice
   servers (speech and Orpheus) and the sync server (Docker Desktop and Tailscale). SignalRGB was not picked, so it
   keeps running.
2. **Also on close:** the camera off at once; the normal wallpaper comes back (the owner's own watcher does this,
   so Omnex leaves it alone); a test copy of Omnex closes too; background jobs pause until the next open (downloads
   pause; builds and scheduled tasks pick up again when Omnex opens).
3. **Something busy** (a download, a build, a song): ask once, "A download is still running. Close anyway?", with
   Close and Keep running. Keep running means Omnex stays open.
4. **The window's X fully quits** and shuts everything down (no hide to the tray).

Rules: stop only what Omnex started, or what the close list names. Docker, Tailscale, Ollama and LM Studio are named,
and each is quit its own way. Every item has its own switch.

## As built

**Where it lives.** Rust: `src-tauri/src/ready/` (`plan.rs` pure rules, `run.rs` the start plan over a `Host`
trait, `mod.rs` the real computer and the commands, `close.rs` quitting). Page: `src/lib/startup/plan.ts` (pure
model), `src/lib/startup/ready.ts` (run time, lazy) and `src/components/startup/StartupCard.tsx` (Settings, Startup,
lazy). The page side loads from `src/lib/camera/boot.ts` about 4 seconds after the window opens, so the start-up
bundle doesn't grow.

**Open.** `ready::start` runs from setup in the background, 1.5 seconds after launch (never in a test copy, which
has its own data folder). Six chains run side by side; each chain runs in order:

| Chain | Steps | Running already means | Time limit |
|---|---|---|---|
| Speech | speech server | port 8081 answers | 40 s |
| Argus's voice | Orpheus model, then the voice API | port 8094, then 8095 | 90 s each |
| Brain | Ollama, then the quick model, then the smart model | Ollama's port answers; the model is in `/api/ps` | 40 s; 300 s per model |
| Docker | Docker Desktop (`docker desktop start`) | `Docker Desktop` or `com.docker.backend` runs | 120 s |
| Tailscale | the Tailscale app | `tailscale-ipn` runs | 30 s |
| Lights | SignalRGB | `SignalRgb` runs | 40 s |

The models wait (at most 2 minutes) until Argus's voice model has finished starting, so the graphics card goes
to Orpheus first: the voice lab found that Orpheus started after the home AI can land on the processor and speak far
too slowly. A step that fails makes the steps after it in the same chain fail with "Waits for ..., which didn't start." A model
that isn't downloaded says so; Omnex never downloads anything to start up. Loaded models get a 15-minute keep-alive,
renewed every 4 minutes while Omnex runs, only for models Omnex loaded and that are still loaded (a model unloaded
for a game isn't loaded again).

After each start Omnex remembers the processes the start made, by id and name: the launcher it spawned, the process
on the item's port, and new processes with the item's names. A process that was there before is never counted as
Omnex's.

**Start commands.** Each start command is a setting on this computer; empty means found automatically:

| Setting | Automatic |
|---|---|
| `device.startup.speechCmd` | `start-speech-server.cmd` in a folder above the installed whisper-cli, else whisper-server with the base.en model on 127.0.0.1:8081 |
| `device.startup.orpheusModelCmd` | the voice lab's `start-orpheus-clone-llama-gpu.cmd` (then the plain one) |
| `device.startup.orpheusApiCmd` | the voice lab's `start-orpheus-clone-api.cmd` |
| `device.startup.ollamaCmd` | `start-ollama-fast.cmd` beside ollama.exe, else `ollama app.exe`, else `ollama serve` |
| `device.startup.lightsCmd` | SignalRGB's launcher with the same low graphics-memory settings as the owner's script |

A command is a full path. A `.cmd` or `.bat` runs through `cmd.exe /d /c` (no extra words, no characters cmd treats
specially), a `.vbs` through `wscript.exe`, a `.ps1` through PowerShell, anything else as the program with its words.
A leading `wscript.exe`, `cmd /c` or `powershell -File` is accepted. Programs start with an argument list and no
console window. The settings are `device.*`, so sync never copies a start command from another computer.

**The checklist.** The page switches on Argus (`companion.on`, `companion.character = hologram`), voice control on the
wake word (`device.voice.enabled`, `device.voice.start = wake`) and camera tracking (`powerPlan.cameraOnWrites`,
skipped when the camera is forced off). It shows the panel `boot` titled "Systems coming online" with one line per
group (`Voice ✓`, `Lights ✗ SignalRGB: SignalRGB isn't installed.`), updated from `omnex://ready`. When every row is
done (or after 4 minutes, with what's left marked "Still starting.") the panel stays 15 seconds and Argus says
"All systems ready, sir." or "Systems ready, sir, except Voice and Lights.", spoken only while Argus is the companion.

**Close.** The main window's X is caught in Rust (`on_window_event`) and the Exit button calls `ready_close`. Rust
asks the page what's busy (`omnex://close-check`: Improve or Build itself running, a song playing) and counts
running or waiting downloads itself; without an answer in 1.2 seconds it uses the downloads alone. When anything is
busy it asks once in a dialog with Close and Keep running. Quitting then sends `omnex://closing` (the page stops the
camera), pauses downloads and remembers them (resumed on the next open), hides the windows and exits. On exit
(`RunEvent::Exit`, every way of quitting) the parts run side by side:

| Switch (`device.shutdown.*`) | What it does |
|---|---|
| `ollama` | unloads every model in `/api/ps`, then ends `ollama app` and `ollama` |
| `lmstudio` | only when LM Studio is open: `lms unload --all`, `lms server stop`, then a polite close of the app |
| `voice` | ends the known server program on each voice port (8081, 8090, 8091, 8092, 8094, 8095); never Omnex itself or an unknown program |
| `docker` | `docker desktop stop --detach` when Docker Desktop runs |
| `tailscale` | `tailscale down` when it's up, remembered in `device.shutdown.tailscaleDowned`, so the next open runs `tailscale up` |
| `testCopy` | another Omnex process (same program name, not the browser extension's relay): a polite close, then at once after 2.5 s |
| `camera`, `jobs` | camera off at once; downloads paused until the next open |
| `quitOnClose`, `askBusy`, `on` | the X quits; the busy question; the master switch |

With a part switched off, only what Omnex itself started for it is stopped (and only the models Omnex loaded are
unloaded). A test copy never shuts down anything.

**Settings, Startup** has every switch (open and close), the five start commands, the live list, "Start everything
now" and "Stop what Omnex started".

**Tests.** Rust: `ready/plan_tests.rs` (defaults, command parsing, automatic commands, running checks, what a start
made, stop-only-ours with reused ids, voice-port targets, the test copy, the busy question) and `ready/run_tests.rs`
(a fake computer: skip what runs, start the rest, remember what started, time-outs that block the next step,
models already loaded or not downloaded, a failed spawn, one run at a time). Page: `tests/ui/startupReady.test.mjs`
and `tests/ui/startupCardScreen.test.mjs`.

**Not verified on the real PC** (the owner's servers were never started or stopped while building): real start
times, whether `ollama app.exe` and SignalRGB's launcher accept being ended, whether a polite close reaches LM
Studio's tray app, the dialog's look, and resuming a download paused at close (resume works for downloads whose
source can continue).
