// Settings → General → Voice control: on/off, how listening starts, and a local or cloud engine for
// hearing, understanding and speaking. Saved per computer (device.voice.*).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../lib/api";
import { useSettings } from "../lib/settings";
import { chooseEngines, decodePrefs, DEFAULT_HOTKEY, DEFAULT_WAKE, encodePref, parseHotkey, PREF_KEYS, VOICE_PREFS_CHANGED, type VoicePrefs } from "../lib/voice/engines";
import { VOICE_LISTEN } from "../lib/voice/events";
import { ModelPicker } from "./ModelPicker";
import type { VoiceStatus } from "./VoiceControl";

export function VoiceControlSettings() {
  const { settings } = useSettings();
  const [p, setP] = useState<VoicePrefs | null>(null);
  const [st, setSt] = useState<VoiceStatus | null>(null);
  const [wake, setWake] = useState("");
  const [hot, setHot] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = () => {
    api.settingsAll().then((raw) => { const d = decodePrefs(raw); setP(d); setWake(d.wakePhrase); setHot(d.hotkey); }).catch(() => {});
    invoke<VoiceStatus>("voice_status").then(setSt).catch(() => {});
  };
  useEffect(load, []);
  if (!p) return null;

  const save = async <K extends keyof VoicePrefs>(k: K, v: VoicePrefs[K]) => {
    setP({ ...p, [k]: v });
    try {
      await api.settingsSet(PREF_KEYS[k], encodePref(v));
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
      setErr(null);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const env = { offline: settings.offlineEnabled, localHearing: !!st?.localHearing, openaiKey: !!st?.openaiKey, elevenlabsKey: !!st?.elevenlabsKey };
  const eng = chooseEngines({ ...p, enabled: true }, env);
  const radio = <K extends keyof VoicePrefs>(k: K, v: VoicePrefs[K], label: string, hint?: string) => (
    <label className="row toggle">
      <input type="radio" name={`vc-${k}`} checked={p[k] === v} onChange={() => void save(k, v)} />
      <span>
        <b>{label}</b> {hint && <span className="muted small">{hint}</span>}
      </span>
    </label>
  );
  const hotOk = !!parseHotkey(hot);

  return (
    <div className="card" id="voice-control">
      <h3>Voice control</h3>
      <p className="muted small">Control Omnex with your voice, like a Jarvis: open pages, start chats and ask questions, hear answers, switch AIs, take notes, run automations, and press any button on screen by its name. Off by default. These settings apply to this computer only.</p>
      <label className="row toggle">
        <input type="checkbox" checked={p.enabled} onChange={(e) => void save("enabled", e.target.checked)} />
        <b>Turn on voice control</b>
      </label>

      <h4>Start listening</h4>
      {radio("start", "hotkey", "Hotkey or mic button only", "· the microphone is on only while you give a command")}
      {radio("start", "wake", "Also listen for a wake phrase", "· the microphone stays on; heard on this computer only")}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label className="small">
          Wake phrase{" "}
          <input className="input" style={{ width: 180 }} value={wake} maxLength={40} onChange={(e) => setWake(e.target.value)} onBlur={() => void save("wakePhrase", wake.trim() || DEFAULT_WAKE)} placeholder={DEFAULT_WAKE} />
        </label>
        <label className="small">
          Hotkey{" "}
          <input
            className="input"
            style={{ width: 170 }}
            value={hot}
            onChange={(e) => setHot(e.target.value)}
            onBlur={() => void save("hotkey", hotOk ? hot.trim() : DEFAULT_HOTKEY)}
            placeholder={DEFAULT_HOTKEY}
            aria-invalid={!hotOk}
          />
        </label>
        {!hotOk && <span className="small tone-warn">Use a form like Ctrl+Shift+Space, Alt+V or F9.</span>}
      </div>
      <p className="muted small">While waiting for the wake phrase, short clips go only to the speech server on this computer, never to the cloud. Press the hotkey once to speak; press it again to finish early. Esc cancels.</p>

      <h4>Hearing (speech to text)</h4>
      {radio("hearing", "local", "Local: whisper.cpp on this computer", st ? (st.localHearing ? "· running" : "· not running (see Push-to-talk below for how to start it)") : "")}
      {radio("hearing", "cloud", "Cloud: OpenAI", st ? (st.openaiKey ? "· key found · used only after the wake phrase or hotkey" : "· needs an OpenAI API key in AI & Setup → Connections") : "")}

      <h4>Understanding</h4>
      <p className="muted small">Known commands (“open settings”, “new chat”, “dark mode”…) are understood on the spot without any AI. Anything else goes to the AI you choose here, which turns it into Omnex actions.</p>
      {radio("understanding", "off", "Built-in commands only", "· free, nothing leaves this computer")}
      {radio("understanding", "local", "Local AI", "· Ollama, LM Studio, llama.cpp…")}
      {p.understanding === "local" && <ModelPicker value={p.localModel} onChange={(v) => void save("localModel", v)} emptyLabel="The first local model that is running" />}
      {radio("understanding", "cloud", "Cloud AI", "· uses your plan or API key; blocked in offline mode")}
      {p.understanding === "cloud" && <ModelPicker value={p.cloudModel} onChange={(v) => void save("cloudModel", v)} emptyLabel="Pick a cloud AI" />}

      <h4>Speaking (replies)</h4>
      {radio("speaking", "local", "This computer's voices", "· free, private")}
      {radio("speaking", "cloud", "Cloud voice", "· ElevenLabs or OpenAI")}
      {p.speaking === "cloud" && (
        <div className="row" style={{ gap: 12, paddingLeft: 24 }}>
          {radio("cloudVoice", "elevenlabs", "ElevenLabs", st ? (st.elevenlabsKey ? "· connected (your default Voice Studio voice)" : "· connect in Accounts → ElevenLabs") : "")}
          {radio("cloudVoice", "openai", "OpenAI", st ? (st.openaiKey ? "· key found" : "· needs an OpenAI key") : "")}
        </div>
      )}
      {radio("speaking", "off", "Don't speak", "· replies are shown only")}

      <h4>Privacy</h4>
      <label className="row toggle">
        <input type="checkbox" checked={p.saveAudio} onChange={(e) => void save("saveAudio", e.target.checked)} />
        <span>
          Keep each command's recording <span className="muted small">· off: no audio is saved. On: WAV files in the Omnex data folder (voice/commands).</span>
        </span>
      </label>
      <p className="muted small">Offline mode makes every stage local. Risky actions (sending, deleting, publishing, spending, approving, security settings, Code agent instructions) always wait for a spoken or clicked “confirm”. Text read aloud is never taken as a command.</p>

      {p.enabled && eng.notes.map((n, i) => <p key={i} className="small tone-warn">{n}</p>)}
      {err && <p className="small tone-warn">{err}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={!p.enabled} onClick={() => window.dispatchEvent(new Event(VOICE_LISTEN))}>
          🎙 Test: listen now
        </button>
        <button className="btn btn-sm" onClick={load}>
          Check again
        </button>
        <span className="muted small">{st ? `Speech server: ${st.localUrl}` : ""}</span>
      </div>
    </div>
  );
}
