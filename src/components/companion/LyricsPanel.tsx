// The Companion page's "Lyrics and captions" settings (owner, 2026-12-26): when they show, the karaoke line or
// scrolling captions, singing along, and who goes first when voice control and captions both need the speech model.
// Every control saves a `companion.*` setting at once; the desktop companion follows live.
import type { CompanionSettings } from "../../lib/companion/settings";
import { Options, Row, Seg, Toggle, type SetFn } from "./HomeParts";

/** Runs a lyrics voice command (opens the companion first when it's off). */
const run = (arg: string) => void import("../../lib/companion/opsLyrics").then((m) => m.runLyrics(arg)).catch(() => {});

export function LyricsPanel(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  const off = s.lyricsWhen === "off";
  return (
    <div className="cp-col">
      <Options
        label="When"
        value={s.lyricsWhen}
        onChange={(v) => set("lyricsWhen", v)}
        options={[
          ["off", "Off", "Never shows lyrics or captions"],
          ["ask", "When I ask", "Say “show the lyrics” or “caption this”"],
          ["music", "Automatically for music", "Lyrics whenever a song plays"],
          ["all", "Automatically for music and videos", "Lyrics for songs, live captions for videos"],
        ]}
      />
      <Row label="Display">
        <Seg label="Display" value={s.lyricsStyle} onChange={(v) => set("lyricsStyle", v)} options={[["karaoke", "Karaoke line"], ["scroll", "Scrolling captions"]]} />
      </Row>
      <Row label="Text box size" sub={`${s.lyricsSize}% · how big the lyrics and captions box and its text are`}>
        <input type="range" min={100} max={250} step={10} value={s.lyricsSize} onChange={(e) => set("lyricsSize", Number(e.target.value))} aria-label="Lyrics box size" />
      </Row>
      <Row label="Sing along" sub="He mouths the words; his music moves keep going">
        <Toggle on={s.lyricsSing} onChange={(v) => set("lyricsSing", v)} label="Sing along" />
      </Row>
      <Row label="Sharing the speech model" sub={s.lyricsShare === "voice" ? "Captions pause while you talk to him" : "Captions keep going; voice commands may wait a moment"}>
        <Seg label="Sharing the speech model" value={s.lyricsShare} onChange={(v) => set("lyricsShare", v)} options={[["voice", "Voice first"], ["captions", "Captions first"]]} />
      </Row>
      <Row label="Try it" sub={off ? "Turn lyrics and captions on above first" : "Shows in his bubble"}>
        <span className="cp-btns">
          <button className="btn btn-sm" disabled={off} onClick={() => run("show")}>Show lyrics</button>
          <button className="btn btn-sm" disabled={off} onClick={() => run("captions")}>Caption this</button>
          <button className="btn btn-sm" onClick={() => run("stop")}>Stop</button>
        </span>
      </Row>
      <p className="muted small">
        Looks up lyrics online by song title (LRCLIB): only the song’s title, artist, album and length are sent, and never in offline mode. Captions turn the PC’s sound into words with the local speech model on this computer; the sound never leaves it.
      </p>
    </div>
  );
}
