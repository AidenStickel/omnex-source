// Voice control 3 in Settings → Voice control (loaded only when shown): fast hearing and the wake phrase's
// strictness, today's speed and accuracy, "Test with my voice", the mistake log with one-click fixes, and
// everything voice control learned by itself on this computer (each item removable).
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { hearingStart, hearingStatus, storeGet, storeSet, type HearingStatus } from "../../lib/voice/v3/backend";
import { BRAIN_CHANGED } from "../../lib/voice/v3/brainStore";
import { forgetFact, mistakes, readout, recentRuns, removeCorrection, removePhrasing, favorite } from "../../lib/voice/v3/learning";
import { addRun, parseHistory, scoreItem, summarize, TEST_PHRASES, type TestHistory, type TestItem } from "../../lib/voice/v3/voiceTest";
import { dayKey, dayStats } from "../../lib/voice/v3/learning";
import { addSnapshot, parseSnapshots, scorecard, snapshot, TARGET, type Snapshot } from "../../lib/voice/v3/scorecard";
import { voiceController } from "../VoiceControl";
import { VoiceRecord } from "./VoiceRecord";
import { ASK_FIRST_KEY, askRows, parseAskRules, toggleAsk } from "../../lib/voice/v3/askFirst";

const pct = (n: number | null) => (n === null ? "–" : `${n}%`);
const bar = (r: number) => "█".repeat(Math.round(r * 20)).padEnd(20, "·");

export type SmartsPart = "hearing" | "speed" | "test" | "record" | "ask" | "history" | "learned";

