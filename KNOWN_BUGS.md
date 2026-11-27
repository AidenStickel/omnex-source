# Known bugs and limitations

| Area | Issue | Plan |
|---|---|---|
| Chat | Real providers were verified against the documented wire formats and a local fake server only. No live Claude or OpenAI key has been tested from this machine. | Test with real keys |
| Chat | PDF attachments are not supported yet; only text, code and images are. | 4.x |
| Split view | Both panes stream independently, but there is no "send to both" yet. | Feature 43/44, release 4.8 |
| Context | Token counts before sending are estimates (about 4 characters per token). Reported usage comes from the provider. | — |
| Knowledge | Chat context retrieval uses keyword search (FTS). Meaning search is in the Knowledge tab and needs a local Ollama embedding model (`ollama pull nomic-embed-text`). | Use embeddings in context (4.x) |
| Knowledge | The embedding model can only be changed through the `kb.embedModel` setting. | Settings UI |
| Pricing | Only Claude prices are built in. Other cloud models need a price entered in Settings before they count toward the budget. | — |
| Automation | Tasks run one at a time. Priorities, dependencies and schedules arrive in 4.5. | 4.5 |
| Automation | A task with an unknown outcome needs a person to check it, by design. | — |
| Themes | Aurora's frosted glass uses `backdrop-filter`, which costs GPU on low-end laptops. Use "Reduce transparency". | — |
| Updates | The signing key has no password. | Add a password before public release |
| Installer | Not code-signed with an Authenticode certificate, so SmartScreen warns on first install. | Before public distribution |
| Legacy | `N:\Claude-Auto-Resume\State\current_task.json` is 113,726,588 bytes; the cause is unknown. | Release 3.1 |
| Dev | In `tauri dev`, Vite hot reload during a stream logs "Couldn't find callback id". The message row is still finalized. | Dev-only, harmless |
