// Gestures hub practice (owner: both). Free practice: the camera watches and every gesture lights up as it is seen,
// with how sure it was. Guided drill: pick a gesture, do it 5 times; each try gets a score or a tip (closer,
// slower, more light…), and the round repeats until it is reliable. Nothing runs while you practice (Try-it mode);
// drill results count toward the reliability badges.
import { useEffect, useMemo, useRef, useState } from "react";
import type { GDef } from "../../../lib/camera/gestureList";
import { hubCatalog } from "../../../lib/camera/hub/guide";
import { drillScore, drillSeen, drillTimeout, eventId, mainTip, practiceConf, startDrill, TRY_MS, type Drill, type Scene } from "../../../lib/camera/hub/drill";
import { recordPractice } from "../../../lib/camera/hub/recorder";
import type { Hub } from "./useHub";

type Mode = "" | "free" | "drill";
interface Lit {
  conf: number;
  at: number;
}

/** What the camera sees now, for a missed try's tip. */
async function sceneNow(id: string): Promise<Scene> {
  const l = (await import("../../../lib/camera/loop")).liveView();
  const face = id.startsWith("expr:") || id.startsWith("head:");
  const body = id.startsWith("pose:");
  let path = 0;
  for (let i = 1; i < l.trail.length; i++) path += Math.hypot(l.trail[i].x - l.trail[i - 1].x, l.trail[i].y - l.trail[i - 1].y);
  return { seen: face ? !!l.faceBox : body ? !!l.body : !!l.hand, light: l.scene?.light, distance: l.scene?.distance, speed: path };
}

