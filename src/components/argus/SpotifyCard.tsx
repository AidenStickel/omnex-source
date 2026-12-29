// Spotify on the Companion page (owner's answer 5c): the "Spotify" card, lazy like the other P2 cards. The face shows
// whether it's connected, what plays and the buttons; "All settings" adds the Connect walkthrough (the owner makes
// their own Spotify developer app and pastes its Client ID; the sign-in stays on this PC), the playlists, and the
// switches: DJ announcements, ducking and its level, gestures, hands and gloves, the beat, popup cards, the HUD panel
// and the listening log. Spotify's details refresh every 5 s only while this card shows.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { errText, sp, spCfg, type SpNow, type SpPlaylist, type SpStatus } from "../../lib/spotify/api";
import { SPOTIFY_CHANGED, SPOTIFY_KEY, decodeSpotify, encodeSpotify, redirectUri, validClientId, type SpotifySettings } from "../../lib/spotify/settings";
import { Row, Toggle } from "../companion/HomeParts";
import "./argusControl.css";

const POLL_MS = 5000;

function useSpotify() {
  const [s, setS] = useState<SpotifySettings>(() => decodeSpotify({}));
  const [st, setSt] = useState<SpStatus | null>(null);
  const [ready, setReady] = useState(false);
  const refresh = useCallback(() => sp<SpStatus>("status").then(setSt).catch(() => setSt(null)), []);
  useEffect(() => {
    let live = true;
    void api.settingsAll().then((raw) => {
      if (!live) return;
      const d = decodeSpotify(raw);
      spCfg.s = d;
      setS(d);
      setReady(true);
      void refresh();
    }).catch(() => setReady(true));
    return () => void (live = false);
  }, [refresh]);
  const set = useCallback(<K extends keyof SpotifySettings>(k: K, v: SpotifySettings[K]) => {
    setS((old) => {
      const next = { ...old, [k]: v };
      spCfg.s = next;
      void api.settingsSet(SPOTIFY_KEY, encodeSpotify(next)).then(() => window.dispatchEvent(new Event(SPOTIFY_CHANGED))).catch(() => {});
      return next;
    });
  }, []);
  return { s, set, st, setSt, refresh, ready };
}

/** One Web API read shared by everything on the page: at most every 5 s (a button press reads at once). */
let shared: { at: number; p: Promise<SpNow | null> } = { at: 0, p: Promise.resolve(null) };
const readNow = (force = false) => {
  if (force || Date.now() - shared.at >= POLL_MS - 200) shared = { at: Date.now(), p: sp<SpNow | null>("now").catch(() => null) };
  return shared.p;
};

/** What plays, refreshed every 5 s while shown (and the art once per song). */
function useNow(on: boolean) {
  const [now, setNow] = useState<SpNow | null>(null);
  const [art, setArt] = useState<{ url: string; data: string }>({ url: "", data: "" });
  const load = useCallback((force = false) => readNow(force).then(setNow), []);
  useEffect(() => {
    if (!on) return;
    void load();
    const t = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(t);
  }, [on, load]);
  useEffect(() => {
    if (!now?.art || now.art === art.url) return;
    void sp<string>("art", { url: now.art }).then((data) => setArt({ url: now.art, data })).catch(() => {});
  }, [now?.art, art.url]);
  return { now, art: now?.art === art.url ? art.data : "", load };
}

function Player(props: { on: boolean; compact?: boolean }) {
  const { now, art, load } = useNow(props.on);
  const [msg, setMsg] = useState("");
  const run = (op: string, args: Record<string, unknown> = {}) => void sp<{ say?: string }>(op, args).then((r) => (setMsg(r?.say ?? ""), load(true)), (e) => setMsg(errText(e)));
  if (!props.on) return null;
  return (
    <div className="sp-player" aria-label="Spotify now playing">
      {now ? (
        <>
          {art && <img className="sp-art" src={art} alt="" width={64} height={64} />}
          <div className="sp-np">
            <b>{now.title}</b>
            <small className="muted">{[now.artist, now.album].filter(Boolean).join(" · ")}{now.here ? "" : " · on another device"}</small>
          </div>
        </>
      ) : (
        <small className="muted">Nothing is playing on Spotify.</small>
      )}
      <div className="ac-chips" role="group" aria-label="Spotify controls">
        <button className="btn btn-sm" aria-label="Previous song" onClick={() => run("previous")}>⏮</button>
        <button className="btn btn-sm" aria-label={now?.playing ? "Pause" : "Play"} onClick={() => run(now?.playing ? "pause" : "resume")}>{now?.playing ? "⏸" : "▶"}</button>
        <button className="btn btn-sm" aria-label="Next song" onClick={() => run("next")}>⏭</button>
        {!props.compact && now && (
          <>
            <button className="btn btn-sm" onClick={() => run("like")}>Like</button>
            <button className="btn btn-sm" aria-pressed={now.shuffle} onClick={() => run("shuffle", { on: !now.shuffle })}>Shuffle {now.shuffle ? "on" : "off"}</button>
            <button className="btn btn-sm" onClick={() => run("repeat", { mode: now.repeat === "off" ? "context" : now.repeat === "context" ? "track" : "off" })}>Repeat {now.repeat === "track" ? "song" : now.repeat === "context" ? "on" : "off"}</button>
          </>
        )}
      </div>
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </div>
  );
}

