// Lyrics and captions in the companion's bubble, the companion window's side (owner, 2026-12-26). Every second it
// reads what's playing (lyrics_now_playing); when lyrics are wanted it looks the song up once (LRCLIB through
// lyrics_lookup) and times the lines to the music; otherwise it runs live captions of the PC's sound (lyrics_captions,
// the local whisper server) and shows the new words. It mouths and sings along to the lyrics (runtime.ts reads
// mouth()); the music moves keep going. Voice first pauses captions while you talk to him. The decisions are pure
// in lyricsPlan.ts, the timing in lrc.ts.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { VOICE_EVENT, type VoicePayload } from "../lib/companion/events";
import { captionLines, cleanTrack, karaoke, lyricClock, mouthAt, parseLrc, scrollAt, type LrcLine } from "../lib/companion/lrc";
import { captionsPaused, pickMode, type Lookup, type LyricsAsk, type LyricsMode } from "../lib/companion/lyricsPlan";
import { tune } from "../lib/companion/tune";
import type { CompanionRuntime } from "./runtime";

interface Track { title: string; artist: string; album: string; durationMs: number; positionMs: number; playing: boolean; app: string }
interface Hit { track: string; artist: string; synced: string | null; plain: string | null; instrumental: boolean }

export interface LyricsView {
  mode: LyricsMode;
  style: "karaoke" | "scroll";
  /** Karaoke: the current line's words, the one being sung, the next line (faded). */
  words: string[];
  lit: number;
  next: string;
  /** Scrolling lyrics or captions: the last lines, newest last. */
  lines: string[];
  /** A short note instead of words (an instrumental break, "listening…", a problem). */
  note: string;
}

export const NO_LYRICS: LyricsView = { mode: "off", style: "karaoke", words: [], lit: -1, next: "", lines: [], note: "" };
// The timings, sizes and notes are Tune everything tunables (tune/talk2.ts, "lyrics.*"), read when used: asked-for
// lyrics end after "lyrics.idleSecs" with nothing playing or heard, captions fade after "lyrics.captionFadeMs" with no
// new words, and he sings "lyrics.singLeadMs" ahead of the stamp, the way people do.

export class Lyrics {
  view: LyricsView = NO_LYRICS;
  private asked: LyricsAsk = "";
  private active = 0;
  private stoppedKey = "";
  private track: Track | null = null;
  private trackAt = 0;
  private key = "";
  private lookup: Lookup = "none";
  private lrc: LrcLine[] = [];
  private instrumental = false;
  private captions = false;
  private capText = "";
  private capAt = 0;
  private note = "";
  private noteUntil = 0;
  private paused = false;
  private resume = 0;
  private timers: number[] = [];
  private un: Promise<UnlistenFn>[] = [];
  private polling = false;
  /** Spotify's exact track, used for the lookup while it matches what plays. */
  private exact: { title: string; artist: string; album: string; durationMs: number } | null = null;

  constructor(private rt: CompanionRuntime) {}

  private get s() {
    return this.rt.s;
  }

  /** Settings loaded or changed. */
  loaded() {
    if (!this.timers.length) {
      this.un.push(
        listen<VoicePayload>(VOICE_EVENT, (e) => this.onVoice(e.payload)),
        listen<{ text?: string; error?: string }>("omnex://captions", (e) => this.onCaption(e.payload)),
      );
      this.timers.push(window.setInterval(() => void this.poll(), 1000), window.setInterval(() => this.paint(), 120));
    }
    if (this.s.lyricsWhen === "off") this.asked = "";
    void this.poll();
  }

  stop() {
    this.timers.forEach((t) => window.clearInterval(t));
    this.timers = [];
    this.un.forEach((u) => void u.then((f) => f()));
    this.un = [];
    if (this.captions) void invoke("lyrics_captions", { op: "stop" }).catch(() => {});
    this.captions = false;
  }

