// Companion page P2: the Games card (camera games with CRT Bot). Quick play buttons and today's challenge; the full
// Games panel (every game, scores, trophies, settings) opens from "All settings".
import { useState } from "react";
import { dailyFor } from "../../../lib/camera/games/scores";
import { useCameraSettings } from "../../camera/useCamera";

const QUICK: [string, string][] = [["rps", "Rock paper scissors"], ["simon", "Simon says"], ["stare", "Staring contest"]];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function GamesShort(props: { onMore: () => void }) {
  const { s } = useCameraSettings();
  const [msg, setMsg] = useState("");
  const off = s.when.games === "off";
  const play = async (id: string) => {
    setMsg("");
    const why = await (await import("../../../lib/camera/games/host")).startGame(id);
    if (why) setMsg(why);
  };
  return (
    <>
      <small className="muted">Today: {dailyFor(today()).text}</small>
      <div className="cp-btns cp-games">
        {QUICK.map(([id, label]) => (
          <button key={id} className="btn btn-sm" disabled={off} onClick={() => void play(id)}>{label}</button>
        ))}
        <button className="btn btn-sm" onClick={props.onMore}>More games…</button>
      </div>
      {off && <small className="muted">Camera games are off (Camera page, Settings).</small>}
      {msg && <small className="muted">{msg}</small>}
    </>
  );
}
