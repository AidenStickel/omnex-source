// Camera page → Settings → Tracking (Camera Part 4): hand tracking speed, the air pen, smoothing, the hand-sign model
// and the debug overlay; the auto-improver (what it learns from, when it retunes, the AI helper, storage); the
// Tracking health panel (checks a second, confidence, examples learned per part, accuracy trend); calibrate, retune
// now, reset per part or everything (asks first), export and import the learned profile. Finer knobs are in Tune
// everything → Camera tracking.
import { useEffect, useRef, useState } from "react";
import { askYes } from "../../lib/ask";
import { KEEP_LABEL, RETUNE_LABEL, type Keep, type Retune } from "../../lib/camera/track/trackSettings";
import { PART_LABEL, PARTS, type Part, type TrackProfile } from "../../lib/camera/track/profile";
import { Check, errText, Panel, Row, Seg } from "./CamParts";
import { useTrack } from "./useTrack";
import { ImprovePanel } from "./ImprovePanel";
import { SetupsPanel } from "./SetupsPanel";

const learnMod = () => import("../../lib/camera/track/learn");
const pct = (v: number) => (v < 0 ? "–" : `${Math.round(v * 100)}%`);
const day = (t: number) => (t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "never");

interface Health {
  checks: number;
  conf: number;
  prof: TrackProfile | null;
  frames: { waiting: number; kept: number };
}

