// Camera game: free doodle in the air (air drawing, mode 3). Draw with the pen-down sign; an open palm is the eraser;
// peace = next color, rock-on = next thickness, thumbs down = undo, thumbs up = "what did I draw?" (Pictionary: the
// local vision model guesses, a cloud one only if Show-and-ask's setting allows it). Also by voice and the full game
// window's buttons: save (a PNG in the camera folder), send to AI Chat, put in Notes, undo, clear, color, thicker.
import { invoke } from "@tauri-apps/api/core";
import type { CamEvent } from "../camEvents";
import type { Live } from "../loop";
import type { Hand } from "../track/handTrack";
import { palmOf } from "../track/handTrack";
import { NAVIGATE } from "../../api";
import { canvasBytes, jpegBase64, saveBytes } from "../frame";
import { fileName } from "../files";
import { award, parseScores, SCORES_KEY } from "./scores";
import { dayOf } from "../reactPlan";
import { gameVoice } from "../gameFlags";
import { penParams, trackSettings } from "../track/learn";
import { smoothStroke, type Pt } from "./airDraw";
import { AirPen, type Cursor } from "./airPen";
import { packStrokes } from "./card";
import type { Game, GameCtx } from "./host";

export const COLORS = ["#ffa53c", "#4fc3f7", "#81c784", "#f06292", "#fff176", "#ffffff"];
const COLOR_NAME = ["orange", "blue", "green", "pink", "yellow", "white"];
export const WIDTHS = [4, 8, 14];
type DStroke = { pts: Pt[]; color: string; width: number };

/** Removes the parts of strokes inside the eraser circle (strokes split where it cut them). Pure. */
export function eraseAt(strokes: DStroke[], c: Pt, r: number): DStroke[] {
  const out: DStroke[] = [];
  for (const s of strokes) {
    let cur: Pt[] = [];
    for (const p of s.pts) {
      if (Math.hypot(p.x - c.x, p.y - c.y) <= r) {
        if (cur.length > 1) out.push({ ...s, pts: cur });
        cur = [];
      } else cur.push(p);
    }
    if (cur.length > 1) out.push({ ...s, pts: cur });
  }
  return out;
}

