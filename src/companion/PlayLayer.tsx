// Part 1d's pieces in the companion window: the right-click radial menu, the file-drop question, the toy it plays
// with, and the pixel snack you can drag onto it. Every piece that takes the mouse has the `cw-solid` class, so the
// window lets clicks through everywhere else (CompanionWindow's solidRects).
import { GAMES_RING, HOLO_RADIAL, PLAY_RING, PUZZLES_RING, RADIAL, radialLayout, WORDS_RING } from "../lib/companion/interact";
import type { CompanionRuntime } from "./runtime";
import { tune } from "../lib/companion/tune";
import "./play.css";

export function PlayLayer(props: { rt: CompanionRuntime; w: number; h: number; stage: number }) {
  const { rt, w, h, stage } = props;
  const tv = rt.toys.view;
  const pv = rt.play.view;
  const holo = rt.isHolo();
  const cx = w / 2;
  const cy = h - stage * (holo ? 0.5 : 0.42);
  // Argus's menu has no play, games, pet or feed (it is a serious assistant).
  const base = holo ? HOLO_RADIAL : tv.radial === "play" ? PLAY_RING : tv.radial === "games" ? GAMES_RING : tv.radial === "words" ? WORDS_RING : tv.radial === "puzzles" ? PUZZLES_RING : RADIAL;
  // The mic item says what a click does now.
  const items = base.map((it) => (it.id === "mute" && rt.voice?.muted ? { id: "unmute", label: "Unmute mic" } : it));
  const gamesRing = tv.radial === "games" || tv.radial === "words" || tv.radial === "puzzles";
  const spots = radialLayout(items.length, Math.max(tune(gamesRing ? "toys.gamesRadiusPx" : "toys.menuRadiusPx"), stage * 0.5));
  return (
    <>
      {tv.toy && (
        <div
          className={`cw-toy cw-toy-${tv.toy.kind} cw-solid`}
          style={{ left: tv.toy.x - 8, top: tv.toy.y - 16 }}
          onPointerDown={(e) => rt.toys.toyDown(e.nativeEvent)}
          onPointerMove={(e) => rt.toys.toyMove(e.nativeEvent)}
          onPointerUp={() => rt.toys.toyUp()}
          aria-label={tv.toy.kind === "ball" ? "Ball" : "Ball of yarn"}
        />
      )}
      {pv.snack && (
        <div
          className="cw-snack cw-solid"
          style={{ left: pv.snack.x - 8, top: pv.snack.y - 8 }}
          onPointerDown={(e) => rt.play.snackDown(e.nativeEvent)}
          onPointerMove={(e) => rt.play.snackMove(e.nativeEvent)}
          onPointerUp={() => rt.play.snackUp()}
          aria-label="A pixel snack: drag it onto the companion"
          title="Drag me onto CRT Bot"
        />
      )}
      {tv.radial && (
        <div className="cw-radial" role="menu" aria-label="Companion menu">
          {items.map((it, i) => (
            <button key={it.id} role="menuitem" className="cw-rad cw-solid" style={{ left: cx + spots[i].x, top: cy + spots[i].y }} onClick={() => rt.toys.radial(it.id)}>
              {it.label}
            </button>
          ))}
          <button className="cw-rad cw-rad-x cw-solid" style={{ left: cx, top: cy }} onClick={() => rt.toys.closeRadial()} aria-label="Close the menu">
            ×
          </button>
        </div>
      )}
      {tv.drop && (
        <div className="cw-drop cw-solid" role="dialog" aria-label={`What should I do with ${tv.drop.name}?`} style={{ bottom: stage + 8 }}>
          <b title={tv.drop.path}>{tv.drop.name}</b>
          <div className="cw-drop-btns">
            {rt.toys.dropChoices.map((c) => (
              <button key={c.id} onClick={() => rt.toys.dropChoice(c.id)}>
                {c.label}
              </button>
            ))}
            <button className="cw-drop-no" onClick={() => rt.toys.dropChoice("cancel")}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
