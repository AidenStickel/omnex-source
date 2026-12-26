// Companion window: the small eye that shows while the local vision model reads your screen ("what's this?", "help me
// here"; screen awareness, owner's answer 4). The main window sends it on and off around the screenshot; it also
// turns itself off after 60 s in case the "off" never arrives. Nothing is saved.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { SCREEN_EYE_EVENT } from "../lib/companion/screenHelp";
import "./screenEye.css";

export function ScreenEye() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let t = 0;
    const un = listen<{ on: boolean }>(SCREEN_EYE_EVENT, (e) => {
      window.clearTimeout(t);
      const v = !!e.payload?.on;
      setOn(v);
      if (v) t = window.setTimeout(() => setOn(false), 60000);
    });
    return () => {
      window.clearTimeout(t);
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  return on ? (
    <div className="cw-eye" role="status" aria-label="Reading your screen" title="Reading your screen with the local AI (not saved)">
      <svg viewBox="0 0 16 10" width="16" height="10" aria-hidden>
        <path d="M1 5 Q8 -2 15 5 Q8 12 1 5 Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="8" cy="5" r="2" fill="currentColor" />
      </svg>
      Reading screen
    </div>
  ) : null;
}
