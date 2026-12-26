// Camera games (main window): starts and stops a game, feeds it the camera's events and a tick ten times a second,
// shows it the way the "Game view" setting says (the small Neon card next to CRT Bot, the full game window, or just
// him), talks the way "Game talk" says (hype, chill, silent), and keeps the local scoreboard (never synced):
// streaks, pixel trophies, the daily challenge and "he remembers". Force camera off ends any game at once.
import { api } from "../../api";
import { onCam, type CamEvent } from "../camEvents";
import { botAnim, botLine } from "../botKit";
import { tell } from "../../companion/cmdKit";
import { live } from "../../companion/live";
import { allowed, decodeCamera } from "../settings";
import { decodePlus, type CameraPlus } from "../plus";
import { FORCE_OFF_EVENT, FORCED_TEXT, forcedOff } from "../stream";
import { dayOf } from "../reactPlan";
import { checkDaily, gameName, GAMES, parseScores, record, remember, SCORES_KEY, TROPHIES, type GameId, type Outcome, type Scores } from "./scores";
import { GAME_STOP, setLastCard, type GameCardData } from "./card";
import type { Live, Needs } from "../loop";
import { tune } from "../../companion/tune.ts";
import { gl } from "./lines.ts";

export const GAME_EVENT = "omnex:camera-game";

export interface GameCtx {
  id: GameId;
  /** A mode from the Games panel ("draw:letters" → "letters"). */
  arg?: string;
  plus: CameraPlus;
  players: 1 | 2;
  rnd: () => number;
  live: () => Live;
  /** A line in the game talk style; `big` lines (results) are spoken even when chill. */
  say: (text: string, big?: boolean) => void;
  anim: (id: string, fallback: string) => void;
  card: (c: Partial<GameCardData>) => void;
  /** The game is over: scores, trophies, the daily challenge, then it stops. */
  end: (o: Outcome | null, line?: string) => void;
  /** The current game's scores (read-only). */
  scores: () => Scores;
}

export interface Game {
  needs: Needs;
  start: () => void;
  tick: (now: number) => void;
  onCam: (e: CamEvent) => void;
  /** A spoken answer while the game waits for one ("is it happy?"). True when it used it. */
  onSaid?: (text: string) => boolean;
  /** Something by voice: "save", "guess" (air drawing). */
  command?: (op: string) => Promise<string>;
  stop: () => void;
}

let cur: { id: GameId; game: Game; un: () => void; timer: number; card: GameCardData; plus: CameraPlus } | null = null;
let ending = false;

export const currentGame = () => cur?.id ?? null;
export function readScores(): Scores {
  try {
    return parseScores(localStorage.getItem(SCORES_KEY));
  } catch {
    return parseScores(null);
  }
}
function saveScores(s: Scores) {
  try {
    localStorage.setItem(SCORES_KEY, JSON.stringify(s));
  } catch {
    // private mode: scores live only for this session
  }
  window.dispatchEvent(new Event(SCORES_KEY));
}
const yesterday = () => dayOf(new Date(Date.now() - 86400000));

async function factory(id: GameId, ctx: GameCtx): Promise<Game> {
  switch (id) {
    case "rps": return (await import("./gRps")).rpsGame(ctx);
    case "simon": return (await import("./gSimon")).simonGame(ctx);
    case "stare":
    case "peek": return (await import("./gStare")).stareGame(ctx);
    case "copy":
    case "charades": return (await import("./gCopy")).copyGame(ctx);
    case "reaction":
    case "math": return (await import("./gQuick")).quickGame(ctx);
    case "draw": return (await import("./gDraw")).drawGame(ctx);
  }
}

let windowOpen = false;
function show(view: CameraPlus["gameView"], card: GameCardData | null) {
  setLastCard(card);
  window.dispatchEvent(new CustomEvent(GAME_EVENT, { detail: card }));
  if (live.on) tell("gamecard", view === "card" && card ? JSON.stringify(card) : "");
  // The full game window, or the card's stand-in while the desktop companion is off.
  const want = !!card && (view === "window" || (view === "card" && !live.on));
  if (want === windowOpen) return;
  windowOpen = want;
  void import("../../../components/camera/GameWindow").then((w) => (want ? w.showGameWindow() : w.hideGameWindow()));
}

