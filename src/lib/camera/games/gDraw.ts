// Camera game: air drawing. Pen down is a setting (index finger up, or a pinch), with hysteresis so strokes don't
// break; a cursor and the smoothed strokes show on the card. Modes: shapes and numbers ("draw what I say"), letters
// (spell a word one letter at a time, capitals and lowercase), free doodle (gDoodle.ts: colors, thickness, erase,
// undo, he guesses it, save / share) and air commands (check = yes, X = cancel, circle = repeat, arrow = next). Pick
// the mode with 1–4 fingers, or start "draw:letters" etc. from the Games panel. Part 4: every vision frame feeds the
// pen (up to 30 a second); the $Q recognizer reads the drawing; a drawing that matched what was asked for (or that
// you corrected: "no, it's a B") teaches the recognizer your style.
import type { CamEvent } from "../camEvents";
import type { Live } from "../loop";
import type { Hand } from "../track/handTrack";
import { glyphNames, labelFromSpeech, matchesTarget, recognize, sayGlyph, type DrawMode, type Pt } from "./airDraw";
import { packStrokes } from "./card";
import { runCommand } from "../botKit";
import { gameVoice } from "../gameFlags";
import { tune } from "../../companion/tune";
import { learnStroke, penParams, trackSettings } from "../track/learn";
import { AirPen } from "./airPen";
import type { Game, GameCtx } from "./host";

type Mode = DrawMode | "doodle";
const MODES: Mode[] = ["shapes", "letters", "doodle", "commands"];
const WORDS = ["CAT", "SUN", "HI", "BOT", "FUN", "YES", "OK", "DOG", "cat", "sun", "hi", "dog", "fun", "yes"];
const CMD: Record<string, string> = { check: "yes", x: "cancel", circle: "say that again", arrow: "next" };
const shown = (n: string) => (n === "x" ? "X" : n);

