// A face-to-face "call" with CRT Bot: the whole window. It sees you (looks at you, mirrors a wave, a head tilt,
// a smile, a thumbs up) and you talk to it with voice control. "Studio view" shows you with CRT Bot in the
// corner and nothing else, for OBS: add a Window Capture of Omnex and start OBS's Virtual Camera to use it in
// Discord, Zoom or Meet (Omnex installs no camera driver of its own).
import { useEffect, useRef, useState } from "react";
import { BotSprite } from "../../lib/camera/bot";
import { headTilt, lookAt, mainFace } from "../../lib/camera/presence";
import type { Live } from "../../lib/camera/loop";
import { compose } from "../../lib/camera/record";
import type { CameraSettings } from "../../lib/camera/settings";
import { voiceController } from "../VoiceControl";
import { errText } from "./CamParts";

/** CRT Bot's answer to what you did. */
export function botReaction(l: Pick<Live, "gesture">, lastAt: number): string | null {
  if (!l.gesture || l.gesture.at === lastAt) return null;
  return { wave: "waving", thumbsUp: "thumbsup", thumbsDown: "facepalm", stop: "surprised", pointLeft: "pointing", pointRight: "pointing", swipeLeft: "jump", swipeRight: "jump" }[l.gesture.g] ?? null;
}

export function CallView(props: { s: CameraSettings; onEnd: () => void }) {
  const botCanvas = useRef<HTMLCanvasElement>(null);
  const studioCanvas = useRef<HTMLCanvasElement>(null);
  const you = useRef<HTMLVideoElement>(null);
  const [studio, setStudio] = useState(false);
  const [line, setLine] = useState("");
  const [err, setErr] = useState("");
  const studioRef = useRef(studio);
  studioRef.current = studio;

  useEffect(() => {
    const bot = new BotSprite(8);
    bot.play("waving");
    let alive = true;
    let raf = 0;
    let lastG = 0;
    let unLive: (() => void) | null = null;
    let smileSeen = 0;
    const ctl = voiceController();
    const unVoice = ctl.subscribe((ui) => setLine(ui.reply || ui.partial || ui.heard || ""));
    const draw = () => {
      if (!alive) return;
      const now = performance.now();
      void import("../../lib/voice/v3/speechMeter").then((m) => bot.level(m.isSpeaking() ? m.speechLevel() : 0));
      if (studioRef.current && studioCanvas.current && you.current) {
        const c = studioCanvas.current;
        const v = you.current;
        c.width = v.videoWidth || 1280;
        c.height = v.videoHeight || 720;
        const ctx = c.getContext("2d");
        if (ctx) compose(ctx, c.width, c.height, v, null, bot, "");
      } else if (botCanvas.current) {
        const c = bot.frame(now);
        const b = botCanvas.current;
        if (b.width !== c.width) (b.width = c.width), (b.height = c.height);
        const ctx = b.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, b.width, b.height);
          bot.drawOn(ctx, b.width / 2, b.height / 2, b.height, now);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    void (async () => {
      try {
        const stream = await import("../../lib/camera/stream");
        const cam = await stream.acquire("call");
        if (!alive) return stream.release("call");
        if (you.current) {
          you.current.srcObject = cam;
          await you.current.play().catch(() => {});
        }
        const loop = await import("../../lib/camera/loop");
        unLive = loop.onLive((l) => {
          const m = mainFace(l.faces);
          if (m) {
            const p = lookAt(m);
            bot.look(p.x, p.y);
          }
          const a = m ? headTilt(m) : 0;
          bot.tilt = props.s.mirror ? (a > 12 ? 1 : a < -12 ? -1 : 0) : 0;
          const r = props.s.mirror ? botReaction(l, lastG) : null;
          if (l.gesture) lastG = l.gesture.at;
          if (r) bot.play(r as Parameters<BotSprite["play"]>[0]);
          if (props.s.mirror && props.s.expressions && (l.smile ?? 0) > 0.55 && Date.now() - smileSeen > 4000) {
            smileSeen = Date.now();
            bot.play("happy");
          }
        });
        await loop.want("call", true);
      } catch (e) {
        setErr(errText(e));
      }
    })();
    raf = requestAnimationFrame(draw);
    const key = (e: KeyboardEvent) => e.key === "Escape" && props.onEnd();
    window.addEventListener("keydown", key);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      unVoice();
      unLive?.();
      window.removeEventListener("keydown", key);
      void import("../../lib/camera/loop").then((m) => m.want("call", false));
      void import("../../lib/camera/stream").then((m) => m.release("call"));
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={"cam-call" + (studio ? " studio" : "")} role="dialog" aria-label="Call with CRT Bot">
      <div className="cam-call-main">
        {!studio && <span className="cam-call-hint">Call with CRT Bot · it sees you on this PC only · Esc ends the call</span>}
        {studio ? <canvas ref={studioCanvas} className="studio" aria-label="Studio view" /> : <canvas ref={botCanvas} className="bot" aria-label="CRT Bot" />}
        <div className="cam-call-you" hidden={studio}>
          <video ref={you} muted playsInline autoPlay aria-label="You" />
        </div>
        {!studio && line && <div className="cam-call-say">{line}</div>}
        {err && <div className="cam-call-say">{err}</div>}
      </div>
      {!studio ? (
        <div className="cam-call-bar">
          <button className="btn btn-primary" onClick={() => void voiceController().listen()}>Talk</button>
          <button className="btn" onClick={() => setStudio(true)} title="You with CRT Bot in the corner, for OBS Window Capture → Virtual Camera">Studio view</button>
          <button className="btn end" onClick={props.onEnd}>End call</button>
        </div>
      ) : (
        <div className="cam-call-bar">
          <button className="btn" onClick={() => setStudio(false)}>Back to the call</button>
        </div>
      )}
    </div>
  );
}