export function TrackingPanel() {
  const { t, set } = useTrack();
  const [h, setH] = useState<Health>({ checks: 0, conf: 0, prof: null, frames: { waiting: 0, kept: 0 } });
  const [msg, setMsg] = useState("");
  const [part, setPart] = useState<Part | "all">("all");
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    let un: (() => void) | null = null;
    const read = async () => {
      const m = await learnMod();
      const hn = m.healthNow();
      const frames = await (await import("../../lib/camera/track/aiHelp")).frameCounts().catch(() => ({ waiting: 0, kept: 0 }));
      if (alive) setH({ checks: hn.checks, conf: hn.conf, prof: m.profile(), frames });
    };
    void learnMod().then((m) => {
      if (alive) un = m.onTrack(() => void read());
    });
    void read();
    const iv = window.setInterval(() => void read(), 2000);
    return () => {
      alive = false;
      un?.();
      window.clearInterval(iv);
    };
  }, []);

  const run = async (what: string, f: () => Promise<string>) => {
    setMsg(`${what}…`);
    try {
      setMsg(await f());
    } catch (e) {
      setMsg(errText(e));
    }
  };
  const calibrate = () => run("Starting", async () => (await (await import("../../lib/camera/games/host")).startGame("calibrate")) || "Show CRT Bot your hand: the steps are on the game card.");
  const retuneNow = () =>
    run("Retuning", async () => {
      const r = await (await learnMod()).retuneNow();
      return r ? `Retuned. Signs ${pct(r.signs.before)} → ${pct(r.signs.after)}, counts ${pct(r.counts.before)} → ${pct(r.counts.after)}, drawings ${pct(r.strokes.before)} → ${pct(r.strokes.after)}${r.strokes.dropped ? ` (${r.strokes.dropped} confusing drawing${r.strokes.dropped > 1 ? "s" : ""} dropped)` : ""}.` : "Already retuning.";
    });
  const reset = async () => {
    const what = part === "all" ? "everything it learned (examples, tuned values, calibration, kept frames)" : PART_LABEL[part].toLowerCase();
    if (!(await askYes(`Forget ${what}? This can't be undone.`))) return;
    const m = await learnMod();
    m.resetLearned(part);
    if (part === "all") await (await import("../../lib/camera/track/aiHelp")).dropAllFrames();
    setMsg(part === "all" ? "Forgot everything. It starts fresh (and will ask to calibrate again)." : `Forgot ${PART_LABEL[part].toLowerCase()}.`);
  };
  const exportIt = () =>
    run("Exporting", async () => {
      const { saveBytes } = await import("../../lib/camera/frame");
      const d = new Date();
      const name = `Omnex tracking profile ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
      const path = await saveBytes(name, new TextEncoder().encode((await learnMod()).exportText()));
      return `Saved ${path}`;
    });
  const importIt = async (f: File | undefined) => {
    if (!f) return;
    const { importProfile } = await import("../../lib/camera/track/profile");
    const text = await f.text();
    const r = importProfile(text);
    if (!r.ok) return setMsg(r.error);
    if (!(await askYes("Replace what the tracker learned with this file?"))) return;
    (await learnMod()).useImported(r.profile, (JSON.parse(text) as { smart?: unknown }).smart);
    setMsg(`Imported: ${r.profile.signs.length} sign, ${r.profile.counts.length} count and ${r.profile.strokes.length} drawing examples.`);
  };

  const p = h.prof;
  const hist = p?.history.slice(-6) ?? [];
  return (
    <>
      <Panel title="Tracking" right="hands, signs and air drawing">
        <Row label="Tracking speed" sub={t.rate ? `${t.rate} checks a second in hand games and drawing` : "Auto: as fast as this PC manages, up to 30 a second. Voice still wins while you talk."}>
          <input type="range" min={0} max={30} step={1} value={t.rate} onChange={(e) => set("rate", Number(e.target.value))} aria-label="Tracking speed" />
        </Row>
        <Row label="Air pen down" sub="Hysteresis keeps strokes from breaking">
          <Seg label="Air pen down" value={t.pen} onChange={(v) => set("pen", v)} options={[["point", "Index finger up"], ["pinch", "Pinch"]]} />
        </Row>
        <Row label="Smoothing" sub={t.minCutoff < 1 ? "Very steady, a little lag" : t.minCutoff > 2.5 ? "Quick, a little jitter" : "Balanced"}>
          <input type="range" min={0.3} max={4} step={0.1} value={t.minCutoff} onChange={(e) => set("minCutoff", Number(e.target.value))} aria-label="Smoothing" />
        </Row>
        <Row label="Fast-move response" sub="Higher = less lag when your hand moves fast">
          <input type="range" min={0} max={3} step={0.1} value={t.beta} onChange={(e) => set("beta", Number(e.target.value))} aria-label="Fast-move response" />
        </Row>
        <Row label="Fill short gaps" sub={`A hand lost for up to ${t.gapMs} ms keeps going`}>
          <input type="range" min={0} max={300} step={10} value={t.gapMs} onChange={(e) => set("gapMs", Number(e.target.value))} aria-label="Fill short gaps" />
        </Row>
        <Row label="A drawing ends after" sub={`${(t.doneMs / 1000).toFixed(1)} s with the pen up`}>
          <input type="range" min={500} max={2000} step={100} value={t.doneMs} onChange={(e) => set("doneMs", Number(e.target.value))} aria-label="A drawing ends after" />
        </Row>
        <Row label="Sign decisions over" sub={`${t.voteMs} ms of pictures vote (longer = steadier, slower)`}>
          <input type="range" min={150} max={600} step={10} value={t.voteMs} onChange={(e) => set("voteMs", Number(e.target.value))} aria-label="Sign decisions over" />
        </Row>
        <Check on={t.signModel} label="Use the hand-sign model in hand games (8.4 MB download, once)" onChange={(v) => set("signModel", v)} />
        <Check on={t.debug} label="Live debug overlay on the preview (skeleton, fingertip trail, sign and score)" onChange={(v) => set("debug", v)} />
        <div className="cam-row">
          <button className="btn btn-primary" onClick={() => void calibrate()}>Hands quick start (calibrate)</button>
          <span className="cam-muted">{p?.calibrated ? `Calibrated ${day(p.calibrated)}` : p?.calibSkipped ? "Skipped" : "Not yet: it runs the first time you play a hand game"}</span>
        </div>
      </Panel>
      <Panel title="Auto-improver" right="local, never synced">
        <Check on={t.learn} label="Make the tracker smarter from what it sees" onChange={(v) => set("learn", v)} />
        {t.learn && (
          <>
            <p className="cam-muted">Learns from:</p>
            <Check on={t.fromGames} label="Confirmed game answers and corrections" onChange={(v) => set("fromGames", v)} />
            <Check on={t.fromCalib} label="Calibration" onChange={(v) => set("fromCalib", v)} />
            <Check on={t.fromSigns} label="Everyday signs that clearly worked" onChange={(v) => set("fromSigns", v)} />
            <Check on={t.fromFace} label="Expression and pose corrections (“no, I'm not sad”)" onChange={(v) => set("fromFace", v)} />
            <Row label="Retune">
              <Seg label="When it retunes" value={t.retune} onChange={(v) => set("retune", v as Retune)} options={(Object.keys(RETUNE_LABEL) as Retune[]).map((k) => [k, RETUNE_LABEL[k]])} />
            </Row>
            <Check on={t.aiHelp} label="AI helper labels hard cases (local AI; cloud only where that feature allows)" onChange={(v) => set("aiHelp", v)} />
            <Row label="Storage" sub="Frames for the AI helper are deleted after labeling unless kept">
              <Seg label="Storage" value={t.keep} onChange={(v) => set("keep", v as Keep)} options={(Object.keys(KEEP_LABEL) as Keep[]).map((k) => [k, KEEP_LABEL[k]])} />
            </Row>
          </>
        )}
        <div className="cam-row">
          <button className="btn" onClick={() => void retuneNow()}>Retune now</button>
          <button className="btn" onClick={() => void exportIt()}>Export profile</button>
          <button className="btn" onClick={() => file.current?.click()}>Import profile…</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void importIt(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        </div>
        <div className="cam-row">
          <select value={part} onChange={(e) => setPart(e.target.value as Part | "all")} aria-label="What to forget">
            <option value="all">Everything</option>
            {PARTS.map((x) => (
              <option key={x} value={x}>{PART_LABEL[x]}</option>
            ))}
          </select>
          <button className="btn" onClick={() => void reset()}>Reset what it learned</button>
        </div>
        {msg && <p className="cam-muted" role="status">{msg}</p>}
      </Panel>
      <SetupsPanel />
      <ImprovePanel />
      <Panel title="Tracking health" right={h.checks ? `${h.checks} checks a second` : "idle"}>
        <Row label="Reading confidence" sub="How sure the hand reader is, on average">
          <span className="trk-meter" aria-label={`Confidence ${pct(h.conf)}`}><i style={{ width: `${Math.round(h.conf * 100)}%` }} /></span>
          <span className="cam-muted">{h.conf ? pct(h.conf) : "–"}</span>
        </Row>
        {PARTS.map((x) => (
          <Row key={x} label={PART_LABEL[x]}>
            <span className="cam-muted">{p ? `${p[x].length} learned` : "…"}</span>
          </Row>
        ))}
        <Row label="AI helper frames" sub={t.keep === "frames7" ? "Kept 7 days" : "Deleted after labeling"}>
          <span className="cam-muted">{h.frames.waiting} waiting · {h.frames.kept} kept</span>
        </Row>
        <Row label="Last retune" sub={p?.newSince ? `${p.newSince} new example${p.newSince > 1 ? "s" : ""} since` : undefined}>
          <span className="cam-muted">{day(p?.lastRetune ?? 0)}</span>
        </Row>
        {hist.length > 0 && (
          <table className="cam-table" aria-label="Accuracy trend">
            <thead>
              <tr><th>Retune</th><th>Signs</th><th>Counts</th><th>Drawings</th></tr>
            </thead>
            <tbody>
              {hist.map((x) => (
                <tr key={x.t}>
                  <td>{day(x.t)}</td>
                  <td>{pct(x.signs[0])} → {pct(x.signs[1])}</td>
                  <td>{pct(x.counts[0])} → {pct(x.counts[1])}</td>
                  <td>{pct(x.strokes[0])} → {pct(x.strokes[1])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="cam-muted">Accuracy is each of your own examples checked against all the others. Finer knobs: Companion → Tune everything → Camera tracking.</p>
      </Panel>
    </>
  );
}
