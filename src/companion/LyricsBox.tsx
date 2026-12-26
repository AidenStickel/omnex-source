// Lyrics and captions in the companion's bubble: a karaoke line (the word being sung lit, the next line faded) or
// scrolling lines (the newest bright). Clicks pass through it. The words come from lyrics.ts.
import type { LyricsView } from "./lyrics";
import { lyricsBoxH, lyricsFont } from "./lyricsSize";

/** Room the box takes above the character (px) at a size, so the voice bubble can sit on top of it (captions first). */
export const lyricsH = (size = 160) => lyricsBoxH(size);

/** There's something to show. */
export const lyricsShown = (v: LyricsView | undefined): v is LyricsView => !!v && v.mode !== "off" && !!(v.words.length || v.lines.length || v.note || v.next);

export function LyricsBox(props: { v: LyricsView; bottom: number; size?: number }) {
  const { v } = props;
  if (!lyricsShown(v)) return null;
  const label = v.mode === "lyrics" ? "Lyrics" : "Captions";
  return (
    <div className={`cw-lyrics cw-lyrics-${v.style}`} style={{ bottom: props.bottom, fontSize: lyricsFont(props.size ?? 160), maxHeight: lyricsBoxH(props.size ?? 160) - 4 }} role="status" aria-live="off" aria-label={label}>
      {v.lines.map((l, i) => (
        <div key={`${i}:${l}`} className={"cw-ly-line" + (i === v.lines.length - 1 && !v.words.length ? " now" : "")}>{l}</div>
      ))}
      {v.words.length > 0 && (
        <div className="cw-ly-line now">
          {v.words.map((w, i) => (
            <span key={i} className={i === v.lit ? "on" : i < v.lit ? "done" : ""}>{w} </span>
          ))}
        </div>
      )}
      {v.note && <div className="cw-ly-note">{v.note}</div>}
      {v.next && <div className="cw-ly-next">{v.next}</div>}
    </div>
  );
}
