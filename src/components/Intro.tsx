// 5.6.7: the official intro (owner's pick: "Constellation + greeting", docs/intro-logo-looks).
// Stars connect into a hexagon, it becomes the glass ring logo with OMNEX beside it, then the user
// is greeted by the name they signed up with. Click, Enter, Space or Esc skips.

import { useEffect, useRef } from "react";
import { playIntroSound } from "../lib/sound";
import { GlassRing } from "./GlassRing";
import { useGreeting } from "../lib/greeting";

const DURATION_MS = 3400;
const HEX = [0, 1, 2, 3, 4, 5].map((k) => {
  const a = (Math.PI / 180) * (60 * k - 90);
  return [50 + 40 * Math.cos(a), 50 + 40 * Math.sin(a)] as const;
});
const STARS = Array.from({ length: 36 }, (_, i) => ({ x: (i * 197) % 100, y: (i * 131) % 100, d: (i % 9) * 0.07, s: 1 + (i % 3) * 0.5 }));

export function Intro({ sound, volume, onDone }: { sound: boolean; volume: number; onDone: () => void }) {
  const done = useRef(false);
  const stopSound = useRef<() => void>(() => {});
  const greeting = useGreeting();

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
    <div className="intro intro2" role="presentation" onClick={() => finish(true)} aria-label="Omnex">
      <div className="intro2-sky" aria-hidden>
        {STARS.map((s, i) => (
          <i key={i} style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s, animationDelay: `${s.d}s` }} />
        ))}
      </div>
      <div className="intro2-stage">
        <svg className="intro2-constellation" viewBox="0 0 100 100" aria-hidden>
          <path className="intro2-edge" d={`M${HEX.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" L")}Z`} />
          {HEX.map(([x, y], i) => (
            <g key={i}>
              <line className="intro2-spoke" x1="50" y1="50" x2={x} y2={y} />
              <circle className="intro2-star" cx={x} cy={y} r="1.8" style={{ animationDelay: `${0.05 + i * 0.07}s` }} />
            </g>
          ))}
        </svg>
        <div className="intro2-brand">
          <GlassRing size={150} className="intro2-logo" title="Omnex" />
          <div className="intro2-word">OMNEX</div>
        </div>
      </div>
      <div className="intro2-hello">
        <div className="intro2-greet">{greeting}</div>
        <div className="intro2-ready">Omnex is ready</div>
      </div>
      <div className="intro-skip">Click or press Esc to skip</div>
    </div>
  );
}