function Playlists() {
  const [list, setList] = useState<SpPlaylist[] | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => void sp<SpPlaylist[]>("playlists").then(setList, (e) => setMsg(errText(e))), []);
  return (
    <div aria-label="Your playlists">
      {list === null && !msg && <small className="muted">Loading your playlists…</small>}
      {list?.length === 0 && <small className="muted">No playlists yet. Say “make a playlist called Road Trip”.</small>}
      {list && list.length > 0 && (
        <ul className="sp-lists">
          {list.slice(0, 50).map((p) => (
            <li key={p.id}>
              <span>{p.name} <small className="muted">· {p.count} songs</small></span>
              <button className="btn btn-sm" onClick={() => void sp<{ say?: string }>("play_uri", { uri: p.uri }).then((r) => setMsg(r?.say ?? ""), (e) => setMsg(errText(e)))}>Play</button>
            </li>
          ))}
        </ul>
      )}
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </div>
  );
}

/** The "Connect Spotify" walkthrough, the Client ID, the port and Connect / Disconnect. */
function Connect(props: { c: ReturnType<typeof useSpotify> }) {
  const { s, set, st, setSt, refresh } = props.c;
  const [id, setId] = useState(s.clientId);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => setId(s.clientId), [s.clientId]);
  const uri = redirectUri(s.port);
  const connect = async () => {
    if (!validClientId(id)) return setMsg("A Client ID is 32 letters and numbers. Copy it from your Spotify app's page.");
    set("clientId", id.trim());
    setBusy(true);
    setMsg("Your browser opened Spotify's sign-in. Allow it, then come back here.");
    try {
      setSt(await sp<SpStatus>("connect", { clientId: id.trim() }));
      setMsg("Connected.");
      const { refreshStatus } = await import("../../lib/spotify/runtime");
      await refreshStatus();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    await sp("disconnect").catch(() => {});
    await refresh();
    setMsg("Disconnected. The sign-in was forgotten on this PC.");
    const { refreshStatus } = await import("../../lib/spotify/runtime");
    await refreshStatus();
  };
  if (st?.connected)
    return (
      <>
        <Row label="Spotify" sub={`Connected${st.name ? ` as ${st.name}` : ""}. The sign-in is kept only on this PC.`}><button className="btn btn-sm" onClick={() => void disconnect()}>Disconnect</button></Row>
        {msg && <small className="muted ac-msg" role="status">{msg}</small>}
      </>
    );
  return (
    <div className="sp-connect">
      <ol className="sp-steps">
        <li>Open <b>developer.spotify.com/dashboard</b> and sign in with your Spotify Premium account.</li>
        <li>Click <b>Create app</b>. Any name works (for example “Argus”). Under <b>Which API/SDKs</b>, tick <b>Web API</b>.</li>
        <li>Under <b>Redirect URIs</b>, add exactly this address, then click Add and Save:</li>
      </ol>
      <div className="sp-uri">
        <code>{uri}</code>
        <button className="btn btn-sm" onClick={() => void navigator.clipboard?.writeText(uri).then(() => setMsg("Copied the redirect address."), () => {})}>Copy</button>
      </div>
      <ol className="sp-steps" start={4}>
        <li>Open the app's <b>Settings</b>, copy its <b>Client ID</b> and paste it here. No client secret is needed.</li>
        <li>Click <b>Connect</b> and allow Argus in the browser.</li>
      </ol>
      <Row label="Client ID"><input className="input cp-in p2-sel" value={id} onChange={(e) => setId(e.target.value.trim().slice(0, 40))} aria-label="Spotify Client ID" placeholder="32 letters and numbers" spellCheck={false} /></Row>
      <Row label="Port" sub="Only change this if 43117 is busy, and change the redirect address in your Spotify app to match."><input className="input cp-in p2-sel" type="number" min={1024} max={65535} value={s.port} aria-label="Spotify redirect port" onChange={(e) => set("port", Number(e.target.value) || 43117)} /></Row>
      <div className="ac-chips">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void connect()}>{busy ? "Waiting for Spotify…" : "Connect"}</button>
        {busy && <button className="btn btn-sm" onClick={() => void sp("cancel").catch(() => {})}>Cancel</button>}
      </div>
      <small className="muted">Spotify only lets apps control playback for Premium accounts. Argus controls the Spotify app on this PC only ({st?.pc || "this PC"}), never phones or speakers.</small>
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </div>
  );
}

