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

/** Companion: the desktop companion window and its art check page, each its own lazy chunk. */
const CompanionWindow = React.lazy(() => import("./companion/CompanionWindow").then((m) => ({ default: m.CompanionWindow })));
const CompanionLab = React.lazy(() => import("./companion/CompanionLab").then((m) => ({ default: m.CompanionLab })));
/** Argus's full HUD over every monitor (argus_talk/hud.rs), its own lazy chunk. */
const HudWindow = React.lazy(() => import("./components/argus/hud/HudWindow").then((m) => ({ default: m.HudWindow })));
/** Autonomy: the floating "Automation" widget (auto/widget.rs), its own lazy chunk. */
const AutoWidget = React.lazy(() => import("./components/auto/AutoWidget"));

// 5.9: the quick-entry box is its own small window (quick.rs).
const WIN = new URLSearchParams(window.location.search).get("window");
const QUICK = WIN === "quick";

const start = () => ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <SettingsProvider>
      {QUICK ? <QuickEntry /> : WIN === "popover" ? <TrayPopover /> : WIN === "wallboard" ? <Wallboard /> : WIN === "companion" || WIN === "companion-lab" || WIN === "hud" || WIN === "autowidget" ? <React.Suspense fallback={null}>{WIN === "companion" ? <CompanionWindow /> : WIN === "hud" ? <HudWindow /> : WIN === "autowidget" ? <AutoWidget /> : <CompanionLab />}</React.Suspense> : <App />}
    </SettingsProvider>
  </React.StrictMode>,
);
// Development only: a plain browser (npx vite) gets a stand-in for the Tauri backend first (devPreview.ts).
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) void import("./devPreview").then(start);
else start();

// 5.8.4 (N108): opt-in crash reports for window errors, and the start-up time budget
// (measured when the first screen has drawn).
installWindowCrashHook();
requestAnimationFrame(() => requestAnimationFrame(() => void invoke("perf_ready").catch(() => {})));
