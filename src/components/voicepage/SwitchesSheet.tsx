// Voice page → Mic & switches (owner, 2026-12-25): which microphone and speaker voice control uses, a mic
// boost for quiet microphones with a live level bar, and one on/off switch for every voice setting.
// Logic: lib/voice/v3/switches.ts (devices, switches) and lib/voice/v3/allSwitches.ts (the list).
import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { switchChange, switchRows } from "../../lib/voice/v3/allSwitches";
import { listAudioDevices, testSpeaker, type AudioDevices } from "../../lib/voice/v3/devices";
import { GAIN_KEY, GAIN_MAX, GAIN_MIN, MIC_KEY, MIC_LABEL_KEY, parseGain, SPEAKER_KEY } from "../../lib/voice/v3/switches";
import { micNote, pickMic } from "../../lib/voice/v3/micPick";
import { MIC_IN_USE_EVENT, micInUse } from "../../lib/voice/v3/mic";
import { GUESS_KEY, parseGuessMode, parseSureness, SURENESS_KEY, surenessLabel } from "../../lib/voice/v3/ladderPrefs";
import { voiceController } from "../VoiceControl";

export function SwitchesSheet() {
  const [raw, setRaw] = useState<Record<string, string> | null>(null);
  const [dev, setDev] = useState<AudioDevices>({ mics: [], speakers: [] });
  const [err, setErr] = useState("");
  const [level, setLevel] = useState(0);
  const [gain, setGain] = useState(1);
  const [inUse, setInUse] = useState(micInUse);
  const ctl = useMemo(() => voiceController(), []);
  useEffect(() => {
    const re = () => setInUse(micInUse());
    window.addEventListener(MIC_IN_USE_EVENT, re);
    return () => window.removeEventListener(MIC_IN_USE_EVENT, re);
  }, []);
  useEffect(() => ctl.subscribe((u) => setLevel(u.level)), [ctl]);

  const loadDevices = () => void listAudioDevices().then(setDev).catch((e) => setErr(errorText(e)));
  useEffect(() => {
    void api.settingsAll().then((r) => { setRaw(r); setGain(parseGain(r[GAIN_KEY])); }).catch((e) => setErr(errorText(e)));
    loadDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", loadDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", loadDevices);
  }, []);
  if (!raw) return <p className="muted small">Loading…</p>;

  const save = async (patch: Record<string, string>) => {
    setRaw({ ...raw, ...patch });
    try {
      for (const [k, v] of Object.entries(patch)) await api.settingsSet(k, v);
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
      setErr("");
    } catch (e) {
      setErr(errorText(e));
    }
  };
  // The picked mic, found by its id or (ids change between copies of Omnex) by its name.
  const found = pickMic(dev.mics.map((m) => ({ deviceId: m.id, label: m.label })), raw[MIC_KEY] ?? "", raw[MIC_LABEL_KEY] ?? "");
  const micGone = !!(raw[MIC_KEY] || raw[MIC_LABEL_KEY]) && dev.mics.length > 0 && found.how === "default";
  const micValue = found.how === "default" ? raw[MIC_KEY] ?? "" : found.id;
  const note = micNote(inUse);
  const rows = switchRows(raw);
  const groups = [...new Set(rows.map((r) => r.group))];

  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        <div className="card">
          <h4>Microphone and speaker</h4>
          <label className="small vp-field">
            Microphone (input){" "}
            <select className="input" value={micValue} onChange={(e) => void save({ [MIC_KEY]: e.target.value, [MIC_LABEL_KEY]: dev.mics.find((m) => m.id === e.target.value)?.label ?? "" })} aria-label="Microphone">
              <option value="">System default</option>
              {dev.mics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          {micGone && <p className="small tone-warn">The chosen microphone isn't plugged in, so the system default is used until it's back.</p>}
          {note && <p className={`small ${note.warn ? "tone-warn" : "muted"}`} role="status">In use now: {note.text}</p>}
          <p className="small">
            Level now: <span className="mono">{"█".repeat(Math.round(level * 20)).padEnd(20, "·")}</span>
            <span className="muted"> · talk normally: the bar should reach the middle</span>
          </p>
          <label className="small vp-field">
            Mic boost {gain.toFixed(1)}×{" "}
            <input type="range" min={GAIN_MIN} max={GAIN_MAX} step={0.5} value={gain} aria-label="Mic boost" onChange={(e) => setGain(Number(e.target.value))} onMouseUp={() => void save({ [GAIN_KEY]: String(gain) })} onKeyUp={() => void save({ [GAIN_KEY]: String(gain) })} />
          </label>
          <p className="muted small">If Omnex doesn't notice you talking, raise the boost until the bar reaches the middle while you speak. Too much boost picks up the room.</p>
          <label className="small vp-field">
            Speaker (output){" "}
            <select className="input" value={raw[SPEAKER_KEY] ?? ""} onChange={(e) => void save({ [SPEAKER_KEY]: e.target.value })} aria-label="Speaker">
              <option value="">System default</option>
              {dev.speakers.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-sm" onClick={() => void testSpeaker(raw[SPEAKER_KEY] ?? "")}>▶ Test speaker</button>
            <button className="btn btn-sm" onClick={loadDevices}>⟳ Refresh list</button>
          </div>
          <p className="muted small">Replies, Kokoro and the speech-server voices play on the chosen speaker. “This computer's voices” always use the Windows default speaker.</p>
        </div>
      </div>
      <div className="vp-stack">
        <div className="card">
          <h4>When I'm not sure</h4>
          <label className="small vp-field">
            When a wording is new{" "}
            <select className="input" value={parseGuessMode(raw[GUESS_KEY])} onChange={(e) => void save({ [GUESS_KEY]: e.target.value })} aria-label="When I'm not sure">
              <option value="guess">Do the closest safe guess and say what I did</option>
              <option value="ask">Always ask “Did you mean…?”</option>
            </select>
          </label>
          <label className="small vp-field">
            How sure first: {surenessLabel(parseSureness(raw[SURENESS_KEY]))}{" "}
            <input type="range" min={1} max={10} step={1} value={parseSureness(raw[SURENESS_KEY])} aria-label="Sureness" onChange={(e) => void save({ [SURENESS_KEY]: e.target.value })} />
          </label>
          <p className="muted small">Risky things (closing unsaved work, sending, deleting, shutting down) always ask, whatever you pick here.</p>
        </div>
        <div className="card">
          <h4>Everything on/off</h4>
          <p className="muted small">Every voice feature has a switch here. Turning one back on restores what you had before.</p>
          {groups.map((g) => (
            <div key={g} className="vp-switch-group">
              <h5>{g}</h5>
              {rows.filter((r) => r.group === g).map((r) => (
                <label key={r.id} className="row toggle">
                  <input type="checkbox" checked={r.on} onChange={(e) => void save(switchChange(raw, r.id, e.target.checked))} aria-label={r.label} />
                  <span>
                    {r.label} {r.hint && <span className="muted small">· {r.hint}</span>}
                  </span>
                </label>
              ))}
            </div>
          ))}
          {err && <p className="small tone-warn">{err}</p>}
        </div>
      </div>
    </div>
  );
}