function Switches(props: { c: ReturnType<typeof useSpotify> }) {
  const { s, set } = props.c;
  const [msg, setMsg] = useState("");
  const clearLog = async () => {
    if (!(await askYes("Clear the whole listening log? This can't be undone."))) return;
    const n = await sp<number>("log_clear").catch(() => 0);
    setMsg(`Cleared ${n} song${n === 1 ? "" : "s"} from the listening log.`);
  };
  return (
    <>
      <Row label="DJ announcements" sub="A short line when a song starts (Spotify lowers first)"><Toggle on={s.dj} onChange={(v) => set("dj", v)} label="DJ announcements" /></Row>
      <Row label="Lower Spotify while Argus talks" sub="While Argus listens or speaks, then back to where it was"><Toggle on={s.duckOn} onChange={(v) => set("duckOn", v)} label="Lower Spotify while Argus talks" /></Row>
      {s.duckOn && <Row label="Lowered to" sub={`${s.duck}% of its level`}><input type="range" min={0} max={90} step={5} value={s.duck} aria-label="Spotify level while lowered" onChange={(e) => set("duck", Number(e.target.value))} /></Row>}
      <Row label="Camera gestures" sub="Swipe to skip or go back, open palm to pause, thumbs up to like"><Toggle on={s.gestures} onChange={(v) => set("gestures", v)} label="Camera gestures for Spotify" /></Row>
      <Row label="Hands and gloves" sub="While hands on screen is on: middle-finger pinch and turn for volume, flick to skip"><Toggle on={s.hands} onChange={(v) => set("hands", v)} label="Hands and gloves for Spotify" /></Row>
      <Row label="Rings react to the beat" sub="Found on this PC's sound while Spotify plays"><Toggle on={s.beat} onChange={(v) => set("beat", v)} label="Rings react to the beat" /></Row>
      <Row label="Popup card on song change"><Toggle on={s.cards} onChange={(v) => set("cards", v)} label="Popup card on song change" /></Row>
      <Row label="HUD now-playing panel" sub="Album art and buttons in the full HUD"><Toggle on={s.hud} onChange={(v) => set("hud", v)} label="Spotify in the HUD" /></Row>
      <Row label="Listening log" sub="Remembers what played, only on this PC. Cleared with the day log too."><Toggle on={s.log} onChange={(v) => set("log", v)} label="Listening log" /></Row>
      <Row label="Clear the listening log"><button className="btn btn-sm" onClick={() => void clearLog()}>Clear</button></Row>
      <Row label="Device name" sub="Leave empty to use this PC's name"><input className="input cp-in p2-sel" value={s.device} onChange={(e) => set("device", e.target.value.slice(0, 64))} aria-label="Spotify device name" placeholder="This PC" /></Row>
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </>
  );
}

export function SpotifyShort() {
  const c = useSpotify();
  if (!c.ready) return null;
  return (
    <>
      <Row label="Spotify" sub={c.st?.connected ? `Connected${c.st.name ? ` as ${c.st.name}` : ""}` : "Not connected. Open All settings to connect."}><span /></Row>
      <Player on={!!c.st?.connected} compact />
    </>
  );
}

export function SpotifyFull() {
  const c = useSpotify();
  const on = !!c.st?.connected;
  return (
    <div className="ac-full">
      <h4>Connect Spotify</h4>
      <Connect c={c} />
      {on && (
        <>
          <h4>Now playing</h4>
          <Player on />
          <h4>Your playlists</h4>
          <Playlists />
        </>
      )}
      <h4>Settings</h4>
      <Switches c={c} />
      <small className="muted">Say “play Bohemian Rhapsody”, “play my Gym playlist”, “play the album Abbey Road”, “pause Spotify”, “shuffle on”, “skip ahead 30 seconds”, “queue Hotline Bling next”, “what's in my queue”, “like this song”, “add this to my Chill playlist”, “who sings this”, “what was that song I played yesterday afternoon”.</small>
    </div>
  );
}