  /** Voice commands: "show the lyrics", "caption this", "stop captions". */
  tell(op: string, arg0: string): boolean {
    if (op !== "lyrics") return false;
    // "exact:{…}": Spotify's exact track for the lookup (spotify/runtime.ts exactTrack), then as "show".
    let arg = arg0;
    if (arg.startsWith("exact:")) {
      try {
        const x = JSON.parse(arg.slice(6)) as { title?: unknown; artist?: unknown; album?: unknown; durationMs?: unknown };
        this.exact = typeof x.title === "string" && x.title ? { title: x.title, artist: String(x.artist ?? ""), album: String(x.album ?? ""), durationMs: Number(x.durationMs) || 0 } : null;
      } catch {
        this.exact = null;
      }
      this.key = ""; // look it up again with the exact track
      arg = "show";
    }
    if (arg === "stop") {
      this.asked = "";
      this.stoppedKey = this.key || "-";
    } else {
      this.asked = arg === "captions" ? "captions" : "lyrics";
      this.stoppedKey = "";
      this.active = Date.now();
    }
    void this.poll();
    return true;
  }

  /** How open his mouth is while he sings along (0 = not singing). */
  mouth(): number {
    if (this.view.mode !== "lyrics" || !this.s.lyricsSing || !this.track?.playing) return 0;
    return mouthAt(this.lrc, lyricClock(this.pos()) + tune("lyrics.singLeadMs"));
  }

  private pos() {
    const t = this.track;
    return t ? t.positionMs + (t.playing ? performance.now() - this.trackAt : 0) : 0;
  }

  private wanted() {
    return this.s.lyricsWhen === "music" || this.s.lyricsWhen === "all" || this.asked !== "";
  }

