# Omnex in Chrome (browser extension, 5.11)

The extension is the hands and eyes of Omnex in your real browser. It works in Chrome, Edge, Brave, Arc, Opera and Vivaldi. Omnex must be open on the same PC. The AI, the safety checks, the approvals and the task engine all run in Omnex. The extension sends page content only to Omnex, over the local connection.

## Install

Omnex installs the extension; there is no store listing.

1. In Omnex, open Browser → Setup → Install. Omnex copies this folder to `<data>/chrome/extension` and shows it in Explorer; the guide there walks through the rest.
2. Turn on **Developer mode** (top right on `chrome://extensions`, left side on `edge://extensions`).
3. Click **Load unpacked** and pick `<data>/chrome/extension`.
4. Pin Omnex in the toolbar. Click it (or press Alt+Shift+O) to open the side panel.

`manifest.json` carries the public key from `pinned-key.json`, so the extension ID is always `kacaoaagbkmjanognjoohlbjebfchnlm`. The native host and the WebSocket server only accept that ID. Each Omnex update refreshes the folder. Omnex writes a build stamp (`omnex-build.txt`, a hash of the files) into the copy, so a changed file refreshes the folder even when the manifest version stays the same. The extension reloads itself when Omnex's `welcome` reports a different `extVersion` or `extBuild`, or when Omnex sends `ext.reload`.

## Connection modes

Both modes carry the same JSON protocol (see `docs/superpowers/specs/2026-12-05-omnex-in-chrome-design.md`).

| Mode | How | Setup |
|---|---|---|
| Native (default) | `chrome.runtime.connectNative("com.omnex.bridge")`; the browser starts `omnex.exe --chrome-host <origin>`, which relays to the running Omnex. | Omnex registers the host for every installed browser (`allowed_origins: chrome-extension://kacaoaagbkmjanognjoohlbjebfchnlm/`). |
| WebSocket | `ws://127.0.0.1:47319/ext`. The first time, get a 6-digit code in Omnex → Browser → Setup and enter it in the panel (Settings → Connection). The extension sends `pair {code}` and keeps the returned token, then sends `auth {token}` on every connect. | Pick WebSocket in the panel's Settings. Omnex checks the `Origin` header is the pinned extension. |

The service worker reconnects with backoff (1 s doubling to 30 s), wakes every 30 s with an alarm, and sends `{"type":"event","method":"ping"}` every 20 s while connected. The panel shows the state, the mode, the Omnex version and the last error.

## What it does

- **For Omnex** (requests Omnex sends): tabs (`tabs.*`, all AI tabs go in one purple "Omnex" tab group), page reading (`page.read`: text plus numbered elements, `data-omnex-id`), actions (`page.act`: click, type, select, enter, scroll, key, hover, check as trusted input through `chrome.debugger`), screenshots, `page.eval`, console and network buffers (500 entries each per tab), `page.focusField` for sign-ins, `history.search`, `tts.speak`, `notify`, and the chat sync (`sync.now`, `sync.status`).
- **Side panel:** Chat (this page, several tabs or no page; Summarize, Ask across tabs, Extract to a file, Translate, Save page, Fill form; Run as task), Tasks (live steps and screenshots; Allow or Deny risky steps; purchase cards with item, total and card last four; sign-in pauses with Continue), Shortcuts (record, edit steps, chain), Schedule (scheduled tasks and page watches with an element picker), Settings (connection, sign-in method, voice, chat sync, blocked sites, browsing memory, page helpers).
- **On pages:** highlights with notes that come back on the next visit, a writing toolbar on selected text, `/` commands in text fields, a Draft reply button in Gmail and Outlook (never sends), fill a form from the Omnex profile, the recorder, translate in place.
- **Chat sync:** reads your own Claude (claude.ai) and ChatGPT (chatgpt.com) conversations inside those sites with your session and sends changed ones to Omnex (`sync.conversations`). Read only.
- **Context menus:** Save page to Omnex, Save selection to Omnex, Summarize this page, Translate this page.
- **Voice:** push-to-talk records in the panel and sends a 16 kHz mono 16-bit WAV to `stt.transcribe`; "talk and hear back" reads replies with `chrome.tts`. If the panel can't ask for the microphone, `mic.html` opens once in a tab.

## Safety built into the extension

- It never types into password, card or one-time-code fields, and refuses to type anything that looks like a card number, whatever the request says. `page.read` marks those fields `sensitive` and never returns their values.
- Fill form skips password and card fields and ignores password or card keys in the profile.
- The recorder masks what you type into sensitive fields and records labelled steps, not coordinates.
- Draft reply fills a draft and never clicks Send.
- The chat sync only sends GET requests to the sites' own endpoints.
- Browsing memory is off by default.
- Page scripts can't reach the extension: content-script requests are limited to a short list (writing help, highlights, form profile, shortcuts, save, memory), and the on-page UI lives in a closed shadow root.

## Files

| Path | What |
|---|---|
| `manifest.json` | Manifest V3; the pinned `key`, permissions, side panel, content scripts. |
| `pinned-key.json` | The extension's public key and ID (kept for Omnex's installer). |
| `sw.js` | Service worker: the request router, panel hub, context menus, recorder state, lifecycle. |
| `lib/connection.js` | Native and WebSocket connection, handshake, pairing, part-frame joining, keepalive. |
| `lib/cdp.js` | `chrome.debugger`: trusted input, keys, screenshots, eval, console and network buffers. |
| `lib/tabs.js` | Tabs, the "Omnex" tab group, waiting for loads. A tab dragged into the group can be used by Code sessions (Omnex does not start a task on it by itself). |
| `lib/page.js` | `page.*` requests; talks to the content script. |
| `lib/state.js` | Chat log, tasks and recorder state the panel shows (kept in `chrome.storage.session`). |
| `lib/store.js` | Local settings and the cached copy of Omnex's settings. |
| `lib/sync.js` | Claude and ChatGPT chat sync driver (timer, pokes, batches of 20). |
| `lib/util.js` | Helpers (card-number check, JPEG size, browser name). |
| `content.js`, `content.css` | Page reading and actions, highlights, writing toolbar, `/` commands, Draft reply, fill form, recorder, picker, translate in place, browsing memory. |
| `sync/common.js`, `sync/claude.js`, `sync/chatgpt.js` | Read-only chat readers that run inside claude.ai and chatgpt.com. |
| `sidepanel.html`, `sidepanel.css`, `sidepanel.js` | The side panel (Carbon Pro look). |
| `mic.html`, `mic.js` | One-time microphone permission page. |
| `icons/`, `fonts/` | Omnex hex logo (16, 32, 48, 128) and Plus Jakarta Sans. |
| `test/` | Fake Omnex, fake chat sites and the Playwright run. |

## Tests

```
npm install --prefix extension/test          (installs ws locally)
node extension/test/run-playwright.mjs       (Edge by default; BROWSER_CHANNEL=chrome, HEADED=1, PLAYWRIGHT_CORE=<path>)
node extension/test/fake-omnex.mjs           (standalone fake Omnex: pair a real browser with code 123456)
```

The run loads the extension, pairs it over WebSocket through the panel, drives every Omnex → extension request against a local test page, checks the panel, the on-page helpers and the chat sync, and writes screenshots and `results.json` to `test/out/`.
