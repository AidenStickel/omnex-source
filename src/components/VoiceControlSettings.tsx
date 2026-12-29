// Voice control settings (the Voice page's Listening, Voices, Commands and Settings sheets): on/off, how
// listening starts, and a local or cloud engine for hearing, understanding and speaking. Saved per computer (device.voice.*).
import { lazy, Suspense, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText, NAVIGATE } from "../lib/api";
import { INSTALLS_OPEN_KEY } from "../lib/voice/events";
import { parseMacros, type Macro } from "../lib/voice/smart";
import { BRITISH_ASSISTANT_FALLBACK_ID, BRITISH_ASSISTANT_ID, ORPHEUS_FALLBACK_URL, ORPHEUS_URL } from "../lib/voice/library";
import { VoiceLibrary } from "./VoiceLibrary";
import { ReplyVoiceRow } from "./voice/ReplyVoiceRow";

const PronunciationList = lazy(() => import("./voice/PronunciationList").then((m) => ({ default: m.PronunciationList })));
const CloneIdleRow = lazy(() => import("./voice/CloneIdleRow").then((m) => ({ default: m.CloneIdleRow })));

/** The voice lab's local speech servers (OpenAI-compatible). */
const SERVER_PRESETS = [
  { name: "Orpheus clone (best)", url: ORPHEUS_URL, voices: [BRITISH_ASSISTANT_ID] },
  { name: "Orpheus", url: ORPHEUS_FALLBACK_URL, voices: [BRITISH_ASSISTANT_FALLBACK_ID, "tara", "leah", "jess", "leo", "dan", "mia", "zac", "zoe"] },
  { name: "Chatterbox", url: "http://127.0.0.1:8092", voices: ["default"] },
];

interface NaturalStatus { root: string | null; exe: string | null; models: { kind: string; dir: string; name: string; voices: string[] }[]; ready: boolean }

/** "af_heart" -> "Heart (US, female)". */
function voiceName(id: string): string {
  const m = id.match(/^([ab])([fm])_?(.*)$/);
  if (!m) return id;
  const name = m[3] ? m[3].charAt(0).toUpperCase() + m[3].slice(1) : "Default";
  return `${name} (${m[1] === "b" ? "British" : "US"}, ${m[2] === "f" ? "female" : "male"})`;
}
import { useSettings } from "../lib/settings";
import { chooseEngines, decodePrefs, DEFAULT_HOTKEY, DEFAULT_PREFS, DEFAULT_WAKE, encodePref, parseHotkey, PREF_KEYS, VOICE_PREFS_CHANGED, type VoicePrefs } from "../lib/voice/engines";
import { VOICE_LISTEN } from "../lib/voice/events";
import { ModelPicker } from "./ModelPicker";
import { LearnedCommandsSettings } from "./voice/LearnedCommandsSettings";
import type { VoiceStatus } from "./VoiceControl";

/** The Voice page shows the card in parts: one sheet each (no `parts` = the whole card). */
export type VoiceCardPart = "listening" | "voices" | "commands" | "privacy";

