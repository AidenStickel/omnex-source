# Known bugs and limitations

| Area | Issue | Plan |
|---|---|---|
| Chat | Only the mock adapter works. Claude and ChatGPT appear but are disabled. | Release 4.1 |
| Chat | Context sent to a model is the last prompt only, with no history window. | 4.1 context builder |
| Split view | Both panes stream independently, but there is no "send to both" yet. | Feature 43/44, release 4.8 |
| Updates | No release is published on `AidenStickel/Omnex` yet, so manual checks report "No update has been published on GitHub yet". | Run `.scriptselease.ps1` |
| Updates | The signing key has no password. | Add a password before public release |
| Installer | Not code-signed with an Authenticode certificate, so SmartScreen warns on first install. | Before public distribution |
| Legacy | `N:\Claude-Auto-Resume\State\current_task.json` is 113,726,588 bytes; the cause is unknown. | Release 3.1 |
| Dev | In `tauri dev`, Vite hot reload during a stream logs "Couldn't find callback id". The message row is still finalized. | Dev-only, harmless |
