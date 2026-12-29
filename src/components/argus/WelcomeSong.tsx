// Companion page, "Argus: talk" card: the welcome-home song (owner, 2026-12-27: one song, changeable; medium volume,
// adjustable). Shows the song's file name, "Choose song…" (a native file dialog for audio files), "Test" (plays it
// at the set volume; "Stop" while it plays) and "Clear", and the volume slider. Both settings are this computer's
// own (device.argus.welcomeSong, device.argus.welcomeVolume). Loaded lazily inside the card.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { COMPANION_SETTINGS_EVENT } from "../../lib/companion/settings";
import { clapWakeOn } from "../../lib/voice/v3/clapWake";
import { parseVolume, songName, SONG_KEY, VOLUME_KEY } from "../../lib/argus/talk/welcomePlan";
import { Row } from "../companion/HomeParts";

export function WelcomeSong() {
  const [song, setSong] = useState("");
  const [vol, setVol] = useState(60);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState("");
  const [clap, setClap] = useState(true);
  const tested = useRef(false);
  useEffect(() => void (tested.current = testing), [testing]);
  useEffect(() => {
    void api.settingsAll().then((r) => (setSong((r[SONG_KEY] ?? "").trim()), setVol(parseVolume(r[VOLUME_KEY])), setClap(clapWakeOn(r)))).catch(() => {});
    // Leaving the page stops a test (never the routine's own song).
    return () => void (tested.current && import("../../lib/argus/talk/song").then((m) => m.stopSong()).catch(() => {}));
  }, []);
  const save = (path: string) => {
    setSong(path);
    setMsg("");
    void api.settingsSet(SONG_KEY, path).catch(() => {});
  };
  const choose = async () => {
    const p = await invoke<string | null>("argus_song_pick").catch((e) => (setMsg(String(e)), null));
    if (p) save(p);
  };
  const test = async () => {
    const m = await import("../../lib/argus/talk/song");
    if (testing) return void m.stopSong();
    const err = await m.playSong(song, vol / 100, () => setTesting(false));
    if (err) setMsg(err);
    else setTesting(true);
  };
  // "Clap twice to wake": saved as "1"/"0" (device.voice.clapWake); the live clap listener re-reads on this event.
  const clapSet = (on: boolean) => {
    setClap(on);
    void api.settingsSet("device.voice.clapWake", on ? "1" : "0").then(() => emit(COMPANION_SETTINGS_EVENT, {})).catch(() => {});
  };
  const volume = (v: number) => {
    setVol(v);
    void api.settingsSet(VOLUME_KEY, String(v)).catch(() => {});
    if (testing) void import("../../lib/argus/talk/song").then((m) => m.setSongVolume(v / 100)).catch(() => {});
  };
  return (
    <>
      <h4>Welcome home</h4>
      <Row label="Clap twice to wake" sub="Two sharp claps wake voice control, like saying “Argus”">
        <input type="checkbox" checked={clap} onChange={(e) => clapSet(e.target.checked)} aria-label="Clap twice to wake" />
      </Row>
      <Row label="Welcome song" sub={song ? songName(song) : "Say “wake up, daddy's home”: Argus welcomes you, then this plays"}>
        <span className="row gap">
          <button className="btn btn-sm" onClick={() => void choose()}>Choose song…</button>
          <button className="btn btn-sm" disabled={!song} onClick={() => void test()}>{testing ? "Stop" : "Test"}</button>
          {song && <button className="btn btn-sm btn-ghost" onClick={() => save("")}>Clear</button>}
        </span>
        {msg && <small className="muted">{msg}</small>}
      </Row>
      <Row label="Song volume" sub={`${vol}% · quieter while Argus listens or speaks`}>
        <input type="range" className="p2-range" min={0} max={100} step={5} value={vol} onChange={(e) => volume(Number(e.target.value))} aria-label="Welcome song volume" />
      </Row>
    </>
  );
}
