# How to add an update to the Omnex Updates Guide

The guide (`docs/Omnex_Updates_Guide.pdf`) has one chapter per update, newest first. Add a chapter for **every**
update, including each change the 24/7 autonomous worker makes. Small fixes get a short chapter; that is fine.

## 1. Write the chapter body

Copy a small part as the template, for example `parts/2026-12-28-muted-mic.html`, to `parts/<date>-<slug>.html`.
Keep the 8 `<h3>` sections in this order and with these names:

1. What it is and why
2. What you can do with it
3. How to use it, step by step
4. Every feature and what it does (`table.feat`)
5. Settings and defaults (`table.set`, or say there are none)
6. How to test it
7. Known limits and what is not verified
8. References, then a line with exactly `{REFS}`

End with the quick-reference block (one row per main feature):

```html
<script type="application/json" class="quick">[
["Feature", "How to start it"]
]</script>
```

Rules: start nothing with "BLUF"; American English; short sentences, one assertion each; no "@" characters or
e-mail addresses; no screenshots. Confirm every voice phrase and setting default in the code. Tag `{INF}` for
inferences, `{ASSUME}` for assumptions, `{NT}` for features not tried on real hardware, `{AUTO}` for automated
tests, `{MEAS}` for measured numbers, `{ASK}` / `{NET}` / `{ARGUS}` / `{ON}` as in the front matter.

Cite with `{R:<repo path>}`, `{R:git:<sha>}` or `{R:ext:<key>}` plus `<!-- ref: ext:<key> | IEEE text -->`.
Optional code-file titles: `<!-- title: <repo path> | Title -->`. The build numbers citations IEEE style.

## 2. Add the entry to updates.json

Put the new entry at the **top** of `updates` (newest first):

```json
{
  "id": "2026-12-29-example",
  "date": "2026-12-29",
  "title": "Short title",
  "summary": "One line: what the update lets you do.",
  "part": "2026-12-29-example.html",
  "commits": ["abc1234"],
  "status": "optional; default says built on overhaul, not released"
}
```

When a release ships, set `status` on its entries (for example "Published in 5.13.0 on every platform").
Update `back/95-next.html` when something moves from "waiting on you" to done.

## 3. Check and rebuild

```
node docs/updates-guide/build.mjs --check
PLAYWRIGHT_CORE=C:/Users/Aiden/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core node docs/updates-guide/build.mjs --png G:/OmnexWork/tmp/updates-guide-png
```

`--check` needs no browser and runs no AI: it checks the 8 sections, the quick block, every citation, tag balance,
"@" and "BLUF". The full build prints the page count, the contents and any nearly blank pages. Look at the PNG
pages (kept outside the repo) for overflow. Then commit the part, `updates.json` and the PDF, staging explicit paths.
