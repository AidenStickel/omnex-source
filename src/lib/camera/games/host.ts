// Camera games (main window): starts and stops a game, feeds it the camera's events and a tick ten times a second,
// shows it the way the "Game view" setting says (the small Neon card next to CRT Bot, the full game window, or just
// him), talks the way "Game talk" says (hype, chill, silent), and keeps the local scoreboard (never synced):
// streaks, pixel trophies, the daily challenge and "he remembers". Force camera off ends any game at once.
// Part 4: hand games also get every vision frame (`frame`, up to 30 a second, for smooth drawing and quick reads);
// the first hand game runs "Teach me your hand" first (once, then from the Calibrate buttons); when a game ends the
// auto-improver may retune (track/learn.ts).
// Part 5: games that don't need the camera (word, trivia, puzzles) start without it and work with camera games off;
// puzzle games may read fingers when camera games are on. "trivia:voice" plays by voice only (no card, every line
// spoken, the mic opens after his questions). Finished games feed the leaderboards and the adaptive strength.
import { api } from "../../api";
import { onCam, type CamEvent } from "../camEvents";
import { botAnim, botLine } from "../botKit";
import { tell, voiceCtl } from "../../companion/cmdKit";
import { live } from "../../companion/live";
import { memNote } from "../../companion/memBus";
import { allowed, decodeCamera } from "../settings";
import { decodePlus, type CameraPlus } from "../plus";
import { FORCE_OFF_EVENT, FORCED_TEXT, forcedOff } from "../stream";
import { dayOf } from "../reactPlan";
import { checkDaily, gameName, GAMES, parseScores, record, remember, SCORES_KEY, TROPHIES, type GameId, type Outcome, type Scores } from "./scores";
import { addEntry, weekOf } from "./leaders";
import { adaptStep, parseRatings, strengthValue } from "./adaptive";
import { gameVoice } from "../gameFlags";
import { GAME_OP, GAME_STOP, setLastCard, type GameCardData } from "./card";
import type { Live, Needs } from "../loop";
import { tune } from "../../companion/tune.ts";
import { gl } from "./lines.ts";

export const GAME_EVENT = "omnex:camera-game";

export interface GameCtx {
  id: GameId | "calibrate";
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
  /** Calibration: start this game next (without calibrating again). */
  next?: (full: string) => void;
  /** Part 5: the camera runs for this game (always for camera games; optional for puzzle games). */
  cam: boolean;
  /** Part 5: voice only (no card or window; every line spoken; the mic opens after his questions). */
  voice: boolean;
  /** Part 5: his strength now, 0..1, and whether the setting is adaptive (then he may ease off inside a game). */
  strength: () => number;
  adaptive: boolean;
  /** Part 5: open the mic for an answer once he has said `line` (voice-only games, or as the setting says). */
  listen: (line: string) => void;
}

export interface Game {
  needs: Needs;
  start: () => void;
  tick: (now: number) => void;
  /** Every vision frame (hand games): the live view, as soon as it's there. */
  frame?: (l: Live, now: number) => void;
  onCam: (e: CamEvent) => void;
  /** A spoken answer while the game waits for one ("is it happy?"). True when it used it. */
  onSaid?: (text: string) => boolean;
  /** Something by voice: "save", "guess" (air drawing). Part 5: clicks on the card ("cell:4", "pick:2", "key:e"). */
  command?: (op: string) => Promise<string>;
  /** Part 5: everything said goes to onSaid word for word while it runs (word games). */
  hearAll?: boolean;
  stop: () => void;
}

type View = CameraPlus["gameView"];
let cur: { id: GameId | "calibrate"; game: Game; un: () => void; timer: number; card: GameCardData; plus: CameraPlus; view: View; players: 1 | 2; voice: boolean } | null = null;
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

/** Games that read your hands (they calibrate first, the first time). */
const HAND_GAMES = new Set<string>(["rps", "math", "draw", "simon", "copy"]);

