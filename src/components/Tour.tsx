// 5.6: the feature tutorial overlay. Opens on its own for new installs and
// from the ? button (or F1) anytime. Each step can switch page and spotlight
// one element; "Skip tutorial" ends it at any point.
import { useEffect, useLayoutEffect, useState } from "react";
import { NAVIGATE } from "../lib/api";
import { tourFor, type TourStep } from "../lib/tour";

export const OPEN_TOUR = "omnex:open-tour";
/** 5.8 (N125): opens the guided tour of what's new in this version. */
export const OPEN_WHATS_NEW_TOUR = "omnex:open-whats-new-tour";

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function Tour(props: { advanced: boolean; onClose: (finished: boolean) => void; steps?: TourStep[]; label?: string }) {
  const steps = (props.steps ?? tourFor(props.advanced)).filter((s) => props.advanced || !s.advanced);
  const label = props.label ?? "Feature tutorial";
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = steps[i];

  // Switch page for the step, then find its element once the page has drawn.
  useEffect(() => {
    if (step.page) window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: step.page }));
  }, [step]);
  useLayoutEffect(() => {
    let tries = 0;
    let timer = 0;
    const find = () => {
      const el = step.target ? (document.querySelector(step.target) as HTMLElement | null) : null;
      if (el && el.offsetParent !== null) {
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        const r = el.getBoundingClientRect();
        setRect({ top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 });
      } else if (tries++ < 10) {
        timer = window.setTimeout(find, 80);
      } else {
        setRect(null);
      }
    };
    setRect(null);
    find();
    const onResize = () => find();
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, [step]);

  const next = () => (i < steps.length - 1 ? setI(i + 1) : props.onClose(true));
  const back = () => setI(Math.max(0, i - 1));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // 5.12: Enter on a focused button (Skip, Back) runs that button, not Next.
      const onButton = (e.target as HTMLElement | null)?.closest?.("button, a, input, textarea, select");
      if (e.key === "Escape") props.onClose(false);
      else if (e.key === "ArrowRight" || (e.key === "Enter" && !onButton)) next();
      else if (e.key === "ArrowLeft") back();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  // Card beside the highlighted element when there's room, else centered.
  const cardW = 380;
  let cardStyle: React.CSSProperties = { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  if (rect) {
    const vw = window.innerWidth,
      vh = window.innerHeight;
    const right = rect.left + rect.width + 16;
    const left = right + cardW < vw ? right : Math.max(16, rect.left - cardW - 16);
    const top = Math.min(Math.max(16, rect.top), vh - 260);
    cardStyle = { left, top };
  }
  const pct = Math.round(((i + 1) / steps.length) * 100);

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label={label}>
      {rect ? <div className="tour-spot" style={rect} /> : <div className="tour-dim" />}
      <div className="tour-card" style={{ ...cardStyle, width: cardW }}>
        <div className="tour-progress" aria-hidden>
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="muted small">
          Step {i + 1} of {steps.length}
        </div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={() => props.onClose(false)}>
            {props.steps ? "Close tour" : "Skip tutorial"}
          </button>
          <span className="grow" />
          {i > 0 && (
            <button className="btn btn-sm" onClick={back}>
              Back
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={next} autoFocus>
            {i === steps.length - 1 ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The ? button: restarts the tutorial. */
export function TourButton(props: { compact?: boolean }) {
  return (
    <button
      className={"nav-item tour-btn" + (props.compact ? " compact" : "")}
      aria-label="Feature tutorial"
      title="Feature tutorial: a tour of every feature (F1)"
      onClick={() => window.dispatchEvent(new Event(OPEN_TOUR))}
    >
      <span className="nav-icon" aria-hidden>
        ?
      </span>
      {!props.compact && <span>Tutorial</span>}
    </button>
  );
}
