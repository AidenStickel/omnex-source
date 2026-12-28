// Argus's popup cards (owner, 2026-12-27: "more popup boxes for different things, especially for the daddy's home
// bit"): the richer parts a HUD panel can carry beside its title and lines. Each card has a kind (welcome, now
// playing, while you were away, system status, timer, answer, alert, what I'm doing), a headline, clickable rows,
// meters, a progress bar, a countdown and buttons. hud.ts cleans whole panels with cleanRich(); HudCards.tsx draws
// them. Pure: tests in tests/ui/argusPopups.test.mjs.

export const CARD_KINDS = ["text", "welcome", "nowPlaying", "away", "system", "timer", "answer", "alert", "activity"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export type CardLevel = "info" | "warn" | "urgent";

/** A clickable line: `open` is the Omnex page it opens ("downloads", "companion", "voicecontrol"…). `tag` groups the
 *  "What I'm doing" card's rows (doing / waiting on you). */
export interface CardRow { text: string; open?: string; tag?: "doing" | "waiting"; level?: CardLevel }
/** A bar with a label and a value ("CPU", 12, "12% · 55°C"); pct null = no bar, just the value. */
export interface Meter { label: string; pct: number | null; value: string; warn?: boolean }
/** A button: "stop" (the welcome song), "open:<page>", "dismiss". */
export interface CardButton { label: string; action: string }

export interface RichParts {
  kind: CardKind;
  /** The headline ("Welcome home, sir.", the song's title, a timer's name). */
  big?: string;
  /** The small line under it (the time and date, the question that was asked). */
  sub?: string;
  /** A paragraph (an answer). */
  body?: string;
  rows?: CardRow[];
  meters?: Meter[];
  /** Seconds played of seconds in all (now playing). */
  progress?: { pos: number; len: number };
  /** A countdown's end (epoch ms; the companion window counts down by itself). */
  endsAt?: number;
  buttons?: CardButton[];
  level?: CardLevel;
  /** A status line under the meters ("All systems nominal."). */
  status?: string;
  /** Album art (Spotify), as a data: picture (the windows only load local pictures). */
  art?: string;
}

/** How long each kind stays before it fades (owner: 10–30 s by kind; 0 = until taken away: now playing while the
 *  song plays, a running timer until it's done, the work card while work runs). */
export const KIND_TTL: Record<CardKind, number> = {
  text: 12_000,
  welcome: 20_000,
  nowPlaying: 0,
  away: 30_000,
  system: 20_000,
  timer: 0,
  answer: 20_000,
  alert: 12_000,
  activity: 15_000,
};

/** An urgent alert stays longer. */
export const URGENT_TTL = 30_000;
/** After the mouse leaves a card it stays at least this long (ms). */
export const HOVER_GRACE_MS = 4_000;
/** A countdown the main window never replaced goes this long after its end (ms). */
export const TIMER_STALE_MS = 60_000;

const str = (v: unknown, max: number) => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const LEVELS: readonly string[] = ["info", "warn", "urgent"];
const lvl = (v: unknown): CardLevel | undefined => (LEVELS.includes(v as string) ? (v as CardLevel) : undefined);
const PAGE = /^[a-z]{2,20}$/;
// "act:<id>": an awareness card's own button (aware/actions.ts runAct: "look", "do"); it runs only when pressed.
// "sp:<op>": a Spotify card's Like / Skip (spotify/runtime.ts cardAction).
const ACTION = /^(stop|dismiss|open:[a-z]{2,20}|act:[a-z]{2,12}|sp:[a-z]{2,12})$/;
const ART = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Tidies the rich parts a caller sent: a known kind, short strings, at most 6 rows, 6 meters and 3 buttons, sane
 *  numbers. Unknown actions and page names are dropped. */
export function cleanRich(p: Partial<RichParts> | null | undefined): RichParts {
  const kind = CARD_KINDS.includes(p?.kind as CardKind) ? (p!.kind as CardKind) : "text";
  const out: RichParts = { kind };
  if (!p) return out;
  const big = str(p.big, 64);
  if (big) out.big = big;
  const sub = str(p.sub, 90);
  if (sub) out.sub = sub;
  const body = str(p.body, 420);
  if (body) out.body = body;
  if (Array.isArray(p.rows)) {
    const rows = p.rows
      .map((r) => ({ text: str(r?.text, 110), ...(PAGE.test(String(r?.open ?? "")) ? { open: String(r!.open) } : {}), ...(r?.tag === "doing" || r?.tag === "waiting" ? { tag: r.tag } : {}), ...(lvl(r?.level) ? { level: lvl(r?.level) } : {}) }))
      .filter((r) => r.text)
      .slice(0, 6);
    if (rows.length) out.rows = rows;
  }
  if (Array.isArray(p.meters)) {
    const meters = p.meters
      .map((m) => ({ label: str(m?.label, 16), pct: fin(m?.pct) ? Math.max(0, Math.min(100, m.pct)) : null, value: str(m?.value, 40), ...(m?.warn ? { warn: true } : {}) }))
      .filter((m) => m.label)
      .slice(0, 6);
    if (meters.length) out.meters = meters;
  }
  if (p.progress && fin(p.progress.pos) && fin(p.progress.len) && p.progress.len > 0) out.progress = { pos: Math.max(0, Math.min(p.progress.len, p.progress.pos)), len: p.progress.len };
  if (fin(p.endsAt) && p.endsAt > 0) out.endsAt = p.endsAt;
  if (Array.isArray(p.buttons)) {
    const buttons = p.buttons.map((b) => ({ label: str(b?.label, 14), action: String(b?.action ?? "") })).filter((b) => b.label && ACTION.test(b.action)).slice(0, 3);
    if (buttons.length) out.buttons = buttons;
  }
  const l = lvl(p.level);
  if (l) out.level = l;
  const status = str(p.status, 90);
  if (status) out.status = status;
  if (typeof p.art === "string" && p.art.length < 600_000 && ART.test(p.art)) out.art = p.art;
  return out;
}

/** A card has something to show besides its title. */
export const hasContent = (r: RichParts) => !!(r.big || r.body || r.rows?.length || r.meters?.length || r.progress || r.endsAt || r.status);

/** The time a card stays when the caller didn't say (urgent alerts longer). */
export const ttlFor = (kind: CardKind, level?: CardLevel) => (kind === "alert" && level === "urgent" ? URGENT_TTL : KIND_TTL[kind]);

/** "4:05" / "1:02:09" for a countdown (seconds, rounded up so it reads 0:01 until the end). */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