async function factory(id: GameId | "calibrate", ctx: GameCtx): Promise<Game> {
  switch (id) {
    case "calibrate": return (await import("./gCalib")).calibGame(ctx);
    case "rps": return (await import("./gRps")).rpsGame(ctx);
    case "simon": return (await import("./gSimon")).simonGame(ctx);
    case "stare":
    case "peek": return (await import("./gStare")).stareGame(ctx);
    case "copy":
    case "charades": return (await import("./gCopy")).copyGame(ctx);
    case "reaction":
    case "math": return (await import("./gQuick")).quickGame(ctx);
    case "draw": return (await import("./gDraw")).drawGame(ctx);
    case "trivia": return (await import("./gTrivia")).triviaGame(ctx);
    case "song": return (await import("./gSong")).songGame(ctx);
    case "hangman":
    case "riddle": return (await import("./gWord")).wordGame(ctx);
    case "chain": return (await import("./gChain")).chainGame(ctx);
    case "twenty": return (await import("./gTwenty")).twentyGame(ctx);
    case "memory": return (await import("./gMemory")).memoryGame(ctx);
    case "ttt":
    case "c4": return (await import("./gBoard")).boardGame(ctx);
    case "sprint": return (await import("./gSprint")).sprintGame(ctx);
    case "slide": return (await import("./gSlide")).slideGame(ctx);
    case "dance": return (await import("./gDance")).danceGame(ctx);
    case "box": return (await import("./gBox")).boxGame(ctx);
  }
}

/** Part 5: the adaptive strength per game (this window's local storage, never synced). */
const RATINGS_KEY = "omnex.games.ratings";
const ratings = () => {
  try {
    return parseRatings(localStorage.getItem(RATINGS_KEY));
  } catch {
    return {} as Record<string, number>;
  }
};
function rate(id: string, o: Outcome) {
  const margin = o.margin ?? (o.result === "win" ? 1 : o.result === "lose" ? -1 : 0);
  const r = ratings();
  r[id] = adaptStep(r[id] ?? 0.5, margin, tune("game.adaptRate"));
  try {
    localStorage.setItem(RATINGS_KEY, JSON.stringify(r));
  } catch {
    // private mode: the rating lives only for this session
  }
}

let windowOpen = false;
/** Part 5: the small card's "big window" button opens the full game window for this game (typing, letter keys). */
let forceWindow = false;
function show(view: CameraPlus["gameView"], card: GameCardData | null) {
  setLastCard(card);
  window.dispatchEvent(new CustomEvent(GAME_EVENT, { detail: card }));
  if (live.on) tell("gamecard", view === "card" && card ? JSON.stringify(card) : "");
  // The full game window, or the card's stand-in while the desktop companion is off.
  const want = !!card && (view === "window" || (view === "card" && (!live.on || forceWindow)));
  if (want === windowOpen) return;
  windowOpen = want;
  void import("../../../components/camera/GameWindow").then((w) => (want ? w.showGameWindow() : w.hideGameWindow()));
}