/** Starts a camera game by id ("rps", "simon", …). Returns what to say when it can't. */
export async function startGame(full: string): Promise<string> {
  const [id, arg] = full.split(":");
  const g = GAMES.find((x) => x.id === id);
  if (!g) return gl("game.line.unknown");
  if (forcedOff()) return FORCED_TEXT;
  const raw = await api.settingsAll().catch(() => ({}));
  const s = decodeCamera(raw);
  if (!allowed(s, "games", false)) return gl("game.line.off");
  stopGame(true);
  const plus = decodePlus(raw);
  const players: 1 | 2 = g.two && plus.players === 2 ? 2 : 1;
  const talk = plus.gameTalk;
  const ctx: GameCtx = {
    id: g.id,
    arg,
    plus,
    players,
    rnd: Math.random,
    live: () => liveNow(),
    say: (text, big = false) => void botLine(text, talk === "silent" ? "bubble" : talk === "hype" || big ? "voice" : "bubble"),
    anim: (a, fb) => botAnim(a, fb),
    card: (c) => {
      if (!cur || cur.id !== g.id) return;
      const next = { ...cur.card, ...c };
      if (typeof next.timer === "number") next.timer = Math.round(next.timer * 20) / 20;
      // Only changes go out (games update the card every tick).
      if (JSON.stringify(next) === JSON.stringify(cur.card)) return;
      cur.card = next;
      show(plus.gameView, plus.gameView === "him" ? null : cur.card);
    },
    end: (o, line) => void finish(g.id, o, line),
    scores: readScores,
  };
  const game = await factory(g.id, ctx);
  const un = onCam((e) => cur?.game === game && game.onCam(e));
  const off = () => stopGame(false, gl("game.line.cameraOff"));
  const stopBtn = () => stopGame();
  window.addEventListener(FORCE_OFF_EVENT, off);
  window.addEventListener(GAME_STOP, stopBtn);
  const timer = window.setInterval(() => {
    if (forcedOff()) return off();
    if (cur?.game === game) game.tick(performance.now());
  }, tune("game.tickMs"));
  cur = { id: g.id, game, un: () => (un(), window.removeEventListener(FORCE_OFF_EVENT, off), window.removeEventListener(GAME_STOP, stopBtn)), timer, plus, card: { game: g.id, title: gameName(g.id) + (players === 2 ? " · 2 players" : "") } };
  liveMod = await import("../loop");
  await liveMod.want("game", true, game.needs);
  const err = liveMod.liveView().error;
  if (err && cur?.game === game) {
    stopGame(true);
    return err;
  }
  const memo = remember(readScores(), g.id, dayOf(new Date()), yesterday());
  if (memo) ctx.say(memo);
  if (plus.gameView === "him") show("him", null);
  game.start();
  return "";
}

let liveMod: typeof import("../loop") | null = null;
function liveNow(): Live {
  return (liveMod?.liveView() ?? { hands: [], signs: [], faces: [] }) as Live;
}

/** Ends the current game without a result (Stop, "stop the game", another game, Force camera off). */
export function stopGame(quiet = false, why = "") {
  if (!cur) return;
  const c = cur;
  cur = null;
  window.clearInterval(c.timer);
  c.un();
  try {
    c.game.stop();
  } catch {
    // a game that failed to stop still ends
  }
  void liveMod?.want("game", false);
  show("card", null);
  if (!quiet) void botLine(why || gl("game.line.stopped"), "bubble");
}

async function finish(id: GameId, o: Outcome | null, line?: string) {
  if (ending || cur?.id !== id) return;
  ending = true;
  try {
    const day = dayOf(new Date());
    const trophies: string[] = [];
    if (o) {
      const r = record(readScores(), o, day);
      trophies.push(...r.trophies);
      const d = checkDaily(r.s, day, id, o.score ?? o.me ?? (o.result === "win" ? 1 : 0));
      trophies.push(...d.trophies);
      saveScores(d.s);
      if (d.done) line = `${line ? line + " " : ""}${gl("game.line.daily")}`;
      if (r.best) line = `${line ? line + " " : ""}${gl("game.line.best")}`;
    }
    if (line) void botLine(line, cur?.plus.gameTalk === "silent" ? "bubble" : "voice");
    const names = trophies.map((t) => TROPHIES.find((x) => x.id === t)?.name ?? t);
    if (names.length) {
      botAnim("trophy", "excited");
      if (cur) show(cur.plus.gameView === "him" ? "him" : cur.plus.gameView, cur.plus.gameView === "him" ? null : { ...cur.card, trophy: names.join(", ") });
      void botLine(gl("game.line.trophy", { names: names.join(", ") }), "bubble");
    }
    window.setTimeout(() => cur?.id === id && stopGame(true), names.length ? tune("game.endTrophyDelayMs") : tune("game.endDelayMs"));
  } finally {
    ending = false;
  }
}

/** A line in his bubble (a game that couldn't start from his menu says why). */
export const notice = (text: string) => void botLine(text, "bubble");

/** A voice answer for the running game ("is it surprised?"). */
export function gameHeard(text: string): boolean {
  return !!cur?.game.onSaid?.(text);
}

/** "Save the drawing", "what did I draw?" (air drawing). */
export async function gameCommand(op: string): Promise<string> {
  if (!cur?.game.command) return op === "save" || op === "guess" ? gl("game.line.drawFirst") : "";
  return cur.game.command(op);
}
