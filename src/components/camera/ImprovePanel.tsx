// Camera page → Settings → Tracking, Part 4b: the self-improve dashboard. "Improve tracking now" (a safe pass: each
// piece is kept only if it beats what runs now on your held-out examples), the live version and its live accuracy
// (automatic rollback when it drops), accuracy trend per game and per sign, examples learned this week, the scene
// check's tips, the version history with "Use this one", and a reset for the networks. Reset / export / import of
// everything sit in the Auto-improver panel above (they include all of this).
import { useEffect, useState } from "react";
import { askYes } from "../../lib/ask";
import type { History } from "../../lib/camera/track/improve";
import { weekCount, type Trend } from "../../lib/camera/track/trend";
import type { SceneOut } from "../../lib/camera/track/scene";
import type { ImproveReport } from "../../lib/camera/track/learn";
import { errText, Panel, Row } from "./CamParts";

const learnMod = () => import("../../lib/camera/track/learn");
const smartMod = () => import("../../lib/camera/track/smart");
const pct = (v: number) => (v < 0 ? "–" : `${Math.round(v * 100)}%`);
const when = (t: number) => (t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "–");
const PART: Record<string, string> = { signs: "Hand signs", counts: "Finger counts", pen: "Pen up / down", strokes: "Drawings", tuned: "Thresholds" };
const GAME: Record<string, string> = { rps: "Rock paper scissors", math: "Finger math", simon: "Simon says", copy: "Copy me", draw: "Air drawing", calibration: "Calibration", everyday: "Everyday signs" };
const WHY: Record<string, string> = { improve: "Self-improve", calibration: "Calibration", rollback: "Rolled back", import: "Imported", start: "Built-in" };

/** A tiny bar per day (height = accuracy). */
function Bars(props: { days: { d: string; n: number; ok: number }[] }) {
  const days = props.days.slice(-14);
  return (
    <span className="trk-bars" aria-hidden>
      {days.map((d) => (
        <i key={d.d} title={`${d.d}: ${Math.round((d.ok / d.n) * 100)}% of ${d.n}`} style={{ height: `${Math.max(8, Math.round((d.ok / d.n) * 100))}%` }} />
      ))}
    </span>
  );
}

export function report(r: ImproveReport): string {
  const kept = r.decisions.filter((d) => d.kept);
  const parts = r.decisions.filter((d) => d.after >= 0 || d.before >= 0).map((d) => `${PART[d.part]} ${pct(d.before)} → ${pct(d.after)}${d.kept ? "" : " (kept the old one)"}`);
  return `${kept.length ? `Kept ${kept.length} better piece${kept.length > 1 ? "s" : ""}.` : "Nothing beat what runs now, so it stays."} ${parts.join(" · ")}${parts.length ? "." : "Not enough examples yet: play a hand game or calibrate."} (${r.sizes.train} examples to learn from, ${r.sizes.test} held out to test.)`;
}

