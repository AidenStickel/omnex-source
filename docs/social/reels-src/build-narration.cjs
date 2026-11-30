// node build-narration.cjs [reel...]  — ElevenLabs narration per scene line (owner's voice), then a beat-snapped
// timeline (timeline-<id>.json) and one narration track (narration-<id>.wav). The API key comes from
// ELEVENLABS_API_KEY and is never printed. Lines already generated are reused (vo/<id>-<n>.mp3).
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const R = require("./reels.cjs");
const D = __dirname, VO = path.join(D, "vo");
fs.mkdirSync(VO, { recursive: true });
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) throw new Error("ELEVENLABS_API_KEY is not set");
const dur = (f) => parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());

async function tts(text, voice, settings, prev, next, out) {
  if (fs.existsSync(out) && fs.statSync(out).size > 2000) return;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${R.VOICE}?output_format=mp3_44100_192`, {
    method: "POST", headers: { "xi-api-key": KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: "eleven_multilingual_v2", voice_settings: settings, previous_text: prev || undefined, next_text: next || undefined }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
}

(async () => {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : ["hype", "calm", "pro", "trailer"];
  for (const id of ids) {
    const r = R[id], beat = 60 / r.bpm, lead = id === "trailer" ? 0.45 : 0.3;
    const lines = r.scenes.map((s) => s.say);
    let t = 0;
    const scenes = [];
    for (let i = 0; i < r.scenes.length; i++) {
      const f = path.join(VO, `${id}-${i}.mp3`);
      await tts(lines[i], R.VOICE, r.voice, lines.slice(0, i).join(" "), lines.slice(i + 1).join(" "), f);
      const d = dur(f), last = i === r.scenes.length - 1;
      const need = Math.max(r.scenes[i].min, lead + d + (last ? 2.4 : 0.45));
      const len = Math.ceil(need / beat - 1e-6) * beat;
      scenes.push({ ...r.scenes[i], t0: +t.toFixed(4), t1: +(t + len).toFixed(4), voAt: +(t + lead).toFixed(4), voDur: +d.toFixed(3), vo: f });
      t += len;
    }
    const total = +t.toFixed(4);
    fs.writeFileSync(path.join(D, `timeline-${id}.json`), JSON.stringify({ id, bpm: r.bpm, style: r.style, dur: total, scenes }, null, 1));
    // One narration track: every line placed at its voAt.
    const args = ["-y", "-loglevel", "error"];
    scenes.forEach((s) => args.push("-i", s.vo));
    const fl = scenes.map((s, i) => `[${i}:a]aresample=44100,adelay=${Math.round(s.voAt * 1000)}:all=1[a${i}]`).join(";") + ";" + scenes.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${scenes.length}:normalize=0,apad=whole_dur=${total},atrim=0:${total}[out]`;
    args.push("-filter_complex", fl, "-map", "[out]", "-ac", "2", path.join(D, `narration-${id}.wav`));
    execFileSync("ffmpeg", args);
    console.log(id, "total", total.toFixed(2) + "s", scenes.map((s) => `${s.kind}:${(s.t1 - s.t0).toFixed(2)}(vo ${s.voDur.toFixed(1)})`).join(" "));
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
