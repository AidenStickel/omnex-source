// Logo intro shown when the main window opens. Click, Enter, Space or Esc skips.

import { useEffect, useRef } from "react";
import logo from "../assets/omnex-logo.png";
import { playIntroSound } from "../lib/sound";

const DURATION_MS = 2900;

export function Intro({ sound, volume, onDone }: { sound: boolean; volume: number; onDone: () => void }) {
  const done = useRef(false);
  const stopSound = useRef<() => void>(() => {});

  const finish = (skipped: boolean) => {
    if (done.current) return;
    done.current = true;
    if (skipped) stopSound.current();
    onDone();
  };

  useEffect(() => {
    if (sound) stopSound.current = playIntroSound(volume);
    const t = window.setTimeout(() => finish(false), DURATION_MS);
    const key = (e: KeyboardEvent) => {
      if (["Escape", "Enter", " "].includes(e.key)) finish(true);
    };
    window.addEventListener("keydown", key);
    return () => {
      // Unmounted early (e.g. React StrictMode's test remount): silence it.
      if (!done.current) stopSound.current();
      window.clearTimeout(t);
      window.removeEventListener("keydown", key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="intro" role="presentation" onClick={() => finish(true)}>
      <div className="intro-glow" />
      <img className="intro-logo" src={logo} alt="Omnex" draggable={false} />
      <div className="intro-tagline">Every AI. One destination.</div>
      <div className="intro-skip">Click or press Esc to skip</div>
    </div>
  );
}
