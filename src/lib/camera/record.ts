// Camera recording: webcam clips (optionally the screen with you in a corner, the microphone, CRT Bot in a
// corner), saved a few seconds at a time into the camera folder, with live captions from the local hearing
// model: a .srt beside the clip (default) or burned into the video. Photos too, with an optional CRT Bot
// photo-bomb. Everything stays on this PC.
import { invoke } from "@tauri-apps/api/core";
import { encodeWav, toBase64 } from "../speech";
import { BotSprite } from "./bot";
import { recentReact } from "./camEvents";
import { captionAt, hasSpeech, to16k, toSrt, type Cue } from "./captions";
import { canvasBytes, saveBytes } from "./frame";
import { captionsFor, fileName } from "./files";
import type { CameraSettings } from "./settings";

export interface RecState {
  on: boolean;
  name: string;
  seconds: number;
  caption: string;
  cues: number;
  error: string;
  saved: string;
}

/** Draws one composite picture: the screen (if any) with the webcam in a corner, CRT Bot, the caption. */
export function compose(ctx: CanvasRenderingContext2D, w: number, h: number, cam: HTMLVideoElement | null, screen: HTMLVideoElement | null, bot: BotSprite | null, caption: string) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  if (screen && screen.videoWidth) {
    ctx.drawImage(screen, 0, 0, w, h);
    if (cam && cam.videoWidth) {
      const pw = Math.round(w * 0.24);
      const ph = Math.round((pw * cam.videoHeight) / cam.videoWidth);
      ctx.drawImage(cam, w - pw - 16, h - ph - 16, pw, ph);
    }
  } else if (cam && cam.videoWidth) ctx.drawImage(cam, 0, 0, w, h);
  if (bot) bot.drawOn(ctx, w * 0.12, h * 0.82, h * 0.3);
  if (caption) {
    ctx.font = `600 ${Math.round(h / 22)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    const tw = Math.min(w * 0.9, ctx.measureText(caption).width + 32);
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect((w - tw) / 2, h - h / 9 - h / 22, tw, h / 14);
    ctx.fillStyle = "#fff";
    ctx.fillText(caption, w / 2, h - h / 9, w * 0.88);
  }
}

const video = (s: MediaStream) => {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.srcObject = s;
  void v.play().catch(() => {});
  return v;
};

export class Recorder {
  state: RecState = { on: false, name: "", seconds: 0, caption: "", cues: 0, error: "", saved: "" };
  onChange: (s: RecState) => void = () => {};
  private rec: MediaRecorder | null = null;
  private tracks: MediaStreamTrack[] = [];
  private timer = 0;
  private writes: Promise<unknown> = Promise.resolve();
  private first = true;
  private started = 0;
  private cues: Cue[] = [];
  private audio: AudioContext | null = null;
  private samples: Float32Array[] = [];
  private chunkStart = 0;
  private hearing = false;
  private path = "";
  /** Stops CRT Bot in the corner from following camera reactions. */
  private unfollow: (() => void) | null = null;

  private set(p: Partial<RecState>) {
    this.state = { ...this.state, ...p };
    this.onChange(this.state);
  }

  /** Starts recording from the webcam stream (already on). */
  async start(cam: MediaStream, s: CameraSettings) {
    if (this.rec) return;
    this.set({ error: "", saved: "", caption: "", cues: 0 });
    let screen: MediaStream | null = null;
    if (s.recordScreen) {
      screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false }).catch(() => null);
      if (!screen) this.set({ error: "The screen wasn't shared, so only the webcam is recorded." });
    }
    const mic = s.recordMic ? await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => null) : null;
    const camV = video(cam);
    const scrV = screen ? video(screen) : null;
    const bot = s.botInCorner ? new BotSprite(6) : null;
    // Part 2: he reacts to your face in the recording too.
    this.unfollow = bot ? bot.follow() : null;
    const canvas = document.createElement("canvas");
    const vt = cam.getVideoTracks()[0]?.getSettings();
    canvas.width = screen ? 1920 : (vt?.width ?? 1280);
    canvas.height = screen ? 1080 : (vt?.height ?? 720);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The recording canvas didn't start.");
    const burn = s.captions === "burn";
    const fps = Math.min(30, s.fps || 30);
    this.timer = window.setInterval(() => {
      const t = (performance.now() - this.started) / 1000;
      compose(ctx, canvas.width, canvas.height, camV, scrV, bot, burn ? captionAt(this.cues, t) : "");
      this.set({ seconds: Math.floor(t) });
    }, 1000 / fps);
    const out = canvas.captureStream(fps);
    if (mic) mic.getAudioTracks().forEach((t) => out.addTrack(t));
    this.tracks = [...(screen?.getTracks() ?? []), ...(mic?.getTracks() ?? []), ...out.getVideoTracks()];
    const type = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(out, type ? { mimeType: type, videoBitsPerSecond: 5_000_000 } : undefined);
    const name = fileName("clip", new Date());
    this.first = true;
    this.path = "";
    this.cues = [];
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      const append = !this.first;
      this.first = false;
      this.writes = this.writes.then(async () => (this.path = await saveBytes(name, new Uint8Array(await e.data.arrayBuffer()), append))).catch((err) => this.set({ error: String(err) }));
    };
    rec.start(3000);
    this.rec = rec;
    this.started = performance.now();
    if (mic && s.captions !== "off") this.listen(mic);
    this.set({ on: true, name, seconds: 0 });
  }

  /** Captions: the microphone in 5-second pieces → the local hearing model. */
  private listen(mic: MediaStream) {
    const ac = new AudioContext();
    this.audio = ac;
    const src = ac.createMediaStreamSource(mic);
    const node = ac.createScriptProcessor(4096, 1, 1);
    this.chunkStart = 0;
    node.onaudioprocess = (e) => {
      this.samples.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      const total = this.samples.reduce((a, b) => a + b.length, 0);
      if (total >= ac.sampleRate * 5) this.hear(ac.sampleRate);
    };
    src.connect(node);
    node.connect(ac.destination);
  }

  private hear(rate: number) {
    const parts = this.samples;
    this.samples = [];
    const all = new Float32Array(parts.reduce((a, b) => a + b.length, 0));
    let o = 0;
    for (const p of parts) all.set(p, (o += p.length) - p.length);
    const start = this.chunkStart;
    const end = start + all.length / rate;
    this.chunkStart = end;
    if (!hasSpeech(all) || this.hearing) return;
    this.hearing = true;
    const wav = toBase64(encodeWav(to16k(all, rate), 16000));
    void invoke<{ text: string }>("hearing_transcribe", { wavBase64: wav, purpose: "command" })
      .then((h) => {
        if (h.text.trim()) {
          this.cues.push({ start, end, text: h.text.trim() });
          this.set({ caption: h.text.trim(), cues: this.cues.length });
        }
      })
      .catch(() => {})
      .finally(() => (this.hearing = false));
  }

  /** Stops and finishes the file (and the .srt). Returns the clip's full path. */
  async stop(captions: CameraSettings["captions"]): Promise<string> {
    const rec = this.rec;
    if (!rec) return "";
    this.rec = null;
    const ended = new Promise<void>((ok) => (rec.onstop = () => ok()));
    rec.stop();
    await ended;
    window.clearInterval(this.timer);
    this.unfollow?.();
    this.unfollow = null;
    this.tracks.forEach((t) => t.stop());
    void this.audio?.close().catch(() => {});
    this.audio = null;
    const name = this.state.name;
    await this.writes.then(async () => {
      if (captions === "srt" && this.cues.length) await saveBytes(captionsFor(name), new TextEncoder().encode(toSrt(this.cues)));
    }).catch((e) => this.set({ error: String(e) }));
    this.set({ on: false, saved: this.path });
    return this.path;
  }
}

/** A photo from the webcam; with `photobomb`, CRT Bot jumps into the corner first. Returns the saved path. */
export async function takePhoto(cam: HTMLVideoElement, photobomb: boolean): Promise<{ path: string; dataUrl: string }> {
  const c = document.createElement("canvas");
  c.width = cam.videoWidth || 1280;
  c.height = cam.videoHeight || 720;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("The photo didn't work.");
  let bot: BotSprite | null = null;
  if (photobomb) {
    bot = new BotSprite(8);
    // Part 2: a reaction from the last few seconds shows in the photo; else his victory pose.
    const r = recentReact(3000);
    if (r) bot.playOr(r.anim, r.fallback);
    else bot.play("victory");
    // Let the pose start before the picture.
    for (let i = 0; i < 12; i++) {
      bot.frame();
      await new Promise((r) => window.setTimeout(r, 50));
    }
  }
  compose(ctx, c.width, c.height, cam, null, null, "");
  if (bot) bot.drawOn(ctx, c.width * 0.84, c.height * 0.74, c.height * 0.45);
  const path = await saveBytes(fileName("photo", new Date()), await canvasBytes(c));
  return { path, dataUrl: c.toDataURL("image/jpeg", 0.7) };
}
