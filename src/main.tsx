import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { SettingsProvider } from "./lib/settings";
import "./styles.css";
import "./themes.css";
import "./layouts.css";
import "./notify.css";
import "./usage.css";
import "./notes.css";
import "./motion.css";
import { invoke } from "@tauri-apps/api/core";
import { installWindowCrashHook } from "./components/Reliability";
import { QuickEntry } from "./components/QuickEntry";
import { TrayPopover, Wallboard } from "./components/Windows59";

// 5.9: the quick-entry box is its own small window (quick.rs).
const WIN = new URLSearchParams(window.location.search).get("window");
const QUICK = WIN === "quick";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <SettingsProvider>
      {QUICK ? <QuickEntry /> : WIN === "popover" ? <TrayPopover /> : WIN === "wallboard" ? <Wallboard /> : <App />}
    </SettingsProvider>
  </React.StrictMode>,
);

// 5.8.4 (N108): opt-in crash reports for window errors, and the start-up time budget
// (measured when the first screen has drawn).
installWindowCrashHook();
requestAnimationFrame(() => requestAnimationFrame(() => void invoke("perf_ready").catch(() => {})));