export function VoiceControlSettings(props: { parts?: VoiceCardPart[] } = {}) {
  const show = (part: VoiceCardPart) => !props.parts || props.parts.includes(part);
  const { settings } = useSettings();
  const [p, setP] = useState<VoicePrefs | null>(null);
  const [st, setSt] = useState<VoiceStatus | null>(null);
  const [wake, setWake] = useState("");
  const [hot, setHot] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [nat, setNat] = useState<NaturalStatus | null>(null);
  const [natErr, setNatErr] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [srv, setSrv] = useState<{ ready: boolean; voices: string[] } | null>(null);
  const [srvUrl, setSrvUrl] = useState("");
  const [pronOpen, setPronOpen] = useState(false);
  const checkServer = (url: string) => invoke<{ ready: boolean; voices: string[] }>("voice_server_info", { url }).then(setSrv).catch((e) => { setSrv({ ready: false, voices: [] }); setErr(errorText(e)); });
  const loadNatural = (root: string | null = null) =>
    invoke<NaturalStatus>("natural_voice_status", { root })
      .then((s) => {
        setNat(s);
        setNatErr(root && !s.ready ? `No natural voice found in ${root}. It needs the sherpa-onnx program and a Kokoro voices folder inside.` : null);
        if (root && s.ready) window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
      })
      .catch((e) => setNatErr(errorText(e)));
  const load = () => {
    api.settingsAll().then((raw) => { const d = decodePrefs(raw); setP(d); setWake(d.wakePhrase); setHot(d.hotkey); setSrvUrl(d.serverUrl); setMacros(parseMacros(raw["device.voice.macros"])); void checkServer(d.serverUrl); }).catch(() => {});
    invoke<VoiceStatus>("voice_status").then(setSt).catch(() => {});
    void loadNatural();
  };
  useEffect(load, []);
  if (!p) return null;

  const pickFolder = async () => {
    const dir = await invoke<string | null>("installs_pick_folder").catch(() => null);
    if (dir) await loadNatural(dir);
  };
  const getVoice = () => {
    sessionStorage.setItem(INSTALLS_OPEN_KEY, "voice-runtime");
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "installs" }));
  };
  const test = async () => {
    setTesting(true);
    try {
      const url = await invoke<string>("voice_tts_local", { text: "Hi, I'm your Omnex voice. How does this sound?", sid: p.naturalSid, speed: p.naturalSpeed });
      await new Audio(url).play();
    } catch (e) {
      setNatErr(errorText(e));
    } finally {
      setTesting(false);
    }
  };
  const serverVoices = srv?.voices.length ? srv.voices : (SERVER_PRESETS.find((s) => s.url === p.serverUrl)?.voices ?? []);
  const applyPreset = async (s: (typeof SERVER_PRESETS)[number]) => {
    setSrvUrl(s.url);
    await save("serverUrl", s.url);
    await save("serverVoice", s.voices[0]);
    await checkServer(s.url);
  };
  const testServer = async () => {
    setTesting(true);
    try {
      const url = await invoke<string>("voice_speak_server", { url: p.serverUrl, voice: p.serverVoice, text: "Hi, I'm your Omnex voice. How does this sound?", speed: p.naturalSpeed });
      await new Audio(url).play();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setTesting(false);
    }
  };
  const removeMacro = async (phrase: string) => {
    const next = macros.filter((m) => m.phrase !== phrase);
    setMacros(next);
    await api.settingsSet("device.voice.macros", JSON.stringify(next)).catch((e) => setErr(errorText(e)));
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  };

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
      {show("listening") && (<>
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
      {radio("hearing", "local", "Local: Parakeet on this computer (whisper.cpp as backup)", st ? (st.localHearing ? "· running" : "· not running (see Push-to-talk below for how to start it)") : "")}
      {radio("hearing", "cloud", "Cloud: OpenAI", `· costs money (uses your API key)${st ? (st.openaiKey ? " · used only after the wake phrase or hotkey" : " · needs an OpenAI API key in AI & Setup → Connections") : ""}`)}

      <h4>Understanding</h4>
      <p className="muted small">Known commands (“open settings”, “new chat”, “dark mode”…) are understood on the spot without any AI. Anything else goes to the AI you choose here, which turns it into Omnex actions.</p>
      {radio("understanding", "off", "Built-in commands only", "· free, nothing leaves this computer")}
      {radio("understanding", "local", "Local AI", "· free · LM Studio, Ollama, llama.cpp… (thinking off, so it answers in about a second)")}
      {p.understanding === "local" && <ModelPicker value={p.localModel} onChange={(v) => void save("localModel", v)} emptyLabel="The running local model (LM Studio first)" />}
      {radio("understanding", "cloud", "Cloud AI", "· costs money (uses your plan or API key) · blocked in offline mode")}
      {p.understanding === "cloud" && <ModelPicker value={p.cloudModel} onChange={(v) => void save("cloudModel", v)} emptyLabel="Pick a cloud AI" />}
      </>)}

      {show("voices") && (<>
      <h4>Speaking (replies)</h4>
      {radio("speaking", "natural", "Natural voice on this PC", nat ? (nat.ready ? `· free · found in ${nat.root}` : "· free · not set up yet") : "· free")}
      {p.speaking === "natural" && (
        <div className="vc-natural" style={{ paddingLeft: 24 }}>
          {nat?.ready ? (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <label className="small">
                Voice{" "}
                <select className="input" value={p.naturalSid} onChange={(e) => void save("naturalSid", Number(e.target.value))}>
                  {(nat.models[0]?.voices ?? []).map((v, i) => (
                    <option key={v} value={i}>{voiceName(v)}</option>
                  ))}
                </select>
              </label>
              <label className="small">
                Speed {p.naturalSpeed.toFixed(2)}×{" "}
                <input type="range" min={0.5} max={2} step={0.05} value={p.naturalSpeed} onChange={(e) => setP({ ...p, naturalSpeed: Number(e.target.value) })} onMouseUp={() => void save("naturalSpeed", p.naturalSpeed)} onKeyUp={() => void save("naturalSpeed", p.naturalSpeed)} />
              </label>
              <button className="btn btn-sm" disabled={testing} onClick={() => void test()}>{testing ? "…" : "▶ Hear it"}</button>
            </div>
          ) : (
            <p className="small muted">The natural voice needs two free downloads (about 380 MB): the sherpa-onnx runtime and the Kokoro voices. Until then, this computer's voices speak.</p>
          )}
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            {!nat?.ready && <button className="btn btn-primary btn-sm" onClick={getVoice}>Get the natural voice</button>}
            <button className="btn btn-sm" onClick={() => void pickFolder()}>{nat?.ready ? "Use another folder…" : "I already have it: pick its folder…"}</button>
          </div>
          {natErr && <p className="small tone-warn">{natErr}</p>}
        </div>
      )}
      {radio("speaking", "server", "Local speech server (Orpheus, Chatterbox)", srv ? (srv.ready ? "· free · running" : "· free · not running (Kokoro or system voices speak meanwhile)") : "· free · on this PC")}
      {p.speaking === "server" && (
        <div style={{ paddingLeft: 24 }}>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {SERVER_PRESETS.map((s) => (
              <button key={s.name} className={"btn btn-sm" + (p.serverUrl === s.url ? " btn-active" : "")} onClick={() => void applyPreset(s)}>{s.name}</button>
            ))}
            <input className="input" style={{ width: 210 }} value={srvUrl} onChange={(e) => setSrvUrl(e.target.value)} onBlur={() => void save("serverUrl", srvUrl.trim() || DEFAULT_PREFS.serverUrl).then(() => checkServer(srvUrl))} aria-label="Speech server address" />
            <label className="small">
              Voice{" "}
              <select className="input" value={p.serverVoice} onChange={(e) => void save("serverVoice", e.target.value)}>
                {[...new Set([p.serverVoice, ...serverVoices])].map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </label>
            <button className="btn btn-sm" disabled={testing || !srv?.ready} onClick={() => void testServer()}>{testing ? "…" : "▶ Hear it"}</button>
          </div>
          <details className="small" style={{ marginTop: 6 }} onToggle={(e) => setPronOpen((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>Pronunciation list <span className="muted">· words the voice should say a different way (Orpheus clone, port 8095)</span></summary>
            {pronOpen && (
              <Suspense fallback={<p className="small muted">Loading…</p>}>
                <PronunciationList serverUrl={p.serverUrl} voice={p.serverVoice} speed={p.naturalSpeed} serverReady={!!srv?.ready} />
              </Suspense>
            )}
          </details>
          <p className="muted small">Any server with the OpenAI speech API (POST /v1/audio/speech) on this PC works. Orpheus clone: port 8095 (the British Assistant and character voices; streams, starts in about half a second). Orpheus: port 8091 (the older British Assistant, used if 8095 is off; tara, leah, jess, leo, dan, mia, zac, zoe). Chatterbox: port 8092 (default and your cloned voices).</p>
        </div>
      )}
      {radio("speaking", "local", "This computer's voices", "· free, private")}
      {radio("speaking", "cloud", "Cloud voice", "· costs money (uses your API key)")}
      {p.speaking === "cloud" && (
        <div className="row" style={{ gap: 12, paddingLeft: 24 }}>
          {radio("cloudVoice", "elevenlabs", "ElevenLabs", st ? (st.elevenlabsKey ? "· connected (your default Voice Studio voice)" : "· connect in Accounts → ElevenLabs") : "")}
          {radio("cloudVoice", "openai", "OpenAI", st ? (st.openaiKey ? "· key found" : "· needs an OpenAI key") : "")}
        </div>
      )}
      {radio("speaking", "off", "Don't speak", "· replies are shown only")}
      <label className="row toggle">
        <input type="checkbox" checked={p.fastQuick} onChange={(e) => void save("fastQuick", e.target.checked)} />
        <span>
          Use a fast voice for quick replies <span className="muted small">· with Orpheus or Chatterbox (realistic, a few seconds per reply), Kokoro says short replies at once and your chosen voice reads answers aloud. If the speech server isn't running, Kokoro speaks and Omnex says so once.</span>
        </span>
      </label>
      {p.speaking === "server" && <ReplyVoiceRow />}
      {p.speaking === "server" && /^(clone|char):/i.test(p.serverVoice.trim()) && (
        <Suspense fallback={null}>
          <CloneIdleRow />
        </Suspense>
      )}
      <VoiceLibrary prefs={p} onUsed={(patch) => { setP({ ...p, ...patch }); if (patch.serverUrl) { setSrvUrl(patch.serverUrl); void checkServer(patch.serverUrl); } }} />
      </>)}

      {show("listening") && (<>
      <h4>Speed</h4>
      <label className="row toggle">
        <input type="checkbox" checked={p.followUp} onChange={(e) => void save("followUp", e.target.checked)} />
        <span>
          Listen for a follow-up <span className="muted small">· after each command, keep listening about 8 seconds without the wake phrase</span>
        </span>
      </label>
      <label className="row toggle">
        <input type="checkbox" checked={p.replies === "silent"} onChange={(e) => void save("replies", e.target.checked ? "silent" : "short")} />
        <span>
          Silent replies <span className="muted small">· built-in commands just do it and show the result; questions are still answered aloud</span>
        </span>
      </label>
      <p className="muted small">Omnex acts as soon as it understands and talks while it already listens again. Talking over a short reply stops it. The voice panel shows how long each step took.</p>
      </>)}

      {show("commands") && (<details className="small">
      <summary>Advanced: custom commands and phrase lists</summary>
      <p className="muted small">You never need these: Argus understands plain words and works out the steps himself. They stay here for anyone who wants their own shortcuts.</p>
      <h4>Your custom commands</h4>
      {macros.length ? (
        <ul className="small">
          {macros.map((m) => (
            <li key={m.phrase}>
              “{m.phrase}” → {m.commands.join(", then ")}{" "}
              <button className="link-btn" onClick={() => void removeMacro(m.phrase)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">None yet. Each step still asks first if it would on its own.</p>
      )}

      <LearnedCommandsSettings />
      </details>)}

      {show("privacy") && (<>
      <h4>Privacy</h4>
      <label className="row toggle">
        <input type="checkbox" checked={p.saveAudio} onChange={(e) => void save("saveAudio", e.target.checked)} />
        <span>
          Keep each command's recording <span className="muted small">· off: no audio is saved. On: WAV files in the Omnex data folder (voice/commands).</span>
        </span>
      </label>
      <p className="muted small">Offline mode makes every stage local. Risky actions (sending, deleting, publishing, spending, approving, security settings, Code agent instructions) always wait for a spoken or clicked “confirm”. Text read aloud is never taken as a command.</p>
      </>)}

      {show("listening") && p.enabled && eng.notes.map((n, i) => <p key={i} className="small tone-warn">{n}</p>)}
      {err && <p className="small tone-warn">{err}</p>}
      {show("listening") && <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={!p.enabled} onClick={() => window.dispatchEvent(new Event(VOICE_LISTEN))}>
          🎙 Test: listen now
        </button>
        <button className="btn btn-sm" onClick={load}>
          Check again
        </button>
        <span className="muted small">{st ? `Speech server: ${st.localUrl}` : ""}</span>
      </div>}
    </div>
  );
}
