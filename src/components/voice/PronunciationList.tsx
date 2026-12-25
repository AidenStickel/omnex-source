// Settings → Voice control → Local speech server → Pronunciation list: words the voice should say a
// different way ("Omnex" → "Om-nex"). Saved to the voice lab (voices/pronunciations.json); the speech
// server uses it from the next reply on, before speaking and in its quality check. Loaded only when opened.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { fromEntries, toEntries, type PronEntry } from "../../lib/voice/pronunciations";

interface PronList {
  path: string | null;
  words: Record<string, string>;
}

const blank = (): PronEntry => ({ word: "", say: "" });

export function PronunciationList(props: { serverUrl: string; voice: string; speed: number; serverReady: boolean }) {
  const [rows, setRows] = useState<PronEntry[] | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (r: PronList) => {
    setRows([...toEntries(r.words), blank()]);
    setPath(r.path);
  };
  useEffect(() => {
    invoke<PronList>("voice_pronunciations_get").then(show).catch((e) => setErr(errorText(e)));
  }, []);
  if (!rows) return err ? <p className="small tone-warn">{err}</p> : <p className="small muted">Loading…</p>;

  const edit = (i: number, patch: Partial<PronEntry>) => {
    const next = rows.map((r, k) => (k === i ? { ...r, ...patch } : r));
    if (i === next.length - 1 && (next[i].word || next[i].say)) next.push(blank());
    setRows(next);
    setMsg(null);
  };
  const remove = (i: number) => setRows(rows.length > 1 ? rows.filter((_, k) => k !== i) : [blank()]);
  const save = async () => {
    const { words, errors } = fromEntries(rows);
    if (errors.length) return setErr(errors[0]);
    setBusy(true);
    try {
      show(await invoke<PronList>("voice_pronunciations_save", { words }));
      setErr(null);
      setMsg("Saved. The next reply uses it.");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  // Says the "how to say it" text exactly as written, so a row can be tried before saving.
  const hear = async (r: PronEntry) => {
    setBusy(true);
    try {
      const url = await invoke<string>("voice_speak_server", { url: props.serverUrl, voice: props.voice, text: r.say.trim() || r.word.trim(), speed: props.speed });
      await new Audio(url).play();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="col" style={{ gap: 6 }}>
      <p className="muted small">Write a word the way it is spelled, then how to say it: spaces split it (“RovePlay” → “rove play”), hyphens mark syllables (“Omnex” → “Om-nex”). Whole words only, any capitals.</p>
      <table className="small" style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Word</th>
            <th style={{ textAlign: "left" }}>Say it like</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td><input className="input" value={r.word} placeholder="Omnex" aria-label={`Word ${i + 1}`} onChange={(e) => edit(i, { word: e.target.value })} /></td>
              <td><input className="input" value={r.say} placeholder="Om-nex" aria-label={`How to say word ${i + 1}`} onChange={(e) => edit(i, { say: e.target.value })} /></td>
              <td className="row" style={{ gap: 4 }}>
                <button className="btn btn-sm" disabled={busy || !props.serverReady || !(r.say.trim() || r.word.trim())} onClick={() => void hear(r)}>▶</button>
                {(r.word || r.say) && <button className="link-btn" onClick={() => remove(i)}>Remove</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={busy || !path} onClick={() => void save()}>Save list</button>
        {msg && <span className="small muted">{msg}</span>}
      </div>
      <p className="muted small">{path ? `Saved in ${path}.` : "The voice lab folder wasn't found (OmnexWork\\voicelab on any drive), so the list can't be saved yet."}</p>
      {err && <p className="small tone-warn">{err}</p>}
    </div>
  );
}