export function ImprovePanel() {
  const [hist, setHist] = useState<History | null>(null);
  const [trend, setTrend] = useState<Trend | null>(null);
  const [scene, setScene] = useState<SceneOut | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const read = async () => {
      const m = await smartMod();
      if (alive) {
        setHist(m.smartHistory());
        setTrend(m.smartTrend());
      }
    };
    void read();
    const iv = window.setInterval(() => void read(), 3000);
    const rolled = () => {
      void read();
      setMsg("Live accuracy dropped after the last change, so it went back to the earlier version.");
    };
    let un: (() => void) | null = null;
    void learnMod().then((m) => {
      if (!alive) return;
      window.addEventListener(m.ROLLBACK_EVENT, rolled);
      un = () => window.removeEventListener(m.ROLLBACK_EVENT, rolled);
    });
    let unLive: (() => void) | null = null;
    void import("../../lib/camera/loop").then((l) => {
      if (alive) unLive = l.onLive((v) => setScene(v.scene));
    });
    return () => {
      alive = false;
      window.clearInterval(iv);
      un?.();
      unLive?.();
    };
  }, []);

  const improve = async () => {
    setBusy(true);
    setMsg("Learning from your examples (a candidate is tested on held-out ones first)…");
    try {
      const r = await (await learnMod()).improveNow();
      setMsg(r ? report(r) : "Already improving.");
      const m = await smartMod();
      setHist(m.smartHistory());
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const useVersion = async (id: number) => {
    if (!(await askYes(`Go back to version ${id}? The one running now is kept in the history. Examples learned after version ${id} go too (your corrections stay).`))) return;
    const m = await smartMod();
    if ((await learnMod()).rollbackVersion(id)) {
      setHist(m.smartHistory());
      setMsg(`Version ${id} is back in use.`);
    }
  };
  const resetNets = async () => {
    if (!(await askYes("Forget the small networks, their history and the accuracy numbers? Your examples stay."))) return;
    (await smartMod()).resetSmart("all");
    (await learnMod()).applyProfile();
    setMsg("Forgot the networks. The next self-improve pass builds them again from your examples.");
  };

  const live = hist ? (hist.versions.find((v) => v.id === hist.live) ?? null) : null;
  const mon = hist?.monitor;
  const week = trend ? weekCount(trend, Date.now()) : 0;
  const games = trend ? Object.keys(trend.by).filter((k) => k.startsWith("game:")) : [];
  const signs = trend ? Object.keys(trend.by).filter((k) => k.startsWith("sign:") || k.startsWith("count:")) : [];
  return (
    <Panel title="Self-improve" right="kept only if better · local">
      <div className="cam-row">
        <button className="btn btn-primary" disabled={busy} onClick={() => void improve()}>
          {busy ? "Improving…" : "Improve tracking now"}
        </button>
        <span className="cam-muted">{week} example{week === 1 ? "" : "s"} learned this week</span>
      </div>
      {msg && <p className="cam-muted" role="status">{msg}</p>}
      {live && (
        <Row label={`Version ${live.id} in use`} sub={`${WHY[live.why] ?? live.why}, ${when(live.t)}`}>
          <span className="cam-muted">
            {mon && mon.n ? `Live ${pct(mon.ok / mon.n)} over ${mon.n} checks${mon.base >= 0 ? ` (before: ${pct(mon.base)})` : ""}` : "No live checks yet"}
          </span>
        </Row>
      )}
      {live && (
        <p className="cam-muted">
          Held-out accuracy: {(Object.keys(PART) as (keyof typeof live.score)[]).map((k) => `${PART[k]} ${pct(live.score[k])}`).join(" · ")}. Your network reads{" "}
          {[live.signs.pick, live.counts.pick].some((p) => p && Object.values(p.owners).includes("mlp")) ? "the classes it is better at" : "nothing yet (the nearest match is better or there are too few examples)"}
          {live.pen ? "; the pen uses your pen network" : ""}.
        </p>
      )}
      {scene && (
        <Row label="Seeing" sub={scene.tips.length ? scene.tips.join(" ") : "Light, distance and angle look good."}>
          <span className="cam-muted">Setup {scene.score}/100</span>
        </Row>
      )}
      {games.length > 0 && <h4 className="trk-h">Accuracy per game</h4>}
      {games.map((k) => (
        <Line key={k} label={GAME[k.slice(5)] ?? k.slice(5)} days={trend?.by[k] ?? []} />
      ))}
      {signs.length > 0 && <h4 className="trk-h">Accuracy per sign and count</h4>}
      {signs.slice(0, 14).map((k) => (
        <Line key={k} label={k.startsWith("count:") ? `${k.slice(6)} fingers` : k.slice(5)} days={trend?.by[k] ?? []} />
      ))}
      {!games.length && <p className="cam-muted">The trend fills in as you play hand games, calibrate and answer “Was that a 3?”.</p>}
      {hist && hist.versions.length > 1 && (
        <table className="cam-table" aria-label="Version history">
          <thead>
            <tr><th>Version</th><th>When</th><th>Signs</th><th>Counts</th><th>Drawings</th><th /></tr>
          </thead>
          <tbody>
            {[...hist.versions].reverse().map((v) => (
              <tr key={v.id}>
                <td>{v.id} · {WHY[v.why] ?? v.why}{v.bad ? " (rolled back)" : ""}</td>
                <td>{when(v.t)}</td>
                <td>{pct(v.score.signs)}</td>
                <td>{pct(v.score.counts)}</td>
                <td>{pct(v.score.strokes)}</td>
                <td>{v.id === hist.live ? <b>In use</b> : <button className="btn btn-sm" onClick={() => void useVersion(v.id)}>Use this one</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="cam-row">
        <button className="btn btn-sm" onClick={() => void resetNets()}>Reset the networks</button>
        <span className="cam-muted">Export / import above include the networks and history.</span>
      </div>
    </Panel>
  );
}

function Line(props: { label: string; days: { d: string; n: number; ok: number }[] }) {
  const n = props.days.reduce((a, d) => a + d.n, 0);
  const ok = props.days.reduce((a, d) => a + d.ok, 0);
  return (
    <Row label={props.label} sub={`${n} check${n === 1 ? "" : "s"}`}>
      <Bars days={props.days} />
      <span className="cam-muted">{n ? pct(ok / n) : "–"}</span>
    </Row>
  );
}

