// Companion page → Games (camera Part 3): the eight camera games, Part 5's thirteen more (GamesMore.tsx), their settings (players, rock paper scissors
// brain, Simon difficulty, game view, game talk, camera speed) and the local scoreboard: wins, streaks, pixel
// trophies and today's challenge. Scores stay on this PC and never sync. Also in his right-click menu and by voice.
import { useEffect, useState } from "react";
import { NAVIGATE } from "../../lib/api";
import { GAMES_PANEL } from "../../lib/camera/events";
import { dailyFor, GAMES, gameName, parseScores, SCORES_KEY, TROPHIES, type Scores } from "../../lib/camera/games/scores";
import { useCameraPlus } from "../camera/usePlus";
import { useCameraSettings } from "../camera/useCamera";
import { useTrack } from "../camera/useTrack";
import { RETUNE_LABEL, type Retune } from "../../lib/camera/track/trackSettings";
import { PixelTrophy } from "../camera/PixelTrophy";
import { Panel, Row, Seg } from "./HomeParts";
import { GamesMore } from "./GamesMore";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const read = (): Scores => {
  try {
    return parseScores(localStorage.getItem(SCORES_KEY));
  } catch {
    return parseScores(null);
  }
};

export function GamesPanel() {
  const { p, set } = useCameraPlus();
  const { s } = useCameraSettings();
  const tr = useTrack();
  const [scores, setScores] = useState<Scores>(read);
  const [msg, setMsg] = useState("");
  const [glow, setGlow] = useState(false);
  useEffect(() => {
    const up = () => setScores(read());
    const show = () => {
      setGlow(true);
      document.getElementById("cp-games")?.scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => setGlow(false), 2500);
    };
    window.addEventListener(SCORES_KEY, up);
    window.addEventListener(GAMES_PANEL, show);
    return () => (window.removeEventListener(SCORES_KEY, up), window.removeEventListener(GAMES_PANEL, show));
  }, []);
  const play = async (id: string) => {
    setMsg("");
    const why = await (await import("../../lib/camera/games/host")).startGame(id);
    if (why) setMsg(why);
  };
  const off = s.when.games === "off";
  const d = dailyFor(today());
  const done = scores.daily.day === today() && scores.daily.done;
  const tiles = GAMES.filter((g) => g.kind === "camera" && g.id !== "draw");
  return (
    <div id="cp-games" className={glow ? "cp-glow" : ""}>
      <Panel title="Games" right="games with CRT Bot">
        <p className="muted small">
          Today's challenge: <b>{d.text}</b> {done ? "· done!" : ""}
        </p>
        <small className="muted">Camera games</small>
        <div className="cp-btns cp-games">
          {tiles.map((g) => {
            const st = scores.games[g.id];
            return (
              <button key={g.id} className="btn btn-sm" disabled={off} onClick={() => void play(g.id)} title={st ? `Played ${st.played} · won ${st.won} · best streak ${st.bestStreak}${st.best !== null ? ` · best ${st.best}` : ""}` : "Not played yet"}>
                {g.name}
              </button>
            );
          })}
          <span className="cp-btns">
            <button className="btn btn-sm" disabled={off} onClick={() => void play("draw:shapes")}>Draw: shapes</button>
            <button className="btn btn-sm" disabled={off} onClick={() => void play("draw:letters")}>Draw: letters</button>
            <button className="btn btn-sm" disabled={off} onClick={() => void play("draw:doodle")}>Doodle</button>
            <button className="btn btn-sm" disabled={off} onClick={() => void play("draw:commands")}>Air commands</button>
          </span>
        </div>
        {off && (
          <p className="muted small">
            Camera games are off.{" "}
            <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "camera" }))}>Turn them on in Camera, Settings</button>
          </p>
        )}
        {msg && <p className="muted small" role="status">{msg}</p>}
        <GamesMore scores={scores} camOff={off} play={(id) => void play(id)} />
        <p className="muted small">Or say “let's play rock paper scissors”, “quiz me on history”, “tic tac toe” or “hangman by voice”, or right-click CRT Bot → Games. Say “stop the game” to end one.</p>
        <Row label="Players" sub="Two people in view: he referees rock paper scissors, the staring contest and reaction speed">
          <Seg label="Players" value={p.players} onChange={(v) => set("players", v)} options={[[1, "Just me"], [2, "Two players"]]} />
        </Row>
        <Row label="Rock paper scissors brain">
          <Seg label="Rock paper scissors brain" value={p.rpsBrain} onChange={(v) => set("rpsBrain", v)} options={[["fair", "Fair"], ["smart", "Smart (learns you)"], ["cheeky", "Cheeky (peeks)"]]} />
        </Row>
        <Row label="Simon says">
          <Seg label="Simon says difficulty" value={p.simon} onChange={(v) => set("simon", v)} options={[["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]} />
        </Row>
        <Row label="Game view">
          <Seg label="Game view" value={p.gameView} onChange={(v) => set("gameView", v)} options={[["card", "Small game card"], ["window", "Full game window"], ["him", "Just him"]]} />
        </Row>
        <Row label="Game talk">
          <Seg label="Game talk" value={p.gameTalk} onChange={(v) => set("gameTalk", v)} options={[["hype", "Hype"], ["chill", "Chill"], ["silent", "Silent (bubbles)"]]} />
        </Row>
        <Row label="Air pen down" sub="Drawing games: index finger up, or a pinch">
          <Seg label="Air pen down" value={tr.t.pen} onChange={(v) => tr.set("pen", v)} options={[["point", "Index finger up"], ["pinch", "Pinch"]]} />
        </Row>
        <Row label="Auto-improver" sub="Learns your hands from games, calibration and corrections (local, never synced)">
          <Seg label="Auto-improver" value={tr.t.learn ? tr.t.retune : "off"} onChange={(v) => (v === "off" ? tr.set("learn", false) : (tr.set("learn", true), tr.set("retune", v as Retune)))} options={[["off", "Off"], ["game", RETUNE_LABEL.game], ["nightly", RETUNE_LABEL.nightly], ["both", RETUNE_LABEL.both]]} />
        </Row>
        <Row label="Teach me your hand" sub="About 30 seconds; runs once on its own before your first hand game">
          <button className="btn btn-sm" disabled={off} onClick={() => void play("calibrate")}>Calibrate</button>
        </Row>
        <Row label="Camera speed in games">
          <Seg label="Camera speed in games" value={p.gameSpeed} onChange={(v) => set("gameSpeed", v)} options={[["full", "Full speed"], ["balanced", "Balanced"], ["light", "Light"]]} />
        </Row>
        <div className="cp-trophies" aria-label="Trophies">
          {TROPHIES.map((t) => (
            <span key={t.id} className="cp-trophy" title={`${t.name}: ${t.how}${scores.trophies[t.id] ? ` (earned ${scores.trophies[t.id]})` : ""}`}>
              <PixelTrophy on={!!scores.trophies[t.id]} size={18} title={t.name} />
            </span>
          ))}
        </div>
        <p className="muted small">
          {Object.entries(scores.games).filter(([, g]) => g?.played).map(([id, g]) => `${gameName(id)}: ${g?.won ?? 0} won of ${g?.played ?? 0}${g?.streak ? `, streak ${g.streak}` : ""}`).join(" · ") || "No games played yet."} Scores stay on this PC.
        </p>
      </Panel>
    </div>
  );
}