  private async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      if (this.s.lyricsWhen !== "off" && this.wanted()) {
        const np = await invoke<{ track: Track | null }>("lyrics_now_playing").catch(() => null);
        this.track = np?.track ?? null;
        this.trackAt = performance.now();
        if (this.track?.playing) this.active = Date.now();
        await this.songChanged();
      } else this.track = null;
      if (this.asked && Date.now() - Math.max(this.active, this.capAt) > tune("lyrics.idleSecs") * 1000) this.asked = "";
      const mode = pickMode({ when: this.s.lyricsWhen, asked: this.asked, playing: !!this.track?.playing, lookup: this.lookup, stopped: !!this.stoppedKey && this.stoppedKey === (this.key || "-") });
      this.setCaptions(mode === "captions");
      this.paint(mode);
    } finally {
      this.polling = false;
    }
  }

  private async songChanged() {
    const t = this.track;
    const c = t ? cleanTrack(t.title, t.artist) : null;
    const key = c?.title ? `${c.title}|${c.artist}|${Math.round((t?.durationMs ?? 0) / 1000)}`.toLowerCase() : "";
    if (key === this.key) return;
    this.key = key;
    this.lrc = [];
    this.instrumental = false;
    this.lookup = "none";
    if (this.stoppedKey && this.stoppedKey !== "-") this.stoppedKey = "";
    if (!t || !c?.title) return;
    this.lookup = "pending";
    const ask = (title: string, artist: string) => invoke<Hit | null>("lyrics_lookup", { title, artist, album: t.album, durationSecs: Math.round(t.durationMs / 1000), cacheOnly: false }).catch(() => null);
    // Spotify's exact track first, while it's this song.
    const x = this.exact && this.exact.title.toLowerCase() === t.title.toLowerCase() ? this.exact : null;
    if (!x) this.exact = null;
    const ex = x ? await invoke<Hit | null>("lyrics_lookup", { title: x.title, artist: x.artist, album: x.album || t.album, durationSecs: Math.round((x.durationMs || t.durationMs) / 1000), cacheOnly: false }).catch(() => null) : null;
    if (key !== this.key) return;
    if (ex?.synced || ex?.instrumental) {
      this.lrc = ex.synced ? parseLrc(ex.synced) : [];
      this.instrumental = !!ex.instrumental && !this.lrc.length;
      this.lookup = "found";
      return;
    }
    // The player's own title first: Spotify's is exact ("(feat. …)" included) and finds this very cut of the song;
    // the cleaned-up title (for video-style titles) only when that finds nothing. Live 2026-12-26: looking up the
    // cleaned title matched another cut of the song and the lyrics ran out of sync.
    let hit = t.title !== c.title || t.artist !== c.artist ? await ask(t.title, t.artist) : null;
    if (key !== this.key) return;
    if (!hit?.synced && !hit?.instrumental) hit = await ask(c.title, c.artist);
    if (key !== this.key) return; // the song changed while looking it up
    this.lrc = hit?.synced ? parseLrc(hit.synced) : [];
    this.instrumental = !!hit?.instrumental && !this.lrc.length;
    this.lookup = this.lrc.length || this.instrumental ? "found" : "missing";
  }

  private setCaptions(on: boolean) {
    if (on === this.captions) return;
    this.captions = on;
    this.capText = "";
    this.capAt = on ? Date.now() : this.capAt;
    if (on) this.flash(tune("lyrics.note.listening"), tune("lyrics.listeningMs"));
    void invoke("lyrics_captions", { op: on ? "start" : "stop" }).catch(() => {});
    if (on) this.paused = false;
  }

  private onCaption(p: { text?: string; error?: string }) {
    if (!this.captions) return;
    if (p.error) {
      this.flash(/speech server|whisper|answered/i.test(p.error) ? tune("lyrics.note.needServer") : p.error, tune("lyrics.errorMs"));
      return;
    }
    if (!p.text) return;
    this.capText = `${this.capText} ${p.text}`.trim().split(/\s+/).slice(-60).join(" ");
    this.capAt = Date.now();
    this.noteUntil = 0;
  }

  /** Voice first: captions pause while you talk to him and pick up a moment after. */
  private onVoice(v: VoicePayload) {
    const want = captionsPaused(this.s.lyricsShare, v.phase, v.speaking);
    window.clearTimeout(this.resume);
    if (want === this.paused) return;
    const apply = () => {
      this.paused = want;
      if (this.captions) void invoke("lyrics_captions", { op: want ? "pause" : "resume" }).catch(() => {});
    };
    if (want) apply();
    else this.resume = window.setTimeout(apply, tune("lyrics.resumeMs"));
  }

  private flash(note: string, ms: number) {
    this.note = note;
    this.noteUntil = Date.now() + ms;
  }

  /** The view for now; tells the window only when it changed. */
  private paint(mode = this.view.mode) {
    const style = this.s.lyricsStyle;
    let v: LyricsView = { ...NO_LYRICS, mode, style };
    const note = Date.now() < this.noteUntil ? this.note : "";
    if (mode === "lyrics") {
      const pos = lyricClock(this.pos());
      if (this.instrumental) v.note = tune("lyrics.note.instrumental");
      else if (style === "scroll") v.lines = scrollAt(this.lrc, pos, tune("lyrics.scrollLines"));
      else {
        const k = karaoke(this.lrc, pos);
        if (k?.line) v = { ...v, words: k.words, lit: k.lit, next: k.next };
        else v = { ...v, note: tune("lyrics.note.break"), next: k ? k.next : (this.lrc.find((l) => l.text)?.text ?? "") };
      }
    } else if (mode === "captions") {
      const fresh = Date.now() - this.capAt < tune("lyrics.captionFadeMs");
      v.lines = fresh ? captionLines(this.capText, tune("lyrics.captionChars"), tune(style === "scroll" ? "lyrics.captionLinesScroll" : "lyrics.captionLinesKaraoke")) : [];
      if (!v.lines.length) v.note = note || (this.paused ? tune("lyrics.note.paused") : "");
      if (style === "karaoke" && v.lines.length) {
        const last = v.lines[v.lines.length - 1].split(" ");
        v = { ...v, words: last, lit: last.length - 1, lines: v.lines.slice(0, -1) };
      }
    }
    if (note && mode !== "off" && !v.words.length && !v.lines.length) v.note = note;
    if (JSON.stringify(v) === JSON.stringify(this.view)) return;
    this.view = v;
    this.rt.onView(this.rt.view);
  }
}
