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

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <SettingsProvider>
      <App />
    </SettingsProvider>
  </React.StrictMode>,
);

// 5.8.4 (N108): opt-in crash reports for window errors, and the start-up time budget
// (measured when the first screen has drawn).
installWindowCrashHook();
requestAnimationFrame(() => requestAnimationFrame(() => void invoke("perf_ready").catch(() => {})));