/** Starts a game by id ("rps", "simon", "trivia:voice"…). Returns what to say when it can't. */
export async function startGame(full: string, noCalib = false): Promise<string> {
  const id = full.split(":")[0];
  const flags = full.slice(id.length + 1).split(":").filter(Boolean);
  const voice = flags.includes("voice");
  const arg = flags.filter((f) => f !== "voice").join(":") || undefined;
  const calib = id === "calibrate";
  const g = calib ? { id: "calibrate" as const, name: "Hands quick start", two: false } : GAMES.find((x) => x.id === id);
  if (!g) return gl("game.line.unknown");
  const learn = await import("../track/learn");
  // The first hand game: "Teach me your hand" first, then the game.
  if (!calib && !noCalib && HAND_GAMES.has(g.id) && learn.needsCalibration()) return startGame(`calibrate:${full}`);
  const need = calib || ("cam" in g && g.cam === "need");
  if (need && forcedOff()) return FORCED_TEXT;
  const raw = await api.settingsAll().catch(() => ({}));
  const s = decodeCamera(raw);
  const camOk = !forcedOff() && allowed(s, "games", false);
  if (need && !camOk) return gl("game.line.off");
  // Puzzle games read fingers and signs only when camera games are on (and the setting allows it).
  const cam = need || ("cam" in g && g.cam === "opt" && camOk && tune("game.input.camera") === "auto" && arg !== "nocam");
  stopGame(true);
  const plus = decodePlus(raw);
  const players: 1 | 2 = g.two && plus.players === 2 && !voice ? 2 : 1;
  const talk = plus.gameTalk;
  const view: View = voice ? "him" : plus.gameView;
  const setting = String(tune("game.strength"));
  const ctx: GameCtx = {
    id: g.id,
    arg,
    plus,
    players,
    rnd: Math.random,
    live: () => liveNow(),
    say: (text, big = false) => void botLine(text, voice ? "voice" : talk === "silent" ? "bubble" : talk === "hype" || big ? "voice" : "bubble"),
    anim: (a, fb) => botAnim(a, fb),
    card: (c) => {
      if (!cur || cur.id !== g.id) return;
      const next = { ...cur.card, ...c };
      if (typeof next.timer === "number") next.timer = Math.round(next.timer * 20) / 20;
      // Only changes go out (games update the card every tick).
      if (JSON.stringify(next) === JSON.stringify(cur.card)) return;
      cur.card = next;
      show(view, view === "him" ? null : cur.card);
    },
    end: (o, line) => void finish(g.id, o, line),
    scores: readScores,
    next: (nx) => {
      stopGame(true);
      void startGame(nx, true).then((why) => why && notice(why));
    },
    cam,
    voice,
    strength: () => strengthValue(setting, ratings()[g.id] ?? 0.5),
    adaptive: setting === "adaptive",
    listen: (line) => {
      const when = tune("game.voice.listen");
      if (when === "never" || (when === "voice" && !voice)) return;
      const game0 = cur?.game;
      window.setTimeout(() => {
        if (cur?.game && cur.game === game0) void voiceCtl().then((c) => c.listen(false)).catch(() => {});
      }, 500 + line.length * tune("game.voice.msPerChar"));
    },
  };
  const game = await factory(g.id, ctx);
  // A game that asks for nothing from the camera (memory with colors) runs without it.
  const camOn = cam && Object.values(game.needs).some(Boolean);
  const un = onCam((e) => cur?.game === game && game.onCam(e));
  const off = () => stopGame(false, gl("game.line.cameraOff"));
  const stopBtn = () => stopGame();
  // The full game window's buttons (doodle colors, undo, save…).
  const opBtn = (e: Event) => {
    const op = (e as CustomEvent<string>).detail;
    if (cur?.game !== game) return;
    if (op === "window") {
      forceWindow = true;
      return show(view, view === "him" ? null : cur.card);
    }
    // Part 5: an answer typed in the full game window counts like a spoken one.
    if (op.startsWith("text:") && game.onSaid) return void game.onSaid(op.slice(5));
    if (game.command) void game.command(op).then((r) => r && ctx.say(r));
  };
  if (camOn) window.addEventListener(FORCE_OFF_EVENT, off);
  window.addEventListener(GAME_STOP, stopBtn);
  window.addEventListener(GAME_OP, opBtn);
  const timer = window.setInterval(() => {
    if (camOn && forcedOff()) return off();
    if (cur?.game === game) game.tick(performance.now());
  }, tune("game.tickMs"));
  let unLive: () => void = () => {};
  cur = { id: g.id, game, un: () => (un(), unLive(), window.removeEventListener(FORCE_OFF_EVENT, off), window.removeEventListener(GAME_STOP, stopBtn), window.removeEventListener(GAME_OP, opBtn)), timer, plus, view, players, voice, card: { game: g.id, title: (calib ? g.name : gameName(g.id)) + (players === 2 ? " · 2 players" : ""), cam: camOn } };
  if (camOn) {
    liveMod = await import("../loop");
    if (game.frame) unLive = liveMod.onLive((l) => cur?.game === game && game.frame?.(l, performance.now()));
    await liveMod.want("game", true, game.needs);
    const err = liveMod.liveView().error;
    if (err && cur?.game === game) {
      stopGame(true);
      return err;
    }
  }
  gameVoice.full = !!game.hearAll;
  const memo = calib ? "" : remember(readScores(), g.id as GameId, dayOf(new Date()), yesterday());
  if (voice) ctx.say(gl("game.p5.voiceHello", { game: gameName(g.id).toLowerCase() }), true);
  else if (memo) ctx.say(memo);
  if (view === "him") show("him", null);
  if (camOn) learn.setGameContext(calib ? "calibration" : g.id);
  game.start();
  if (!calib) memNote({ kind: "game:start", game: g.id, at: Date.now() });
  return "";
}

