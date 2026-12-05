# Omnex full audit for 5.12 (shared spec for every auditor)

The owner asked (2026-12-05): "Next update will be about improving / fixing ALL systems and features and anything else that needs fixing in the omnex app. Go through the entire app and everything and see how many things need fixed/improved."

Omnex is a Tauri 2 desktop app (React + TypeScript in `src/`, Rust in `src-tauri/src/`), with an Android app (`mobile/`, Flutter), a browser extension (`extension/`, MV3) and a self-hosted sync server (`selfhost/`). Version 5.11.1 is published. One owner uses it daily on Windows; a Mac build ships too. Read `ARCHITECTURE.md` for the map.

## Your job

Audit ONLY your area (given in your brief). Find what is broken, risky, incomplete, confusing, slow, or inconsistent. This is a read-only audit: change no file except your own findings file.

## Rules

- Read the code. Trace a suspected bug through its callers before you report it. Cite the lines you read.
- Report things a user or maintainer would care about. No style nits, no "add comments", no speculative rewrites.
- Do not build or run anything heavy: no `cargo`, no `npm run build`, no `tauri`, no `flutter`, no starting the app, no network calls. (The lead runs those.) Small read-only commands (grep, `node -e` on files) are fine.
- Never read or print secrets: `selfhost/CONNECT.txt`, `.env*`, keys, tokens. Never write to `N:\Claude-Auto-Resume`.
- Do not re-report the known items below unless you found something new about them.
- Plain American English. One assertion per sentence.

## Severity

- `critical`: data loss, a security hole someone could use, a crash or hang on a main path, a shipped feature that cannot work.
- `high`: a feature that often fails or does the wrong thing; misleading behavior with real consequences.
- `medium`: an edge-case failure, a confusing flow, a promised feature that is only partly built.
- `low`: polish, cleanup, small inconsistency, dead code.

## Kinds

`bug`, `security`, `data-loss`, `reliability`, `performance`, `ux`, `accessibility`, `incomplete`, `docs`, `cleanup`, `test-gap`.

## Output

Write `docs/audit-5.12/findings/<your-area>.json`:

```json
{
  "area": "<your-area>",
  "coverage": { "read_fully": ["path", "..."], "skimmed": ["path", "..."], "not_read": ["path", "..."] },
  "findings": [
    {
      "id": "<AREA>-01",
      "feature": "<the user-facing feature or system, e.g. 'AI Chat: attachments'>",
      "kind": "bug",
      "severity": "high",
      "title": "<one plain sentence saying what is wrong>",
      "where": ["src-tauri/src/x.rs:123", "src/pages/Y.tsx:45"],
      "evidence": "<what the code does, in 1-3 sentences; quote short snippets>",
      "scenario": "<concrete inputs or state -> the wrong result the owner would see>",
      "fix": "<a specific fix in 1-2 sentences>",
      "effort": "S",
      "confidence": "confirmed"
    }
  ]
}
```

- `effort`: `S` (under an hour), `M` (a few hours), `L` (a day or more).
- `confidence`: `confirmed` (you traced the full path in the code), `likely` (strong evidence, one link not traced), `unverified` (needs a run to be sure).
- Order findings most severe first. Report every real finding; a typical area has 15–40. Do not pad.
- Be honest in `coverage`: list what you did not read.

Then reply to the lead with a short summary only: counts by severity, the five most serious titles, and anything you could not cover. The JSON file is the deliverable.

## Known items (do not re-report)

- Native messaging through a real browser is untested; the extension's `offscreen` permission is unused; `page.read` reads the top frame only; Save page has no project picker.
- Extract "to Excel" writes CSV, Word or Markdown (no .xlsx writer).
- Every Docker/Tailscale action that changes something was never run against a real system; installer fallback URLs are unverified.
- Live sync: endpoints for claude.ai/chatgpt.com were tested against fakes only; a chat imported earlier from an export stays separate from its live-synced copy; auto-followed Code sessions can pile up.
- Per-project skills: plugin skills are not listed for on/off; "connectors off" was never tested with a real connector.
- Phone: coding from the phone alone, sessions on the server PC and the phone notice were never tested on real devices.
- macOS builds are unsigned and untested on a real Mac; the Windows installer has no Authenticode certificate; the update signing key has no password.
- `KNOWN_BUGS.md` exists (read it for your area: report entries that are now wrong or fixed as `docs` findings).
