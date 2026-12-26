// Camera game: air drawing. Point your index finger to draw (pen down), open or close your hand to lift the pen.
// Modes: shapes and numbers ("draw what I say"), letters and words (spell a word one letter at a time), free doodle
// (save it as a picture in the camera folder, or show the AI), and air commands (check = yes, X = cancel,
// circle = repeat, arrow = next). Pick the mode with 1–4 fingers, or start "draw:letters" etc. from the Games panel.
import type { CamEvent } from "../camEvents";
import { signOf } from "../signs";
import { glyphNames, Pen, recognize, sameShape, type DrawMode, type Pt } from "./airDraw";
import { packStrokes } from "./card";
import { runCommand } from "../botKit";
import { canvasBytes, jpegBase64, saveBytes } from "../frame";
import { fileName } from "../files";
import { award, parseScores, SCORES_KEY } from "./scores";
import { dayOf } from "../reactPlan";
import type { Game, GameCtx } from "./host";

type Mode = DrawMode | "doodle";
const MODES: Mode[] = ["shapes", "letters", "doodle", "commands"];
const WORDS = ["CAT", "SUN", "HI", "BOT", "FUN", "YES", "OK", "DOG"];
const CMD: Record<string, string> = { check: "yes", x: "cancel", circle: "say that again", arrow: "next" };