export function HubPractice(props: { hub: Hub; on: boolean; onCameraOn: () => void; target: string }) {
  const defs = useMemo(() => hubCatalog(props.hub.customs), [props.hub.customs]);
  const label = (id: string) => defs.find((d) => d.id === id)?.label ?? id;
  const [mode, setMode] = useState<Mode>(props.target ? "drill" : "");
  const [lit, setLit] = useState<Record<string, Lit>>({});
  // Opened for one gesture ("practice thumbs up", a row's Practice it): its drill starts at once.
  const [drill, setDrill] = useState<Drill | null>(() => (props.target ? startDrill(props.target, Date.now()) : null));
  const [now, setNow] = useState(Date.now());
  const drillRef = useRef<Drill | null>(null);
  drillRef.current = drill;
  const [target, setPick] = useState(props.target || "thumbsUp");

  // Watching: Try-it mode (nothing runs) and the loop's hands, face and body for practice.
  useEffect(() => {
    if (!mode || !props.on) return;
    let alive = true;
    const uns: (() => void)[] = [];
    void (async () => {
      const [run, cam, loop] = await Promise.all([import("../../../lib/camera/gestureRun"), import("../../../lib/camera/camEvents"), import("../../../lib/camera/loop")]);
      if (!alive) return;
      run.setTryIt(true);
      uns.push(() => run.setTryIt(false));
      void loop.want("try", true);
      void loop.want("practice", true);
      uns.push(() => void loop.want("try", false), () => void loop.want("practice", false));
      uns.push(
        cam.onCam((ev) => {
          const id = eventId(ev.kind, ev.id);
          if (!id) return;
          const conf = practiceConf(ev.kind, ev.level, loop.liveView());
          setLit((m) => ({ ...m, [id]: { conf, at: Date.now() } }));
          const d = drillRef.current;
          if (d && !d.done) {
            const next = drillSeen(d, id, conf, Date.now(), label);
            if (next !== d) recordPractice(d.target, next.tries[next.tries.length - 1].ok);
            setDrill(next);
          }
        }),
      );
    })();
    return () => {
      alive = false;
      uns.forEach((f) => f());
    };
  }, [mode, props.on]);
  // The clock: lights fade, a try runs out of time.
  useEffect(() => {
    if (!mode) return;
    const t = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      const d = drillRef.current;
      if (d && !d.done && n - d.tryAt >= TRY_MS) {
        void sceneNow(d.target).then((sc) => {
          const cur = drillRef.current;
          if (!cur || cur.done) return;
          const next = drillTimeout(cur, Date.now(), sc, d.target.startsWith("expr:") || d.target.startsWith("head:"));
          if (next !== cur) {
            recordPractice(cur.target, false);
            setDrill(next);
          }
        });
      }
    }, 250);
    return () => window.clearInterval(t);
  }, [mode]);

  const begin = (id: string) => {
    setMode("drill");
    setDrill(startDrill(id, Date.now()));
  };

  if (!props.on)
    return (
      <div className="cam-row">
        <span className="cam-muted">Practice needs the camera.</span>
        <button className="btn" onClick={props.onCameraOn}>Turn camera on</button>
      </div>
    );
  const sc = drill ? drillScore(drill) : null;
  const left = drill && !drill.done ? Math.max(0, Math.ceil((TRY_MS - (now - drill.tryAt)) / 1000)) : 0;
  const chip = (d: GDef) => {
    const l = lit[d.id];
    const hot = l && now - l.at < 2500;
    return (
      <span key={d.id} className={"hub-chip" + (hot ? " hot" : "")} aria-label={d.label}>
        {d.label}
        {hot ? ` ${Math.round(l.conf * 100)}%` : ""}
      </span>
    );
  };
  return (
    <div className="hub-practice">
      <div className="cam-row">
        <button className={"btn" + (mode === "free" ? " btn-primary" : "")} aria-pressed={mode === "free"} onClick={() => (setMode(mode === "free" ? "" : "free"), setDrill(null))}>
          {mode === "free" ? "Stop free practice" : "Free practice"}
        </button>
        <select className="cam-sel" value={target} onChange={(e) => setPick(e.target.value)} aria-label="Gesture to drill">
          {defs.map((d) => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </select>
        <button className={"btn" + (mode === "drill" ? " btn-primary" : "")} onClick={() => begin(target)}>
          {mode === "drill" ? "Start over" : "Drill it 5 times"}
        </button>
        {mode && <button className="link-btn" onClick={() => (setMode(""), setDrill(null))}>Stop</button>}
      </div>
      <p className="cam-muted" role="status">
        {mode === "free"
          ? "Do any gesture: it lights up with how sure the camera was. Nothing runs while you practice."
          : mode === "drill" && drill && sc
            ? `${label(drill.target)}: ${sc.line}${!drill.done ? ` (${left} s)` : ""}`
            : "Free practice lights up every gesture the camera sees. A drill asks for one gesture 5 times and scores each try."}
      </p>
      {mode === "drill" && drill && (
        <>
          <ol className="hub-tries" aria-label="Tries">
            {Array.from({ length: drill.n }, (_, i) => {
              const t = drill.tries[i];
              return (
                <li key={i} className={t ? (t.ok ? "ok" : "miss") : i === drill.tries.length ? "now" : ""}>
                  {t ? (t.ok ? `✓ ${Math.round(t.conf * 100)}%` : "✗") : i === drill.tries.length ? "…" : ""}
                  {t && <small>{t.tip}</small>}
                </li>
              );
            })}
          </ol>
          {drill.done && sc && (
            <div className="cam-row">
              <b>{sc.reliable ? "Reliable!" : "Not there yet."}</b>
              {!sc.reliable && mainTip(drill) && <span className="cam-muted">{mainTip(drill)}</span>}
              <button className="btn btn-sm" onClick={() => begin(drill.target)}>{sc.reliable ? "Do another round" : "Go again"}</button>
            </div>
          )}
        </>
      )}
      {mode === "free" && <div className="hub-chips">{defs.filter((d) => props.hub.cfg.items[d.id]?.hidden !== true).map(chip)}</div>}
    </div>
  );
}