export function drawGame(ctx: GameCtx): Game {
  const ts = trackSettings();
  const pen = new AirPen(ts.pen, penParams(), ts.doneMs);
  let mode: Mode | null = (MODES as string[]).includes(ctx.arg ?? "") ? (ctx.arg as Mode) : null;
  let sub: Game | null = null;
  let target = "";
  let word = "";
  let at = 0;
  let right = 0;
  let tries = 0;
  let over = false;
  let lastCard = 0;
  let last: { strokes: Pt[][]; raw: { x: number; y: number; t: number }[][]; until: number } | null = null;
  const penHint = ts.pen === "pinch" ? "Pinch to draw · open your fingers to lift the pen" : "Index finger up to draw · curl it to lift the pen";

  const newTarget = () => {
    const names = glyphNames("shapes");
    target = names[Math.floor(ctx.rnd() * names.length) % names.length];
    ctx.card({ big: `Draw ${sayGlyph(target)}`, line: `${right} right · ${tries} of 5`, strokes: [], hint: penHint });
    ctx.say(`Draw ${sayGlyph(target)}!`);
  };
  const wordCard = () => word.split("").map((c, i) => (i < at ? c : "_")).join(" ");
  const newWord = () => {
    word = WORDS[Math.floor(ctx.rnd() * WORDS.length) % WORDS.length];
    at = 0;
    const low = word === word.toLowerCase();
    ctx.card({ big: wordCard(), line: `Spell ${word}${low ? " in lowercase" : ""}, one letter at a time.`, strokes: [], hint: penHint });
    ctx.say(`Spell ${word.split("").join(", ")}${low ? ", in small letters" : ""}. One letter at a time.`);
  };

  const begin = async (m: Mode) => {
    mode = m;
    right = 0;
    tries = 0;
    pen.reset();
    ctx.anim("drawguess", "thinking");
    if (m === "doodle") {
      sub = (await import("./gDoodle")).doodleGame(ctx);
      sub.start();
    } else if (m === "shapes") newTarget();
    else if (m === "letters") newWord();
    else {
      ctx.card({ big: "Air commands", line: "Check = yes · X = cancel · circle = repeat · arrow = next", strokes: [], hint: penHint });
      ctx.say("Air commands! Draw a check for yes, an X to cancel, a circle to repeat, an arrow for next.");
    }
  };

  /** Keep the drawing a few seconds so "no, it's a B" can correct it. */
  const keepForFix = (strokes: Pt[][], raw: { x: number; y: number; t: number }[][]) => {
    last = { strokes, raw, until: performance.now() + 8000 };
    gameVoice.guessing = true;
  };

  const finishDrawing = () => {
    const { strokes, raw } = pen.take();
    if (!mode || mode === "doodle") return;
    const top = recognize(strokes, mode);
    const best = top[0];
    const saw = best ? `I saw: ${shown(best.name)} (${Math.round(best.score * 100)}%)` : "I couldn't read that.";
    keepForFix(strokes, raw);
    if (mode === "commands") {
      if (best && best.score > tune("track.draw.cmdMin") && CMD[best.name]) {
        ctx.card({ big: shown(best.name), line: `→ ${CMD[best.name]}`, strokes: [] });
        void runCommand(CMD[best.name]);
      } else ctx.card({ line: `${saw} Try again.`, strokes: [] });
      return;
    }
    const min = tune("track.draw.minScore");
    if (mode === "shapes") {
      tries++;
      const ok = matchesTarget(top, target, min);
      if (ok) {
        right++;
        learnStroke(target, strokes, raw, "game");
      }
      ctx.anim(ok ? "happy" : "drawguess", ok ? "happy" : "thinking");
      ctx.card({ line: `${saw} · ${right} right · ${tries} of 5`, strokes: [] });
      ctx.say(ok ? "Yes! Nice drawing." : `Hmm, that looked like ${best ? sayGlyph(best.name) : "a scribble"}.`);
      if (tries >= 5) {
        over = true;
        return ctx.end({ game: "draw", result: right >= 3 ? "win" : "done", score: right }, `You drew ${right} of 5 right!`);
      }
      return void window.setTimeout(() => !over && newTarget(), 1500);
    }
    // Letters: the asked-for letter in the top three (capital or lowercase both count unless they look different).
    const want = word[at];
    const exact = matchesTarget(top, want, min);
    const anyCase = exact || top.slice(0, 3).some((t) => t.name.toLowerCase() === want.toLowerCase() && t.score >= min);
    if (anyCase) {
      if (exact) learnStroke(want, strokes, raw, "game");
      at++;
      right++;
      ctx.card({ big: wordCard(), line: saw, strokes: [] });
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
    } else {
      ctx.card({ line: `${saw} Try ${want} again.`, strokes: [] });
      ctx.say(best ? `That looked like ${sayGlyph(best.name)}. Try ${want} again.` : `Try ${want} again.`);
    }
  };

  return {
    needs: { hands: true },
    start() {
      ctx.anim("drawguess", "thinking");
      if (mode) return void begin(mode);
      ctx.card({ big: "Air drawing", line: "1 = shapes & numbers · 2 = letters · 3 = doodle · 4 = commands", hint: "Hold up fingers to pick." });
      ctx.say("Air drawing! Hold up one finger for shapes, two for letters, three for a doodle, or four for air commands.", true);
    },
    tick(now) {
      if (sub) return sub.tick(now);
      if (last && now > last.until) {
        last = null;
        gameVoice.guessing = false;
      }
    },
    frame(l: Live, now: number) {
      if (sub) return sub.frame?.(l, now);
      if (over || !mode) return;
      const r = pen.frame((l.hands?.[0] as Hand | undefined) ?? null, now);
      if (now - lastCard > 90) {
        lastCard = now;
        ctx.card({ strokes: packStrokes(pen.pen.strokes), cursor: r.cursor });
      }
      if (r.done) finishDrawing();
    },
    onCam(e: CamEvent) {
      if (sub) return sub.onCam(e);
      if (!mode && e.kind === "count" && e.level && e.level >= 1 && e.level <= 4) void begin(MODES[e.level - 1]);
    },
    onSaid(text) {
      if (sub) return sub.onSaid?.(text) ?? false;
      if (!last) return false;
      const label = labelFromSpeech(text);
      if (!label) return false;
      learnStroke(label, last.strokes, last.raw, "fix");
      ctx.say(`Got it, that was ${sayGlyph(label)}. I'll remember your style.`);
      last = null;
      gameVoice.guessing = false;
      return true;
    },
    async command(op) {
      if (sub?.command) return sub.command(op);
      return "Switch to a free doodle first: start air drawing and hold up three fingers.";
    },
    stop() {
      over = true;
      gameVoice.guessing = false;
      sub?.stop();
    },
  };
}