export function drawGame(ctx: GameCtx): Game {
  const pen = new Pen(900);
  let mode: Mode | null = (MODES as string[]).includes(ctx.arg ?? "") ? (ctx.arg as Mode) : null;
  let target = "";
  let word = "";
  let at = 0;
  let right = 0;
  let tries = 0;
  let doodle: Pt[][] = [];
  let over = false;
  let lastCard = 0;

  const newTarget = () => {
    const names = glyphNames("shapes");
    target = names[Math.floor(ctx.rnd() * names.length) % names.length];
    const what = /^\d$/.test(target) ? `the number ${target}` : `a ${target}`;
    ctx.card({ big: `Draw ${what}`, line: `${right} right · ${tries} of 5`, strokes: [] });
    ctx.say(`Draw ${what}!`);
  };
  const newWord = () => {
    word = WORDS[Math.floor(ctx.rnd() * WORDS.length) % WORDS.length];
    at = 0;
    ctx.card({ big: word.split("").map((c, i) => (i < at ? c : "_")).join(" "), line: `Spell ${word}, one letter at a time.`, strokes: [] });
    ctx.say(`Spell ${word.split("").join(", ")}. One letter at a time.`);
  };

  const begin = (m: Mode) => {
    mode = m;
    right = 0;
    tries = 0;
    doodle = [];
    pen.take();
    ctx.anim("drawguess", "thinking");
    if (m === "shapes") newTarget();
    else if (m === "letters") newWord();
    else if (m === "doodle") {
      ctx.card({ big: "Free doodle", line: "Draw anything. Say “save the drawing” or “what did I draw?”.", strokes: [] });
      ctx.say("Doodle anything! Say save the drawing, or what did I draw.");
    } else {
      ctx.card({ big: "Air commands", line: "Check = yes · X = cancel · circle = repeat · arrow = next", strokes: [] });
      ctx.say("Air commands! Draw a check for yes, an X to cancel, a circle to repeat, an arrow for next.");
    }
  };

  const finishDrawing = () => {
    const strokes = pen.take();
    if (!mode) return;
    if (mode === "doodle") {
      doodle.push(...strokes);
      return;
    }
    const top = recognize(strokes, mode === "letters" ? "letters" : mode === "commands" ? "commands" : "shapes");
    const best = top[0];
    if (mode === "commands") {
      if (best && best.score > 0.45 && CMD[best.name]) {
        ctx.card({ big: best.name === "x" ? "X" : best.name, line: `→ ${CMD[best.name]}` });
        void runCommand(CMD[best.name]);
      } else ctx.card({ line: "I didn't recognize that one." });
      return;
    }
    if (mode === "shapes") {
      tries++;
      const ok = top.slice(0, 2).some((t) => t.score > 0.35 && sameShape(t.name, target));
      if (ok) right++;
      ctx.anim(ok ? "happy" : "drawguess", ok ? "happy" : "thinking");
      ctx.say(ok ? "Yes! Nice drawing." : `Hmm, that looked like ${best ? (/^\d$/.test(best.name) ? `a ${best.name}` : `a ${best.name}`) : "a scribble"}.`);
      if (tries >= 5) {
        over = true;
        return ctx.end({ game: "draw", result: right >= 3 ? "win" : "done", score: right }, `You drew ${right} of 5 right!`);
      }
      return void window.setTimeout(() => !over && newTarget(), 1500);
    }
    // Letters.
    const want = word[at];
    const ok = top.slice(0, 2).some((t) => t.name === want && t.score > 0.3);
    if (ok) {
      at++;
      right++;
      ctx.card({ big: word.split("").map((c, i) => (i < at ? c : "_")).join(" "), strokes: [] });
      if (at >= word.length) {
        ctx.anim("happy", "happy");
        ctx.say(`${word}! You spelled it.`);
        tries++;
        if (tries >= 2) {
          over = true;
          return ctx.end({ game: "draw", result: "win", score: right }, `Great writing! ${right} letters.`);
        }
        return void window.setTimeout(() => !over && newWord(), 1800);
      }
    } else ctx.say(best ? `That looked like ${best.name}. Try ${want} again.` : `Try ${want} again.`);
  };

  const doodleCanvas = () => {
    const c = document.createElement("canvas");
    c.width = 800;
    c.height = 600;
    const g = c.getContext("2d");
    if (!g) return c;
    g.fillStyle = "#121016";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#ffa53c";
    g.lineWidth = 8;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const s of [...doodle, ...pen.strokes]) {
      g.beginPath();
      s.forEach((p, i) => (i ? g.lineTo(p.x * c.width, p.y * c.height) : g.moveTo(p.x * c.width, p.y * c.height)));
      g.stroke();
    }
    return c;
  };

  return {
    needs: { hands: true },
    start() {
      ctx.anim("drawguess", "thinking");
      if (mode) return begin(mode);
      ctx.card({ big: "Air drawing", line: "1 = shapes & numbers · 2 = letters · 3 = doodle · 4 = commands", hint: "Hold up fingers to pick. Point to draw." });
      ctx.say("Air drawing! Hold up one finger for shapes, two for letters, three for a doodle, or four for air commands.", true);
    },
    tick(now) {
      if (over || !mode) return;
      const h = ctx.live().hands?.[0] ?? null;
      // The camera doesn't mirror; flip x so the drawing looks the way you drew it.
      const tip = h ? { x: 1 - h[8].x, y: h[8].y } : null;
      const doneNow = pen.update(tip, !!h && signOf(h) === "point", now);
      if (now - lastCard > 200) {
        lastCard = now;
        ctx.card({ strokes: packStrokes([...doodle, ...pen.strokes]) });
      }
      if (doneNow) finishDrawing();
    },
    onCam(e: CamEvent) {
      if (!mode && e.kind === "count" && e.level && e.level >= 1 && e.level <= 4) begin(MODES[e.level - 1]);
    },
    async command(op) {
      if (mode !== "doodle") return "Switch to a free doodle first: start air drawing and hold up three fingers.";
      const c = doodleCanvas();
      if (op === "save") {
        const path = await saveBytes(fileName("photo", new Date()).replace(/^Omnex \S+/, "Omnex doodle"), await canvasBytes(c));
        try {
          const raw = localStorage.getItem(SCORES_KEY);
          const r = award(parseScores(raw), "artist", dayOf(new Date()));
          if (r.earned) {
            localStorage.setItem(SCORES_KEY, JSON.stringify(r.s));
            ctx.card({ trophy: "Air artist" });
            ctx.anim("trophy", "excited");
          }
        } catch {
          // no trophy in private mode
        }
        return `Saved your doodle: ${path.split(/[\\/]/).pop()}`;
      }
      const r = await (await import("../showAsk")).askCamera("custom", { picture: jpegBase64(c, 0.9), custom: "This is a simple drawing made in the air with a finger. What does it look like? Answer in one short sentence." });
      return r.error ?? (r.answer || "I can't tell what that is!");
    },
    stop() {
      over = true;
    },
  };
}
