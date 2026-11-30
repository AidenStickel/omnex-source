# README brag videos (5.6.7)

Three videos for the public README, all ending on the glass ring + OMNEX:

| Video | Public file | Length |
|---|---|---|
| launch | `media/omnex-launch-567.mp4` + `omnex-launch-preview.webp` | 31.5 s |
| tour | `media/omnex-features-567.mp4` + `omnex-features-preview.webp` | 44 s |
| mobile | `media/omnex-mobile-567.mp4` + `omnex-mobile-preview.webp` | 29 s |

- `videos.cjs`: scene lists (120 BPM, every cut on a beat). `engine.html`: draws a frame as a pure function of time. `music.cjs`: soundtrack on the same grid. `render.cjs <launch|tour|mobile> <stills|full>`.
- Put the screens in `assets/app/*.png` (Aurora level 2 mock captures at 1440×900 ×1.5, profile name "Alex") and `assets/phone/*.png` (from `docs/mobile-2.0`, rendered by `mobile/test/preview`), then run from a copy of this folder.
- Previews: `ffmpeg -i X.mp4 -vf "fps=12,scale=800:-1:flags=lanczos" -c:v libwebp_anim -q:v 70 -loop 0 X-preview.webp` (about 3 MB each; GIFs were over 20 MB).
- The transparent logo intro is `../render-alpha.cjs` (`omnex-intro-dark.webp` / `-light.webp`, plays once).
