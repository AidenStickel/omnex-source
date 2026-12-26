// Companion page → Games, Part 5: the thirteen new games in three groups (word and trivia, brain and puzzle, camera
// and body), how to play (on screen or voice only), the opponent strength, the trivia topic, who thinks in 20
// questions, and the local leaderboards (top ten and this week's record per game; this PC only). Word and puzzle
// games work with camera games off; camera and body games need them on.
import { useEffect, useState } from "react";
import { GAMES, type GameId, type GameKind, type Scores } from "../../lib/camera/games/scores";
import { board, weekBest, weekOf } from "../../lib/camera/games/leaders";
import { onTune, tune, tuneValues, type TuneKey } from "../../lib/companion/tune";
import { Row, Seg } from "./HomeParts";

const GROUPS: [GameKind, string][] = [["word", "Word and trivia"], ["puzzle", "Brain and puzzle"], ["body", "Camera and body"]];
/** Games that play well with no screen. */
const VOICE_OK = new Set<string>(["trivia", "song", "hangman", "chain", "riddle", "twenty", "sprint"]);
const TOPICS: [string, string][] = [["all", "Everything"], ["science", "Science"], ["geography", "Geography"], ["history", "History"], ["nature", "Nature"], ["culture", "Books and film"], ["music", "Music"], ["sports", "Sports"], ["food", "Food"], ["tech", "Tech"], ["wiki", "My wikis"], ["projects", "My projects"]];

function useTune<K extends TuneKey>(key: K): [string, (v: string) => void] {
  const [v, setV] = useState(String(tune(key)));
  useEffect(() => onTune(() => setV(String(tune(key)))), [key]);
  const set = (nv: string) => {
    setV(nv);
    void import("../../lib/companion/tuneLive").then((m) => m.saveTune({ ...tuneValues(), [key]: nv }));
  };
  return [v, set];
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function GamesMore(props: { scores: Scores; camOff: boolean; play: (id: string) => void }) {
  const [voice, setVoice] = useState<"screen" | "voice">("screen");
  const [strength, setStrength] = useTune("game.strength");
  const [topic, setTopic] = useTune("game.trivia.topic");
  const [who, setWho] = useTune("game.twenty.who");
  const [lb, setLb] = useState<GameId>("trivia");
  const start = (id: string) => props.play(voice === "voice" && VOICE_OK.has(id.split(":")[0]) ? `${id}:voice` : id);
  const top = board(props.scores, lb).slice(0, 5);
  const wk = weekBest(props.scores, lb, weekOf(today()));
  return (
    <>
      {GROUPS.map(([kind, label]) => (
        <div key={kind} className="cp-games-group">
          <small className="muted">{label}</small>
          <div className="cp-btns cp-games">
            {GAMES.filter((g) => g.kind === kind).map((g) => {
              const st = props.scores.games[g.id];
              const off = g.cam === "need" && props.camOff;
              return (
                <button key={g.id} className="btn btn-sm" disabled={off || (voice === "voice" && !VOICE_OK.has(g.id))} onClick={() => start(g.id === "twenty" ? `twenty:${who}` : g.id)} title={st ? `Played ${st.played} · won ${st.won}${st.best !== null ? ` · best ${st.best}` : ""}` : "Not played yet"}>
                  {g.name}
                </button>
              );
            })}
            {kind === "body" && (
              <button className="btn btn-sm" disabled={props.camOff || voice === "voice"} onClick={() => start("dance:freeze")}>
                Freeze dance
              </button>
            )}
          </div>
        </div>
      ))}
      <Row label="Play" sub="Voice only: no card or window, he reads everything out and listens for your answers (trivia and word games)">
        <Seg label="Play" value={voice} onChange={setVoice} options={[["screen", "On screen"], ["voice", "Voice only"]]} />
      </Row>
      <Row label="Opponent strength" sub="Adaptive learns from your results and keeps games close">
        <Seg label="Opponent strength" value={strength} onChange={setStrength} options={[["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"], ["adaptive", "Adaptive"]]} />
      </Row>
      <Row label="Trivia topic" sub="My wikis uses your Library's offline wikis; my projects uses your projects and Omnex's releases">
        <select className="input cp-in" value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Trivia topic">
          {TOPICS.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </Row>
      <Row label="20 questions">
        <Seg label="20 questions" value={who} onChange={setWho} options={[["him", "He thinks, you ask"], ["you", "You think, he asks"]]} />
      </Row>
      <Row label="Leaderboard" sub="Top five and this week's record. Two players show by name. This PC only.">
        <select className="input cp-in" value={lb} onChange={(e) => setLb(e.target.value as GameId)} aria-label="Leaderboard game">
          {GAMES.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </Row>
      <p className="muted small" aria-label="Leaderboard">
        {top.length ? top.map((e, i) => `${i + 1}. ${e.score} (${e.who}, ${e.day})`).join(" · ") : "No scores yet."}
        {wk !== null ? ` · This week's record: ${wk}` : ""}
      </p>
    </>
  );
}