/** Voice control 3's sections; the Voice page shows them in its sheets (`parts`), Settings shows them all. */
export default function VoiceSmarts(props: { parts?: SmartsPart[] } = {}) {
  const show = (p: SmartsPart) => !props.parts || props.parts.includes(p);
  const ctl = voiceController();
  const [, setTick] = useState(0);
  const [st, setSt] = useState<HearingStatus | null>(null);
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [hist, setHist] = useState<TestHistory>({ v: 1, runs: [] });
  const [testing, setTesting] = useState<{ i: number; items: TestItem[] } | null>(null);
  const stop = useRef(false);
  const [fix, setFix] = useState<{ id: number; text: string } | null>(null);
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [level, setLevel] = useState(0);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => ctl.subscribe((u) => setLevel(u.level)), [ctl]);
  useEffect(() => void storeGet("scorecard").then((r) => setSnaps(parseSnapshots(r))), []);

  useEffect(() => {
    const re = () => setTick((t) => t + 1);
    window.addEventListener(BRAIN_CHANGED, re);
    void (ctl.store.loaded ? Promise.resolve() : ctl.store.load()).then(re);
    void hearingStatus().then(setSt).catch(() => {});
    void api.settingsAll().then(setRaw).catch(() => {});
    void storeGet("voicetest").then((r) => setHist(parseHistory(r)));
    return () => window.removeEventListener(BRAIN_CHANGED, re);
  }, [ctl]);

  const b = ctl.store.brain;
  const today = readout(b);
  const sens = Number(raw["device.voice.wakeSensitivity"]) || 4;
  const save = async (k: string, v: string) => {
    setRaw((r) => ({ ...r, [k]: v }));
    await api.settingsSet(k, v).catch((e) => setErr(errorText(e)));
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  };

  const runTest = async () => {
    stop.current = false;
    const items: TestItem[] = [];
    for (let i = 0; i < TEST_PHRASES.length && !stop.current; i++) {
      setTesting({ i, items: [...items] });
      const said = TEST_PHRASES[i];
      const r = await Promise.race([ctl.captureNext(), new Promise<null>((res) => setTimeout(() => res(null), 12000))]);
      items.push(r ? scoreItem(said, r.heard, r.decision, r.ms) : { said, heard: "(nothing heard)", right: false, ms: 0, got: "none" });
    }
    setTesting(null);
    if (!items.length) return;
    const next = addRun(hist, summarize(items));
    setHist(next);
    await storeSet("voicetest", JSON.stringify(next)).catch(() => {});
  };

  const last = hist.runs[hist.runs.length - 1];
  const areas = scorecard(dayStats(b), last ?? null);
  const keep = () => {
    const next = addSnapshot(snaps, snapshot(dayKey(Date.now()), areas));
    setSnaps(next);
    void storeSet("scorecard", JSON.stringify(next)).catch(() => {});
  };
  const measureRoom = async () => {
    const xs: number[] = [];
    for (let i = 0; i < 15; i++) {
      xs.push(ctl.ui.level);
      await new Promise((r) => setTimeout(r, 200));
    }
    setRoom(xs.reduce((a, x) => a + x, 0) / xs.length);
  };
  return (
    <div className="vc-smarts">
      {show("hearing") && (<>
      <h4>Hearing you right</h4>
      <p className="muted small">
        {st ? (st.parakeet ? "Fast hearing (Parakeet) is running." : st.whisper ? "whisper.cpp is hearing (slower)." : "No speech server is running.") : "Checking…"}
        {st?.live ? " Live words are on." : ""} {st?.problem ?? ""}
      </p>
      <p className="muted small">Runs on: {st?.gpu ?? "…"}. If Windows asks whether sherpa-onnx may use the network, choose Cancel: Omnex talks to it on this computer only.</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="btn btn-sm" onClick={() => void hearingStart().then(setSt).catch((e) => setErr(errorText(e)))}>Start fast hearing</button>
        <label className="small">
          Engine{" "}
          <select className="input" value={raw["device.voice.hearingEngine"] ?? "auto"} onChange={(e) => void save("device.voice.hearingEngine", e.target.value)}>
            <option value="auto">Parakeet, whisper.cpp as backup (fastest)</option>
            <option value="whisper">whisper.cpp only</option>
          </select>
        </label>
        <label className="row toggle small">
          <input type="checkbox" checked={raw["device.voice.liveWords"] !== "false"} onChange={(e) => void save("device.voice.liveWords", String(e.target.checked))} />
          Show live words while I talk
        </label>
      </div>
      <label className="small">
        “Hey Omnex” sensitivity: {sens} <span className="muted">(1 = only a clear “Hey Omnex”, 10 = wakes easily)</span>
        <input type="range" min={1} max={10} value={sens} onChange={(e) => void save("device.voice.wakeSensitivity", e.target.value)} aria-label="Wake phrase sensitivity" />
      </label>

      </>)}
      {show("speed") && (<>
      <h4>Scorecard (target {TARGET})</h4>
      <table className="small">
        <tbody>
          {areas.map((a) => (
            <tr key={a.id}>
              <td>{a.label}</td>
              <td>
                <b className={a.score !== null && a.score >= TARGET ? "tone-ok" : "tone-warn"}>{a.score ?? "–"}</b>
              </td>
              <td className="muted">{a.detail}</td>
              <td className="muted">{snaps.slice(-7).map((x) => x.areas[a.id] ?? "–").join(" · ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn btn-sm" onClick={keep}>Save today's scores</button>

      </>)}
      {show("hearing") && (<>
      <h4>Microphone setup</h4>
      <p className="small">
        Level now: <span className="mono">{"█".repeat(Math.round(level * 20)).padEnd(20, "·")}</span>{" "}
        <button className="link-btn" onClick={() => void measureRoom()}>Measure room noise (stay quiet 3 s)</button>
        {room !== null && <span className="muted"> · room noise {Math.round(room * 100)}%{room > 0.15 ? ": noisy, move the mic closer or turn on Windows' noise suppression" : ": good"}</span>}
      </p>
      <p className="muted small">Speak at arm's length or closer, about as loud as talking to someone across a desk; the bar should reach the middle. In Windows Sound settings → your microphone, turn on “Voice focus”/noise suppression if your PC has it, keep input volume near 70–80%, and turn off the microphone's “Boost” if the room is loud.</p>

      </>)}
      {show("speed") && (<>
      <h4>Speed and accuracy today</h4>
      <p className="small">
        {today.total} commands · right {pct(today.accuracy)} · asked again {today.askedAgain} · not a command {today.notFound} · end of speech → done: median {today.medianMs ?? "–"} ms, p90 {today.p90Ms ?? "–"} ms
      </p>

      </>)}
      {show("test") && (<>
      <h4>Test with my voice</h4>
      <p className="muted small">Read {TEST_PHRASES.length} commands (about 2 minutes). Nothing runs; Omnex says what it heard and whether it understood. Do it weekly to see the trend.</p>
      {testing ? (
        <div className="row" style={{ gap: 8 }}>
          <b>
            {testing.i + 1}/{TEST_PHRASES.length}: say “{TEST_PHRASES[testing.i]}”
          </b>
          <button className="btn btn-sm" onClick={() => (stop.current = true)}>Stop</button>
        </div>
      ) : (
        <button className="btn btn-sm btn-primary" disabled={!ctl.prefs.enabled} onClick={() => void runTest()}>Start the test</button>
      )}
      {last && (
        <details className="small">
          <summary>
            Last test: {last.right}/{last.total} right · median {last.medianMs ?? "–"} ms · {new Date(last.at).toLocaleDateString()}
          </summary>
          <pre className="small">{hist.runs.slice(-8).map((r) => `${new Date(r.at).toLocaleDateString().padEnd(11)} ${bar(r.right / Math.max(1, r.total))} ${r.right}/${r.total}`).join("\n")}</pre>
          <ul>
            {last.items.filter((i) => !i.right).map((i, k) => (
              <li key={k}>“{i.said}” → heard “{i.heard}” ({i.got})</li>
            ))}
          </ul>
        </details>
      )}

      </>)}
      {show("record") && (<>
      <details className="small">
        <summary>
          <b>Record my voice</b> (about 20 minutes, once): helps Omnex measure and learn how you say things
        </summary>
        <VoiceRecord names={b.facts.map((f) => f.value)} />
      </details>

      </>)}
      {show("ask") && (<>
      <details className="small">
        <summary>
          <b>Ask first</b>: which actions say “Sure?” before running (normal commands never ask)
        </summary>
        <ul>
          {askRows(parseAskRules(raw[ASK_FIRST_KEY])).map((r) => (
            <li key={r.id}>
              <label className="row toggle">
                <input type="checkbox" checked={r.asks} disabled={r.locked} onChange={(e) => void save(ASK_FIRST_KEY, JSON.stringify(toggleAsk(parseAskRules(raw[ASK_FIRST_KEY]), r.id, e.target.checked)))} />
                <span>
                  {r.label} {r.locked && <span className="muted">· always asks</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>

      </>)}
      {show("history") && (<>
      <h4>Mistake log</h4>
      <p className="muted small">What it heard and what ran. If something was wrong, say what it should have been: Omnex remembers it.</p>
      <ul className="small">
        {recentRuns(b, 12).map((m) => (
          <li key={m.id}>
            “{m.heard}” → {m.ran || "not understood"} {m.fixed ? <span className="tone-warn">· fixed: {m.fixed}</span> : fix?.id === m.id ? (
              <span className="row" style={{ display: "inline-flex", gap: 4 }}>
                <input className="input" value={fix.text} placeholder="It should have been…" onChange={(e) => setFix({ id: m.id, text: e.target.value })} aria-label="What it should have been" />
                <button className="btn btn-sm" onClick={() => { ctl.fixRun(m.id, fix.text); setFix(null); }}>Fix</button>
              </span>
            ) : (
              <button className="link-btn" onClick={() => setFix({ id: m.id, text: "" })}>This was wrong</button>
            )}
          </li>
        ))}
      </ul>
      {mistakes(b).length > 0 && <p className="muted small">{mistakes(b).length} mistakes fixed so far.</p>}

      </>)}
      {show("learned") && (<>
      <h4>What voice control learned on this computer</h4>
      <details className="small">
        <summary>{b.corrections.length} corrections · {b.phrasings.length} phrasings · {b.facts.length} facts</summary>
        <ul>
          {b.corrections.map((c) => (
            <li key={`c${c.heard}`}>
              “{c.heard}” means “{c.meant}” <button className="link-btn" onClick={() => ctl.store.update((x) => removeCorrection(x, c.heard))}>Remove</button>
            </li>
          ))}
          {b.phrasings.filter((p) => !p.blocked).map((p) => (
            <li key={`p${p.said}`}>
              “{p.said}” ({p.n}×){p.n >= 2 ? " · runs without the AI" : ""} <button className="link-btn" onClick={() => ctl.store.update((x) => removePhrasing(x, p.said))}>Remove</button>
            </li>
          ))}
          {b.facts.map((f) => (
            <li key={`f${f.key}`}>
              {f.key} = {f.value} <button className="link-btn" onClick={() => ctl.store.update((x) => forgetFact(x, f.key).brain)}>Forget</button>
            </li>
          ))}
        </ul>
        <p className="muted">
          Usual music: {favorite(b, "music")?.value ?? "–"} · usual project: {favorite(b, "project")?.value ?? "–"} · timers waiting: {b.timers.length}
        </p>
      </details>
      </>)}
      {err && <p className="small tone-warn">{err}</p>}
    </div>
  );
}
