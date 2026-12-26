// Development only (never in a build): lets `npx vite` show Omnex in a plain browser for design work and
// screenshots. Tauri's mock IPC answers settings and events; every other command fails, the same
// way a missing backend would, and the pages show their empty or error states.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

mockWindows("main");
mockIPC((cmd) => {
  if (cmd === "settings_all") return {};
  if (cmd.startsWith("plugin:event|")) return 0;
  if (cmd === "plugin:app|version") return "5.12.0";
  throw new Error(`${cmd}: no backend in the browser preview`);
});
// ?open=appearance opens that Settings group (screenshots).
const open = new URLSearchParams(location.search).get("open");
if (open) localStorage.setItem("omnex.settingsOpen", JSON.stringify([open]));
