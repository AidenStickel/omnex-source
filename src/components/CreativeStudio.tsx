// 5.9: creative studio on the Images page. Edit a picture with words, upscale it, make music, make video.
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";

type Tab = "edit" | "upscale" | "music" | "video";
interface Made { path: string; dataUrl: string }
interface Clip { dataUrl: string; path: string; bytes: number }

export function CreativeStudio(props: { pictures: { path: string; dataUrl: string }[]; onMade: () => void }) {
  const [tab, setTab] = useState<Tab>("edit");
  const [pic, setPic] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [engine, setEngine] = useState<"local" | "cloud">("local");
  const [strength, setStrength] = useState(0.55);
  const [scale, setScale] = useState(2);
  const [seconds, setSeconds] = useState(30);
  const [vSecs, setVSecs] = useState(8);
  const [vSize, setVSize] = useState("1280x720");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [out, setOut] = useState<{ kind: "image" | "audio" | "video"; src: string; path: string } | null>(null);

  const run = async () => {
    setBusy(true);
    setMsg(tab === "video" ? "Rendering the video (this takes a few minutes)…" : tab === "music" ? "Composing…" : "Working…");
    setOut(null);
    try {
      if (tab === "edit") {
        const r = await invoke<Made>("image_edit", { path: pic, prompt, engine, strength, allowSensitive: null });
        setOut({ kind: "image", src: r.dataUrl, path: r.path });
        props.onMade();
      } else if (tab === "upscale") {
        const r = await invoke<Made>("image_upscale", { path: pic, scale });
        setOut({ kind: "image", src: r.dataUrl, path: r.path });
        props.onMade();
      } else if (tab === "music") {
        const r = await invoke<Clip>("music_make", { prompt, seconds, allowSensitive: null });
        setOut({ kind: "audio", src: r.dataUrl, path: r.path });
      } else {
        const r = await invoke<Made>("video_make", { prompt, seconds: vSecs, size: vSize, allowSensitive: null });
        setOut({ kind: "video", src: "", path: r.path });
      }
      setMsg(null);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const needsPic = tab === "edit" || tab === "upscale";
  const needsPrompt = tab !== "upscale";
  return (
    <div className="card creative">
      <div className="row">
        <h3 className="grow">Creative studio</h3>
        <div className="seg" role="tablist">
          {([["edit", "Edit picture"], ["upscale", "Upscale"], ["music", "Music"], ["video", "Video"]] as [Tab, string][]).map(([t, l]) => (
            <button key={t} className={tab === t ? "on" : ""} onClick={() => { setTab(t); setOut(null); setMsg(null); }}>{l}</button>
          ))}
        </div>
      </div>
      <p className="muted small">
        {tab === "edit" && "Change a picture with words: on your local Stable Diffusion (free, private) or with OpenAI (your key)."}
        {tab === "upscale" && "Make a picture 2× or 4× bigger and sharper with your local Stable Diffusion's Real-ESRGAN upscaler (free, on this PC)."}
        {tab === "music" && "Make a piece of music from a description with ElevenLabs Music (your Voice Studio key)."}
        {tab === "video" && "Make a short video with OpenAI Sora (your OpenAI key). It renders on OpenAI's side; Omnex waits for it."}
      </p>
      {needsPic && (
        <div className="creative-pics" role="radiogroup" aria-label="Picture">
          {props.pictures.length === 0 && <p className="muted small">Make or save a picture first; it appears here.</p>}
          {props.pictures.slice(0, 12).map((p) => (
            <button key={p.path} role="radio" aria-checked={pic === p.path} className={pic === p.path ? "on" : ""} onClick={() => setPic(p.path)} title={p.path.split(/[\\/]/).pop()}>
              <img src={p.dataUrl} alt="" />
            </button>
          ))}
        </div>
      )}
      {needsPrompt && (
        <textarea className="input" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} style={{ width: "100%" }}
          placeholder={tab === "edit" ? "Make it a winter evening with snow on the windows" : tab === "music" ? "Calm lo-fi beat with soft piano and rain, 80 BPM" : "A slow drone shot over a misty pine forest at sunrise"} aria-label="Description" />
      )}
      <div className="row wrap">
        {tab === "edit" && (
          <>
            <select className="select" value={engine} onChange={(e) => setEngine(e.target.value as "local" | "cloud")} aria-label="Engine"><option value="local">⌂ Local</option><option value="cloud">☁ OpenAI</option></select>
            {engine === "local" && <label className="row small">Change <input type="range" min={0.1} max={0.9} step={0.05} value={strength} onChange={(e) => setStrength(Number(e.target.value))} /> {Math.round(strength * 100)}%</label>}
          </>
        )}
        {tab === "upscale" && <select className="select" value={scale} onChange={(e) => setScale(Number(e.target.value))} aria-label="Scale"><option value={2}>2×</option><option value={4}>4×</option></select>}
        {tab === "music" && <label className="row small">Length <select className="select" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{[15, 30, 60, 120].map((s) => <option key={s} value={s}>{s} s</option>)}</select></label>}
        {tab === "video" && (
          <>
            <select className="select" value={vSecs} onChange={(e) => setVSecs(Number(e.target.value))} aria-label="Length">{[4, 8, 12].map((s) => <option key={s} value={s}>{s} s</option>)}</select>
            <select className="select" value={vSize} onChange={(e) => setVSize(e.target.value)} aria-label="Shape"><option value="1280x720">Landscape</option><option value="720x1280">Portrait</option></select>
          </>
        )}
        <span className="grow" />
        <button className="btn btn-primary" disabled={busy || (needsPic && !pic) || (needsPrompt && !prompt.trim())} onClick={() => void run()}>{busy ? "Working…" : tab === "edit" ? "Edit" : tab === "upscale" ? "Upscale" : "Make"}</button>
      </div>
      {msg && <p className="small" role="status">{msg}</p>}
      {out && (
        <div className="creative-out">
          {out.kind === "image" && <img src={out.src} alt="Result" />}
          {out.kind === "audio" && <audio controls src={out.src} />}
          <div className="row small">
            <span className="grow muted mono">{out.path.split(/[\\/]/).pop()}</span>
            <button className="btn btn-sm" onClick={() => void invoke("creative_open", { path: out.path }).catch((e) => setMsg(errorText(e)))}>{out.kind === "video" ? "▶ Play" : "Open"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
