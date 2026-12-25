// N207: Settings → General → "Talk to your home AI". Ask out loud and hear the answer, or ask about a picture or
// the screen, with the home model only (works with Wi-Fi off). Loaded on demand (speed budget, N202).
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { Recorder } from "../lib/speech";
import { micOn, missing, phaseLabel, pictureProblem, timingLine, visionLine, type LookAnswer, type Phase, type SensesStatus, type SpokenAnswer } from "../lib/senses";

function readPicture(f: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = () => rej(new Error("The picture couldn't be read."));
    r.readAsDataURL(f);
  });
}

export default function HomeSensesCard() {
  const [st, setSt] = useState<SensesStatus | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState<string | null>(null);
  const [said, setSaid] = useState<SpokenAnswer | null>(null);
  const [look, setLook] = useState<LookAnswer | null>(null);
  const [question, setQuestion] = useState("");
  const rec = useRef<Recorder | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = () => invoke<SensesStatus>("senses_status").then(setSt).catch((e) => setErr(errorText(e)));
  useEffect(() => {
    void load();
    return () => {
      void rec.current?.stop().catch(() => undefined);
      audio.current?.pause();
    };
  }, []);

  const play = async (a: SpokenAnswer) => {
    setSaid(a);
    setPhase("speaking");
    const el = new Audio(a.audio);
    audio.current = el;
    await new Promise<void>((res) => {
      el.onended = () => res();
      el.onerror = () => res();
      void el.play().catch(() => res());
    });
  };

  const run = async (f: () => Promise<void>) => {
    setErr(null);
    try {
      await f();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setPhase("idle");
    }
  };

  const listen = async () => {
    if (phase === "listening") {
      const r = rec.current;
      rec.current = null;
      setPhase("thinking");
      await run(async () => {
        const wav = (await r?.stop()) ?? "";
        await play(await invoke<SpokenAnswer>("senses_ask", { wavBase64: wav, modelKey: null }));
      });
      return;
    }
    setErr(null);
    setSaid(null);
    try {
      const r = new Recorder();
      await r.start();
      rec.current = r;
      setPhase("listening");
    } catch (e) {
      setErr(`The microphone didn't start: ${errorText(e)}`);
    }
  };

  const askTyped = () => {
    setPhase("thinking");
    void run(async () => play(await invoke<SpokenAnswer>("senses_ask_text", { text: question, modelKey: null })));
  };

  const lookAt = (file: File | null) => {
    if (file) {
      const bad = pictureProblem(file);
      if (bad) return setErr(bad);
    }
    setPhase("looking");
    setLook(null);
    void run(async () => {
      const b64 = file ? await readPicture(file) : null;
      setLook(await invoke<LookAnswer>("senses_look", { question, imageBase64: b64, mediaType: file?.type ?? null, modelKey: null }));
    });
  };

  const todo = missing(st);
  const busy = phase !== "idle" && phase !== "listening";
  return (
    <div className="card" id="home-senses">
      <h3>Talk to your home AI</h3>
      <p className="muted small">Ask out loud and hear the answer, or ask about a picture or your screen. Hearing, thinking and speaking all run on this computer with the home model from Voice control, so it works with Wi-Fi off.</p>
      <p className={micOn(phase) ? "small tone-warn" : "small muted"} role="status" aria-live="polite">
        {micOn(phase) ? "● " : ""}
        {phaseLabel(phase)}
      </p>
      {todo.length > 0 && (
        <ul className="small tone-warn">
          {todo.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className={micOn(phase) ? "btn btn-sm btn-danger" : "btn btn-sm btn-primary"} disabled={busy} onClick={() => void listen()}>
          {micOn(phase) ? "■ Stop and answer" : "🎙 Ask out loud"}
        </button>
        <input className="input" style={{ minWidth: 220, flex: 1 }} value={question} maxLength={2000} placeholder="Or type a question (also used for pictures)" onChange={(e) => setQuestion(e.target.value)} />
        <button className="btn btn-sm" disabled={busy || !question.trim()} onClick={askTyped}>Say the answer</button>
        <button className="btn btn-sm" disabled={busy || st?.vision === false} onClick={() => lookAt(null)} title="Takes a screenshot of the main screen and asks your home AI about it">Ask about my screen</button>
        <label className="btn btn-sm" aria-disabled={busy || st?.vision === false}>
          Ask about a picture…
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={busy || st?.vision === false} onChange={(e) => { lookAt(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        </label>
      </div>
      {st?.model && <p className="small muted">Home model: {st.model}. {visionLine(st)}</p>}
      <label className="row toggle small">
        <input type="checkbox" checked={st?.freeMemory ?? true} onChange={(e) => void invoke("senses_free_memory_set", { on: e.target.checked }).then(load)} />
        Free the memory after each use (unloads a model only when Omnex had to load it)
      </label>
      {err && <p className="small tone-bad">{err}</p>}
      {said && (
        <div className="small">
          <p><b>You:</b> {said.heard}</p>
          <p><b>Home AI:</b> {said.answer}</p>
          <p className="muted">{timingLine(said)}{said.freed ? ". The model was unloaded again." : ""}</p>
        </div>
      )}
      {look && (
        <div className="small">
          <p><b>Home AI:</b> {look.answer}</p>
          <p className="muted">Looked in {(look.ms / 1000).toFixed(1)} s{look.freed ? ". The model was unloaded again." : ""}</p>
        </div>
      )}
    </div>
  );
}
