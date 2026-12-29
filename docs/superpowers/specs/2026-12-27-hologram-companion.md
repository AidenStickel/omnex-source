# Argus: the holographic companion (2026-12-27)

A second desktop companion next to CRT Bot: a calm, serious holographic assistant. It is an original design with
no film names, logos or likeness. The owner named it **Argus**. Its voice is the Orpheus character voice **Atlas**
(`char:atlas`, British RP male) on the gated speech server `http://127.0.0.1:8095`. The look comes from the
owner's two picks. The idle look is the "Pulse Core" rings. The speaking look is the glowing multi-strand
"wave ring". The motion was ported from the picked canvas demo (`G:\OmnexWork\hologram\demo\holo.js`).

## Owner decisions

1. **One companion that morphs.** The Pulse Core rings show while it is idle, listening or thinking: an outer
   tick ring, a thin circle, 4 big segmented arcs, an inner circle, 72 radial bars, a dashed ring, an inner ring
   and a glowing core. They unfold into the wave ring while it speaks and fold back after.
2. **Idle is "Busy HUD".** The rings rotate, data blips orbit on the thin circle and an arc sweeps the inner
   circle.
3. **Listening does both.** The rings tighten to about 0.92 and turn teal. Inward ripples follow the owner's
   mic loudness, and the radial bars follow the mic level.
4. **Speaking is "Visualizer + emphasis".** The wave ring's peaks follow the voice's frequency bands. Stressed
   syllables give a bright core flash and a small scale pop. A syllable counts as stressed when its level is
   above 1.45 times the running average and above 0.08, at most once every 190 ms.
5. **Thinking is "Radar sweep".** A bright arc sweeps the big arc ring with a fading tail and a faint radius
   line.
6. **Colors per state.** Idle is cyan [47,230,255]. Speaking is cyan-white [200,250,255]. Listening is teal
   [47,214,184]. Thinking is [60,205,255]. Errors are amber [255,176,46]. Colors ease from one state to the next.
7. **Voice tones change speed and intensity only.** The tones are calm, neutral, excited and apologetic; the
   values come from the demo's MOODS table.
8. **Wake and sleep use a boot-up sequence.** The layers draw themselves in one by one, the core ignites and a
   small pulse follows. Sleep reverses it.
9. **Dragging.** It tilts toward the drag direction and leaves a faint light trail. A shockwave ripple plays
   when it is dropped.
10. **Size and weight.** The size can be set from 120 to 400 px; the default is 400 px. It runs about 60 fps
    while visible and stays light on CPU and GPU. The window is transparent. A thin dark-navy edge under every
    cyan line keeps it readable on dark and light wallpapers.

Later decisions (same day):

- **Name:** Argus. It is also its wake word ("Hey Argus"), in the same way CRT Bot's name works.
- **Voice:** `char:atlas` on the gated server. While Argus is the companion, Omnex speaks in that voice.
  Switching back to CRT Bot, or turning the companion off, restores the voice from before. The owner can change
  this voice in the Character card ("Its voice"). An empty value keeps the Voice page's voice.

## As built

**Pure modules.** These have no DOM and are tested in `tests/ui/companionHolo.test.mjs`.

- `src/lib/companion/holo/id.ts` holds the identity: `HOLO_ID = "hologram"`, `HOLO_NAME = "Argus"`, its wake
  names, neon color, voice and server URL. It also holds the size limits (120 to 400 px, default 400), the
  canvas padding (×1.3, which leaves room for the ripple and trail) and `holoHit`. The hit test is a point inside
  the outer circle. While asleep, only the small dot counts. `HOLO_SKIP_OPS` lists the sprite-play orders Argus
  ignores.
- `holo/model.ts` holds the animation state (`HoloModel.step`). Every ease is frame-rate independent. It also
  has `holoState`, which maps a voice payload to a look in this order: speaking, then error, listening, thinking,
  idle. It has `holoMood` (an explicit tone wins; with no tone, an apology in the reply reads as apologetic), plus
  `isOnset`, `expandBands`, `pseudoBands` and `voiceLevel`.
- `holo/draw.ts` paints one frame on a 2D canvas. Every line is drawn as a dark edge, then a soft glow, then a
  bright line. Composition is source-over only, so the result reads on any wallpaper. Line widths scale with the
  size.
- `holo/move.ts` keeps it on screen and glides it to a spot that a voice command picked ("come here", "go to the
  corner", reset).
- `holo/voiceSwap.ts` decides the voice switch and restore. The voice from before is kept in the
  `device.companion.voiceBefore` setting, which sync never copies to another computer. If the owner picks another
  voice on the Voice page while Argus is out, their pick stays.

**Frequency bands.**

- `src/lib/voice/v3/bands.ts` runs a radix-2 FFT over a Hann-windowed 30 ms step and sums it into 12 log-spaced
  bands from 90 Hz to 5.2 kHz.
- `speechMeter.ts` now keeps the reply's samples. For a WAV reply it decodes them once. Streamed replies are
  fed chunk by chunk through `meterFeed` from `speaker.ts stream()`, so streamed replies also have a level now.
  It also keeps the line's tone through `meterTone`, which `controller.speak` sets.
- `speechBands.ts` computes the bands only for the step being shown and caches them. It is loaded only by the
  companion bridge, which keeps the FFT out of the start-up bundle.
- `VoicePayload` gains `speakBands: number[]` (12 values) and `speakTone: string`. The bridge sends about 30
  updates per second while speaking.
- The system voice sends `[]`. Argus then makes bands from the word pulses' level.
- A voice that gives no loudness at all, such as an MP3 cloud voice, gets syllable-shaped bands.

**Companion window.**

- `src/companion/holoDrive.ts` is the runtime glue for Argus. It handles the window size and hit test, dragging
  (tilt, trail, drop ripple, no throw), a click (wakes it, else it listens), the glide, and the brain (sleep and
  wake only).
- It skips walking, physics, toys, desk play, sprite moods, random tricks, music moves and sprite chirps.
  Cards, signs, lyrics, the file drop and the screen reactions stay.
- `src/companion/holoRt.ts` is a lazy chunk. It maps the payload to model inputs and paints at about 60 fps
  while awake, and about 8 fps while asleep and settled.
- `runtime.ts` only gained small hooks. To stay under the 8,000-token limit, its cue timing, sprite masking and
  landing helpers moved to `rtBits.ts`.
- The right-click menu for Argus has Talk, Hide, Sleep and Settings. The bubble and the chat page are cyan.

**Companion page.**

- The Character card has an animated Argus tile, and Size and "Its voice" rows.
- The Live Stage becomes `HoloPreview`, with state buttons, a tone selector, a size slider and a light-wallpaper
  check.
- The chat column shows a small Argus.

**Voice.**

- "Switch the companion to Argus", "become Argus" and "turn into the hologram" switch to Argus; "become CRT Bot"
  switches back.
- Commands accept "Argus …" as the name prefix, for example "Argus, come here".
- "Bigger" and "smaller" step through 120, 160, 200, 250, 300, 350 and 400 px.

**To switch:** open the Companion page, then in the Character card pick **Argus**. This saves the setting
`companion.character = "hologram"`. You can also say "switch the companion to Argus".

**Not verified on real hardware.** The look on the real transparent desktop window, the speed on the 8 GB card
and whether the bands look right with the real Atlas voice have not been checked.
