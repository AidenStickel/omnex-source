// Voice page → Memory → Self-improve autopilot (voice extras, goal 13): one switch, off until you turn it on.
// When on it replaces "practice only when I say": it works while the PC is idle and pauses when you're back.
// Logic: lib/voice/v3/autopilot.ts.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../../lib/voice/engines";
import { BRAIN_CHANGED } from "../../../lib/voice/v3/brainStore";
import { AUTO_DOWNLOAD_GB, AUTOPILOT_KEY, DEFAULT_MAX_GB, MAX_GB_KEY, parseApState, parseMaxGb, STATE_KEY, stopAutopilot, turnOnState } from "../../../lib/voice/v3/autopilot";
import { voiceController } from "../../VoiceControl";

export default function AutopilotCard() {
  const ctl = useMemo(() => voiceController(), []);
  const [on, setOn] = useState(false);
  const [maxGb, setMaxGb] = useState(DEFAULT_MAX_GB);
  const [, setTick] = useState(0);
  useEffect(() => {
    void api.settingsAll().then((r) => {
      setOn(r[AUTOPILOT_KEY] === "1");
      setMaxGb(parseMaxGb(r[MAX_GB_KEY]));
    }).catch(() => {});
    const re = () => setTick((t) => t + 1);
    window.addEventListener(BRAIN_CHANGED, re);
    return () => window.removeEventListener(BRAIN_CHANGED, re);
  }, []);
  const toggle = async (next: boolean) => {
    setOn(next);
    const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
    const s = parseApState(raw[STATE_KEY]);
    if (next && !s.nightly && !s.weekly && !s.monthly) await api.settingsSet(STATE_KEY, JSON.stringify(turnOnState())).catch(() => {});
    await api.settingsSet(AUTOPILOT_KEY, next ? "1" : "0").catch(() => {});
    if (!next) stopAutopilot();
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  };
  const lines = ctl.store.brain.teach.log.filter((l) => /^(Autopilot|Practice): /.test(l.what)).slice(-6).reverse();
  return (
    <div className="card">
      <h4>Self-improve autopilot</h4>
      <label className="small"><input type="checkbox" checked={on} aria-label="Self-improve autopilot" onChange={(e) => void toggle(e.target.checked)} /> Let voice control improve itself while I'm away</label>
      <p className="muted small">
        Works only when nobody has used the PC for 10 minutes and Game mode is off, and pauses the moment you're back. Each night: a quick practice and a retrain. Each week: a full practice, tuning and making commands. Each month: the benchmarks; a model that does clearly better on your own commands is switched in only if it passes its test (with a note in the Inbox). New wordings don't wait for review: anything that lowers the test score is put back. Undo any of it in Memory or Models.
      </p>
      <label className="small vp-field">
        It may download a better model for this PC up to{" "}
        <input className="input" type="number" min={1} max={200} style={{ width: 70 }} aria-label="Largest download in GB" value={maxGb} onChange={(e) => { const v = parseMaxGb(e.target.value); setMaxGb(v); void api.settingsSet(MAX_GB_KEY, String(v)).catch(() => {}); }} /> GB each, one at a time (shown in the Downloads bar)
      </label>
      <p className="muted small">Up to {AUTO_DOWNLOAD_GB} GB it downloads by itself; a bigger one waits for your OK (a note in the Inbox).</p>
      {lines.length > 0 && <ul className="small">{lines.map((l) => <li key={l.at + l.what}><span className="muted">{new Date(l.at).toLocaleString()}</span> {l.what}</li>)}</ul>}
    </div>
  );
}
