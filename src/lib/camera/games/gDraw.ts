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
import { tune } from "../../companion/tune.ts";
import { gl, gt } from "./lines.ts";

type Mode = DrawMode | "doodle";
const MODES: Mode[] = ["shapes", "letters", "doodle", "commands"];
/** The words to spell (the owner's list, letters A to Z only). */
const words = () => {
  const w = (tune("game.draw.words") as readonly string[]).map((x) => x.toUpperCase().replace(/[^A-Z]/g, "")).filter(Boolean);
  return w.length ? w : ["CAT"];
};
/** What each air command runs (tunable). */
const cmdFor = (name: string): string =>
  name === "check" ? gt("game.draw.cmdCheck") : name === "x" ? gt("game.draw.cmdX") : name === "circle" ? gt("game.draw.cmdCircle") : name === "arrow" ? gt("game.draw.cmdArrow") : "";

export function drawGame(ctx: GameCtx): Game {
  const pen = new Pen(tune("game.draw.penUpMs"));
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
    ctx.card({ big: `Draw ${what}`, line: `${right} right · ${tries} of ${tune("game.draw.shapes")}`, strokes: [] });
    ctx.say(gl("game.draw.drawIt", { what }));
  };
  const newWord = () => {
    const list = words();
    word = list[Math.floor(ctx.rnd() * list.length) % list.length];
    at = 0;
    ctx.card({ big: word.split("").map((c, i) => (i < at ? c : "_")).join(" "), line: gl("game.draw.spellCard", { word }), strokes: [] });
    ctx.say(gl("game.draw.spell", { word, letters: word.split("").join(", ") }));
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
      ctx.card({ big: "Free doodle", line: gl("game.draw.doodleCard"), strokes: [] });
      ctx.say(gl("game.draw.doodle"));
    } else {
      ctx.card({ big: "Air commands", line: gl("game.draw.commandsCard"), strokes: [] });
      ctx.say(gl("game.draw.commands"));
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
      const cmd = best && best.score > tune("game.draw.commandMatch") ? cmdFor(best.name) : "";
      if (best && cmd) {
        ctx.card({ big: best.name === "x" ? "X" : best.name, line: `→ ${cmd}` });
        void runCommand(cmd);
      } else ctx.card({ line: gl("game.draw.unknownCmd") });
      return;
    }
    if (mode === "shapes") {
      tries++;
      const ok = top.slice(0, 2).some((t) => t.score > tune("game.draw.shapeMatch") && sameShape(t.name, target));
      if (ok) right++;
      ctx.anim(ok ? "happy" : "drawguess", ok ? "happy" : "thinking");
      ctx.say(ok ? gl("game.draw.nice") : gl("game.draw.looked", { guess: best ? `a ${best.name}` : gt("game.draw.scribble") }));
      const total = tune("game.draw.shapes");
      if (tries >= total) {
        over = true;
        return ctx.end({ game: "draw", result: right >= tune("game.draw.shapesWin") ? "win" : "done", score: right }, gl("game.draw.shapesFinal", { right, total }));
      }
      return void window.setTimeout(() => !over && newTarget(), tune("game.draw.nextShapeMs"));
    }
    // Letters.
    const want = word[at];
    const ok = top.slice(0, 2).some((t) => t.name === want && t.score > tune("game.draw.letterMatch"));
    if (ok) {
      at++;
      right++;
      ctx.card({ big: word.split("").map((c, i) => (i < at ? c : "_")).join(" "), strokes: [] });
      if (at >= word.length) {
        ctx.anim("happy", "happy");
        ctx.say(gl("game.draw.spelled", { word }));
        tries++;
        if (tries >= tune("game.draw.wordRounds")) {
          over = true;
          return ctx.end({ game: "draw", result: "win", score: right }, gl("game.draw.lettersFinal", { right }));
        }
        return void window.setTimeout(() => !over && newWord(), tune("game.draw.nextWordMs"));
      }
    } else ctx.say(best ? gl("game.draw.retry", { guess: best.name, want }) : gl("game.draw.retryUnsure", { want }));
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
      ctx.card({ big: "Air drawing", line: gl("game.draw.introCard"), hint: gl("game.draw.introHint") });
      ctx.say(gl("game.draw.intro"), true);
    },
    tick(now) {
      if (over || !mode) return;
      const h = ctx.live().hands?.[0] ?? null;
      // The camera doesn't mirror; flip x so the drawing looks the way you drew it.
      const tip = h ? { x: 1 - h[8].x, y: h[8].y } : null;
      pen.doneMs = tune("game.draw.penUpMs");
      const doneNow = pen.update(tip, !!h && signOf(h) === "point", now);
      if (now - lastCard > tune("game.draw.cardMs")) {
        lastCard = now;
        ctx.card({ strokes: packStrokes([...doodle, ...pen.strokes]) });
      }
      if (doneNow) finishDrawing();
    },
    onCam(e: CamEvent) {
      if (!mode && e.kind === "count" && e.level && e.level >= 1 && e.level <= 4) begin(MODES[e.level - 1]);
    },
    async command(op) {
      if (mode !== "doodle") return gl("game.draw.needDoodle");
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
        return gl("game.draw.saved", { file: path.split(/[\\/]/).pop() ?? "" });
      }
      const r = await (await import("../showAsk")).askCamera("custom", { picture: jpegBase64(c, 0.9), custom: gt("game.draw.aiPrompt") });
      return r.error ?? (r.answer || gl("game.draw.noIdea"));
    },
    stop() {
      over = true;
    },
  };
}