let liveMod: typeof import("../loop") | null = null;
function liveNow(): Live {
  if (cur && !cur.card.cam) return { hands: [], signs: [], faces: [] } as unknown as Live;
  return (liveMod?.liveView() ?? { hands: [], signs: [], faces: [] }) as Live;
}

/** Ends the current game without a result (Stop, "stop the game", another game, Force camera off). */
export function stopGame(quiet = false, why = "") {
  if (!cur) return;
  const c = cur;
  cur = null;
  memNote({ kind: "game:stop", game: c.id, at: Date.now() });
  window.clearInterval(c.timer);
  c.un();
  gameVoice.full = false;
  forceWindow = false;
  try {
    c.game.stop();
  } catch {
    // a game that failed to stop still ends
  }
  if (c.card.cam) void liveMod?.want("game", false);
  show("card", null);
  if (c.card.cam) void import("../track/learn").then((m) => m.afterGame()).catch(() => {});
  if (!quiet) void botLine(why || gl("game.line.stopped"), "bubble");
}

async function finish(id: GameId | "calibrate", o: Outcome | null, line?: string) {
  if (ending || cur?.id !== id) return;
  ending = true;
  try {
    const day = dayOf(new Date());
    const trophies: string[] = [];
    if (o) {
      const r = record(readScores(), o, day);
      trophies.push(...r.trophies);
      const d = checkDaily(r.s, day, id as GameId, o.score ?? o.me ?? (o.result === "win" ? 1 : 0));
      trophies.push(...d.trophies);
      // Part 5: the leaderboard (both players' scores in a two-player game) and the adaptive strength.
      let s2 = d.s;
      let rank = 0;
      let week = false;
      if (typeof o.score === "number" && Number.isFinite(o.score) && o.score > 0) {
        const two = cur?.players === 2;
        const a = addEntry(s2, o.game, { score: o.score, day, who: o.who ?? (two ? "Player 1" : "You"), lowerBetter: o.lowerBetter });
        s2 = a.s;
        rank = a.rank;
        week = a.weekBest && readScores().weeks?.[o.game]?.[weekOf(day)] !== undefined;
        if (two && typeof o.p2 === "number" && o.p2 > 0) s2 = addEntry(s2, o.game, { score: o.p2, day, who: "Player 2", lowerBetter: o.lowerBetter }).s;
      }
      if (cur?.players !== 2) rate(id, o);
      saveScores(s2);
      // Memory of you: a first game, a first win, a new record, a streak or a trophy becomes a moment (memory/learn.ts).
      const st = s2.games[o.game];
      if (st && cur?.players !== 2) memNote({ kind: "game:end", game: o.game, name: gameName(o.game), result: o.result, best: r.best, score: o.score, streak: st.streak, played: st.played, won: st.won, trophies: trophies.map((t) => TROPHIES.find((x) => x.id === t)?.name ?? t), at: Date.now() });
      if (d.done) line = `${line ? line + " " : ""}${gl("game.line.daily")}`;
      if (r.best) line = `${line ? line + " " : ""}${gl("game.line.best")}`;
      else if (week) line = `${line ? line + " " : ""}${gl("game.p5.weekBest")}`;
      else if (rank > 1 && rank <= 3) line = `${line ? line + " " : ""}${gl("game.p5.rank", { rank })}`;
    }
    if (line) void botLine(line, cur?.voice || cur?.plus.gameTalk !== "silent" ? "voice" : "bubble");
    const names = trophies.map((t) => TROPHIES.find((x) => x.id === t)?.name ?? t);
    if (names.length) {
      botAnim("trophy", "excited");
      if (cur) show(cur.view, cur.view === "him" ? null : { ...cur.card, trophy: names.join(", ") });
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
  if (!cur?.game.command) return op ? gl("game.line.drawFirst") : "";
  return cur.game.command(op);
}
