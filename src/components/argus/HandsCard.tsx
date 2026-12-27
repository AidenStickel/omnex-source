// Companion page P2: the "Hands and games" card (Argus answers 6 and 12, spec 2026-12-27-argus-jarvis.md). How
// Argus operates apps (fully on its own / ask before risky steps / just explain), the stops (say "stop", Esc,
// mouse to a corner), the local model and pictures, and games: the library from Steam, Epic, Riot, the EA app and
// GOG Galaxy with Launch buttons, in-game voice, Discord's keys and the FPS tool. The hard limits have no switch.
// Loaded only when the Companion page shows (lazy).
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../lib/api";
import { cleanKeys, decodeHands, encodeHands, HANDS_DEFAULTS, HANDS_KEYS, MODES, type HandsMode, type HandsSettings } from "../../lib/argus/hands/settings";
import { storeLabel, type GameRow } from "../../lib/argus/hands/games";
import { Check, Options, Row, Toggle } from "../companion/HomeParts";
import { Sel } from "../companion/p2/P2Parts";

const LIMITS = "Always stops and hands it to you: passwords and payment details, buying, sending or posting, deleting, and Windows permission prompts.";
const SAY = ["Argus, rename these files", "Find the Bluetooth setting", "Fill in this form", "Tell me how to change my wallpaper", "Stop", "Launch Valorant", "Start my last game", "What games do I have", "Record that", "Mute Discord", "What's my FPS"];

function useHands() {
  const [s, setS] = useState<HandsSettings>(HANDS_DEFAULTS);
  useEffect(() => void api.settingsAll().then((raw) => setS(decodeHands(raw))).catch(() => {}), []);
  const set = useCallback(<K extends keyof HandsSettings>(k: K, v: HandsSettings[K]) => {
    setS((p) => ({ ...p, [k]: v }));
    void api.settingsSet(HANDS_KEYS[k], encodeHands(k, v)).catch(() => {});
  }, []);
  return { s, set };
}

function useGames() {
  const [games, setGames] = useState<GameRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback((refresh: boolean) => {
    setBusy(true);
    void invoke<GameRow[]>("argus_games_list", { refresh }).then(setGames).catch(() => setGames([])).finally(() => setBusy(false));
  }, []);
  useEffect(() => load(false), [load]);
  return { games, busy, load };
}

const short = MODES.map(([v, t]) => [v, t] as [HandsMode, string]);

export function HandsShort() {
  const { s, set } = useHands();
  const { games, busy, load } = useGames();
  return (
    <>
      <Row label="On screen"><Sel label="How Argus operates apps" value={s.mode} onChange={(v) => set("mode", v as HandsMode)} options={short} /></Row>
      <Row label="Find in pictures" sub="Local AI, when a control has no name"><Toggle on={s.vision} onChange={(v) => set("vision", v)} label="Find things in pictures" /></Row>
      <Row label="Games" sub={games === null ? "Looking…" : `${games.length} found`}><button className="btn btn-sm" disabled={busy} onClick={() => load(true)}>{busy ? "Scanning…" : "Rescan"}</button></Row>
      <small className="muted">Stop it any time: say “stop”, press Esc or fling the mouse to a screen corner.</small>
    </>
  );
}

function KeysInput(props: { value: string; label: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(props.value);
  useEffect(() => setV(props.value), [props.value]);
  const ok = cleanKeys(v) !== null;
  return <input className={"input cp-in p2-sel" + (ok ? "" : " bad")} value={v} aria-label={props.label} onChange={(e) => setV(e.target.value)} onBlur={() => ok && props.onSave(cleanKeys(v)!)} title="Like ctrl+shift+m" />;
}

export function HandsFull() {
  const { s, set } = useHands();
  const { games, busy, load } = useGames();
  const [msg, setMsg] = useState("");
  const launch = (g: GameRow) => void invoke<{ name: string }>("argus_games_launch", { id: g.id }).then((r) => setMsg(`Launching ${r.name}.`)).catch((e) => setMsg(String(e?.message ?? e)));
  return (
    <>
      <h4>Operating apps on screen</h4>
      <Options label="How Argus operates apps" value={s.mode} onChange={(v) => set("mode", v)} options={MODES} />
      <p className="muted small">{LIMITS} While it works, a banner at the top of the screen says so.</p>
      <h4>Stopping it</h4>
      <Check on={s.escStop} label="Esc stops it" onChange={(v) => set("escStop", v)} />
      <Check on={s.cornerStop} label="Flinging the mouse into a screen corner stops it" onChange={(v) => set("cornerStop", v)} />
      <p className="muted small">Saying “stop” always works.</p>
      <h4>How it sees</h4>
      <Row label="Find in pictures" sub="It reads controls with Windows UI Automation first; a screenshot goes to the local AI only when that fails, and is never saved"><Toggle on={s.vision} onChange={(v) => set("vision", v)} label="Find things in pictures" /></Row>
      <Row label="Local model" sub="Plans each step and reads pictures"><input className="input cp-in p2-sel" value={s.model} onChange={(e) => set("model", e.target.value.trim())} aria-label="Local model" placeholder={HANDS_DEFAULTS.model} /></Row>
      <Row label="Most steps" sub="For one task, then it stops and says where it got to"><Sel label="Most steps" value={s.maxSteps} onChange={(v) => set("maxSteps", v)} options={[10, 15, 25, 40].map((n) => [n, String(n)] as [number, string])} /></Row>
      <h4>Games</h4>
      <Row label="In-game voice" sub="“Record that”, “screenshot”, “mute Discord”, “what's my FPS”"><Toggle on={s.gameVoice} onChange={(v) => set("gameVoice", v)} label="In-game voice" /></Row>
      <Row label="Discord mute key" sub="Discord → Settings → Keybinds"><KeysInput value={s.discordMute} label="Discord mute key" onSave={(v) => set("discordMute", v)} /></Row>
      <Row label="Discord deafen key"><KeysInput value={s.discordDeafen} label="Discord deafen key" onSave={(v) => set("discordDeafen", v)} /></Row>
      <Row label="FPS tool" sub="PresentMon's path; empty = look for it"><input className="input cp-in p2-sel" value={s.fpsTool} onChange={(e) => set("fpsTool", e.target.value)} aria-label="FPS tool" placeholder="PresentMon" /></Row>
      <Row label="Your games" sub="Steam, Epic, Riot, EA app, GOG Galaxy"><button className="btn btn-sm" disabled={busy} onClick={() => load(true)}>{busy ? "Scanning…" : "Rescan"}</button></Row>
      {games && games.length === 0 && <p className="muted small">No games found yet.</p>}
      {games && games.length > 0 && (
        <ul className="cp-list" aria-label="Your games">
          {games.map((g) => (
            <li key={g.id}><span className="grow">{g.name} <small className="muted">· {storeLabel(g.store)}</small></span> <button className="btn btn-sm" onClick={() => launch(g)}>Launch</button></li>
          ))}
        </ul>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
      <h4>Try saying</h4>
      <ul className="muted small">{SAY.map((t) => <li key={t}>“{t}”</li>)}</ul>
    </>
  );
}