export function doodleGame(ctx: GameCtx): Game {
  const ts = trackSettings();
  const pen = new AirPen(ts.pen, penParams(), 999999);
  let strokes: DStroke[] = [];
  const undo: DStroke[][] = [];
  let color = 0;
  let width = 1;
  let over = false;
  let lastCard = 0;
  let erasing = false;
  let guessed = "";

  const snapshot = () => {
    undo.push(strokes.map((s) => ({ ...s, pts: [...s.pts] })));
    if (undo.length > 30) undo.shift();
  };
  const card = (cursor: Cursor | null, extra: Record<string, unknown> = {}) => {
    const all = [...strokes, ...pen.pen.strokes.map((p) => ({ pts: p, color: COLORS[color], width: WIDTHS[width] }))];
    ctx.card({ strokes: packStrokes(all.map((s) => s.pts)), colors: all.map((s) => s.color), widths: all.map((s) => s.width), cursor, tool: { color: COLORS[color], width: WIDTHS[width] }, ...extra });
  };

  const canvas = () => {
    const c = document.createElement("canvas");
    c.width = 800;
    c.height = 600;
    const g = c.getContext("2d");
    if (!g) return c;
    g.fillStyle = "#121016";
    g.fillRect(0, 0, c.width, c.height);
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const s of strokes) {
      g.strokeStyle = s.color;
      g.lineWidth = s.width * 1.6;
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(p.x * c.width, p.y * c.height) : g.moveTo(p.x * c.width, p.y * c.height)));
      g.stroke();
    }
    return c;
  };
  const savePng = async () => saveBytes(fileName("photo", new Date()).replace(/^Omnex \S+/, "Omnex doodle"), await canvasBytes(canvas()));

  const ops: Record<string, () => Promise<string>> = {
    async undo() {
      const prev = undo.pop();
      if (!prev) return "Nothing to undo.";
      strokes = prev;
      card(null);
      return "";
    },
    async clear() {
      snapshot();
      strokes = [];
      card(null);
      return "Cleared.";
    },
    async color() {
      color = (color + 1) % COLORS.length;
      card(null);
      return `Now ${COLOR_NAME[color]}.`;
    },
    async thicker() {
      width = Math.min(WIDTHS.length - 1, width + 1);
      card(null);
      return "Thicker.";
    },
    async thinner() {
      width = Math.max(0, width - 1);
      card(null);
      return "Thinner.";
    },
    async size() {
      width = (width + 1) % WIDTHS.length;
      card(null);
      return ["Thin pen.", "Medium pen.", "Thick pen."][width];
    },
    async save() {
      if (!strokes.length) return "Draw something first!";
      const path = await savePng();
      try {
        const r = award(parseScores(localStorage.getItem(SCORES_KEY)), "artist", dayOf(new Date()));
        if (r.earned) {
          localStorage.setItem(SCORES_KEY, JSON.stringify(r.s));
          ctx.card({ trophy: "Air artist" });
          ctx.anim("trophy", "excited");
        }
      } catch {
        // no trophy in private mode
      }
      return `Saved your doodle: ${path.split(/[\\/]/).pop()}`;
    },
    async chat() {
      if (!strokes.length) return "Draw something first!";
      const path = await savePng();
      window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
      window.setTimeout(() => window.dispatchEvent(new CustomEvent("omnex:prefill-composer", { detail: { text: "Here's a doodle I drew in the air.", paths: [path] } })), 500);
      return "It's in AI Chat, ready to send.";
    },
    async notes() {
      if (!strokes.length) return "Draw something first!";
      const path = await savePng();
      const d = new Date();
      const note = await invoke<{ id: string }>("note_save", { note: { id: null, title: `Air doodle ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`, body: guessed ? `CRT Bot guessed: ${guessed}` : "", items: [], pinned: false } });
      await invoke("note_attach_paths", { noteId: note.id, paths: [path] });
      return "Saved to Notes.";
    },
    async guess() {
      if (!strokes.length) return "Draw something first!";
      ctx.anim("drawguess", "thinking");
      const r = await (await import("../showAsk")).askCamera("custom", { picture: jpegBase64(canvas(), 0.9), custom: "We're playing Pictionary. This drawing was made in the air with a finger. What is it a drawing of? Answer with just the thing's name, like \"a house\" or \"a cat\"." });
      if (r.error) return r.error;
      guessed = (r.answer || "").replace(/[.!]+$/, "").trim();
      if (!guessed) return "I can't tell what that is!";
      gameVoice.guessing = true;
      window.setTimeout(() => (gameVoice.guessing = false), 10000);
      ctx.card({ line: `Is it ${guessed}?` });
      return `Is it ${guessed}?`;
    },
  };

  return {
    needs: { hands: true },
    start() {
      card(null, { big: "Free doodle", line: "Peace = color · rock on = thickness · open palm = eraser · thumbs down = undo · thumbs up = guess", strokes: [] });
      ctx.say("Doodle anything! Peace sign changes color, rock on changes thickness, open palm erases, thumbs down undoes, thumbs up and I'll guess it.");
    },
    tick() {},
    frame(l: Live, now: number) {
      if (over) return;
      const h = (l.hands?.[0] as Hand | undefined) ?? null;
      // The eraser: an open palm wipes what's under it.
      if (h && l.sign === "palm") {
        const c = palmOf(h);
        const at = { x: 1 - (h[0].x + h[5].x + h[9].x + h[13].x + h[17].x) / 5, y: c.y };
        if (!erasing) snapshot();
        erasing = true;
        pen.reset();
        strokes = eraseAt(strokes, at, 0.06);
        if (now - lastCard > 90) {
          lastCard = now;
          card({ ...at, mode: "erase" });
        }
        return;
      }
      erasing = false;
      const r = pen.frame(h, now);
      if (!r.down && pen.pen.strokes.length) {
        const d = pen.take();
        const add = d.strokes.filter((s) => s.length > 1).map((s) => ({ pts: smoothStroke(s), color: COLORS[color], width: WIDTHS[width] }));
        if (add.length) {
          snapshot();
          strokes.push(...add);
        }
      }
      if (now - lastCard > 90) {
        lastCard = now;
        card(r.cursor);
      }
    },
    onCam(e: CamEvent) {
      if (e.kind !== "sign") return;
      const op = e.id === "peace" ? "color" : e.id === "rockOn" ? "size" : e.id === "thumbsDown" ? "undo" : e.id === "thumbsUp" ? "guess" : "";
      if (op) void ops[op]().then((t) => t && ctx.say(t));
    },
    onSaid(text) {
      if (!guessed) return false;
      const t = text.toLowerCase();
      if (/^(yes|yeah|yep|right|correct)\b/.test(t)) {
        ctx.anim("windance", "excited");
        ctx.say("Yes! I'm good at this.");
      } else {
        const m = t.match(/(?:its|it is|it was|thats|no)\s+(?:a |an |the )?(.+)$/);
        ctx.anim("soreloser", "sorry");
        const it = m ? m[1] : t.replace(/^(a|an|the)\s+/, "");
        ctx.say(it && !/^no\b/.test(it) ? `Oh, ${it}! I see it now.` : "Aw, what was it?");
      }
      guessed = "";
      gameVoice.guessing = false;
      return true;
    },
    async command(op) {
      const f = ops[op];
      return f ? f() : "";
    },
    stop() {
      over = true;
      gameVoice.guessing = false;
    },
  };
}
