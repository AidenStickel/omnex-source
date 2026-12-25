// The Brain card on Local AI Center. Small on purpose: the panel loads only when opened (N202).
// Anything can open it with openBrain() from lib/brain.ts (the Voice page links here).
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { OPEN_BRAIN, takeOpenRequest } from "../../lib/brain";

const BrainPanel = lazy(() => import("./BrainPanel"));

export default function BrainCard() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const go = () => {
      takeOpenRequest();
      setOpen(true);
      window.setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    };
    if (takeOpenRequest()) go();
    window.addEventListener(OPEN_BRAIN, go);
    return () => window.removeEventListener(OPEN_BRAIN, go);
  }, []);
  return (
    <section className="card" ref={ref} id="brain">
      <div className="row">
        <div className="grow">
          <h2>Brain</h2>
          <p className="muted small">What Omnex has learned (memory, voice commands and fixes, how it behaves, proven skills), kept apart from any one model. A new model gets all of it, and is tested before you switch.</p>
        </div>
        <button className="btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Close" : "Open Brain"}</button>
      </div>
      {open && <Suspense fallback={<p className="muted small">Loading the brain…</p>}><BrainPanel /></Suspense>}
    </section>
  );
}
