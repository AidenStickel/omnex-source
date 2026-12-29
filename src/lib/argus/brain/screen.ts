// Argus brain part 2, Task 1: the screen reader and hands for the brain (plan 2026-12-29-argus-brain-part2.md).
// Any window's controls come from UI Automation (Rust argus_do "observe", hands_uia.rs); a click always lands on a
// control found BY NAME in that list. Only when no control has the name, and the local vision model is on, a point
// comes from a picture, and the result says so (review focus 1). Every click, typing or key press goes through Argus
// Hands (argus_hands_act: its banner, stop keys and hard limits), then the window is read again and what changed is
// reported, so the brain checks each step. Never: passwords, buying, sending, deleting, permission prompts (Hands'
// rules, hands/safety.ts, checked here first and again in Rust). Pure (Omnex is passed in). Tests: brainScreen.test.mjs.
import { center, matchElement, spokenKeys, type El, type Obs } from "../hands/plan.ts";
import { checkStep } from "../hands/safety.ts";
import type { ActReq } from "../hands/loop.ts";
import type { AbilityResult, Args } from "./abilities.ts";

export interface Point {
  found: boolean;
  x: number;
  y: number;
}

export interface ScreenDeps {
  /** The controls of the window in front, or of a window named by title or program. */
  observe: (window?: string) => Promise<Obs>;
  /** One Argus Hands step. */
  act: (a: ActReq) => Promise<string>;
  begin: (label: string) => Promise<void>;
  end: () => Promise<void>;
  /** Brings a window to the front by title or program; its title. */
  focus: (name: string) => Promise<{ title: string }>;
  /** A point for a described thing in the window in front, from the local vision model (absent = vision off). */
  find?: (what: string) => Promise<Point | null>;
  /** A spoken yes or no (pressing Enter in a chat sends). */
  confirm?: (question: string) => Promise<boolean>;
  sleep: (ms: number) => Promise<void>;
  /** Called after each step that changes something (the runtime ends the Hands banner when idle). */
  touched?: () => void;
  /** The owner's "Real-world tasks" setting: "open" = open the site only, never work in a cart or checkout. */
  realWorld?: string;
}

/** A cart, checkout or payment window (the "open the site only" setting leaves those to the owner). */
export const SHOP = /\b(cart|checkout|check out|basket|place (?:your )?order|payment|pay now)\b/i;

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const app = (o: Obs) => (o.exe.split(/[\\/]/).pop() ?? "").replace(/\.exe$/i, "");
const short = (t: string, n = 40) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Kinds a spoken role means ("box" = a text box). */
const ROLES: Record<string, string[]> = {
  button: ["button", "splitbutton"],
  box: ["edit", "combobox", "document"],
  field: ["edit", "combobox", "document"],
  edit: ["edit", "combobox", "document"],
  link: ["link", "hyperlink"],
  tab: ["tabitem", "tab"],
  menu: ["menuitem", "menu"],
  item: ["listitem", "treeitem", "dataitem", "menuitem"],
  checkbox: ["checkbox"],
  check: ["checkbox"],
};

/** The control best matching a name (and a role, when one is said and fits); null when nothing fits. */
export function findEl(obs: Obs, name: string, role?: string): El | null {
  const kinds = role ? ROLES[role.toLowerCase()] ?? [role.toLowerCase()] : null;
  const pool = kinds ? obs.elements.filter((e) => kinds.includes(e.kind)) : obs.elements;
  return matchElement(pool, name) ?? (kinds ? matchElement(obs.elements, name) : null);
}

/** The window and its controls in a few words for the brain (the tool result is cut at 1,200 characters). */
export function elementsText(obs: Obs, max = 36): string {
  if (obs.uac) return "A Windows permission prompt is in front. Only the owner can answer it.";
  const els = obs.elements.slice(0, max).map((e) => `${e.kind} "${short(e.name || "(no name)")}"${e.enabled ? "" : " (off)"}${e.password ? " (password)" : ""}`);
  const more = obs.elements.length > max ? `; and ${obs.elements.length - max} more` : "";
  return `Window "${short(obs.title, 60)}" (${app(obs)}). Controls: ${els.join("; ") || "none readable (try look_at_screen)"}${more}.`;
}

const names = (o: Obs) => new Set(o.elements.map((e) => e.name.trim()).filter(Boolean));

/** What changed between two readings of the screen, in one line. */
export function diffObs(before: Obs, after: Obs): string {
  const out: string[] = [];
  if (after.title !== before.title) out.push(`Now in "${short(after.title, 60)}" (${app(after)}).`);
  const a = names(before), b = names(after);
  const added = [...b].filter((n) => !a.has(n)).slice(0, 5);
  const gone = [...a].filter((n) => !b.has(n)).slice(0, 3);
  if (added.length) out.push(`New: ${added.map((n) => short(n, 30)).join(", ")}.`);
  if (gone.length) out.push(`Gone: ${gone.map((n) => short(n, 30)).join(", ")}.`);
  return out.join(" ") || "No visible change yet.";
}

/** Chat and mail programs, where Enter sends. */
const MESSAGING = /\b(discord|slack|teams|whatsapp|telegram|signal|messenger|outlook|thunderbird|gmail|mail|skype|zoom|chat)\b/i;
export const sendsHere = (o: Obs) => MESSAGING.test(`${o.title} ${app(o)}`);
const SUBMIT = (keys: string) => /(^|\+)(enter|return)$/.test(keys);

/** "control s", "Ctrl+S", "enter" → "ctrl+s"; null when it isn't keys. */
export function keysOf(said: string): string | null {
  const k = said.trim().toLowerCase();
  const NAMES: Record<string, string> = { control: "ctrl", windows: "win", return: "enter", esc: "escape", del: "delete" };
  if (/^[a-z0-9]+(\s*\+\s*[a-z0-9]+){1,3}$/.test(k)) return k.split("+").map((p) => NAMES[p.trim()] ?? p.trim()).join("+");
  if (/^[a-z0-9]+$/.test(k) && k.length <= 9) return NAMES[k] ?? k;
  return spokenKeys(k);
}

const OPEN_ONLY = "Real-world tasks are set to open the site only, so the cart and checkout are yours.";

/** The brain's screen abilities, run with Omnex's code (`ctx.ext` handlers by ability name). */
export function screenOps(d: ScreenDeps) {
  let open = false;
  const start = async (label: string) => {
    if (!open) await d.begin(label);
    open = true;
  };
  const stepDone = () => d.touched?.();
  const refuse = (why: string): AbilityResult => ({ ok: false, say: why });
  const focusFirst = async (a: Args) => {
    if (!s(a, "window")) return;
    await d.focus(s(a, "window"));
    await d.sleep(250);
  };
  const after = async (before: Obs, ms = 400) => {
    await d.sleep(ms);
    return diffObs(before, await d.observe().catch(() => before));
  };

  return {
    /** Ends the Hands run (the runtime calls it when the work is idle). */
    close: async () => {
      if (open) await d.end().catch(() => {});
      open = false;
    },
    screen_elements: async (a: Args): Promise<AbilityResult> => {
      const o = await d.observe(s(a, "window") || undefined);
      return { ok: !o.uac, say: elementsText(o), more: true };
    },
    focus_window: async (a: Args): Promise<AbilityResult> => {
      const w = await d.focus(s(a, "name"));
      return { ok: true, say: `"${short(w.title, 60)}" is in front.`, spoken: "It's in front." };
    },
    click_element: async (a: Args): Promise<AbilityResult> => {
      await focusFirst(a);
      const o = await d.observe();
      if (o.uac) return refuse("That's a Windows permission prompt. Only you can answer it.");
      const name = s(a, "name");
      const el = findEl(o, name, s(a, "role") || undefined);
      let at: [number, number] | null = el ? center(el) : null;
      const byVision = !el && !!d.find;
      if (!el && d.find) {
        const p = await d.find(`${name}${s(a, "role") ? ` ${s(a, "role")}` : ""}`);
        if (p?.found) at = [p.x, p.y];
      }
      if (!at) return refuse(`I can't find "${name}" in "${short(o.title, 50)}". ${elementsText(o, 14)}`);
      const v = checkStep({ op: "click", name: el?.name ?? name, kind: el?.kind }, o);
      if (v.level === "never") return refuse(v.why);
      if (d.realWorld === "open" && SHOP.test(o.title)) return refuse(OPEN_ONLY);
      await start(`click ${name}`);
      await d.act({ op: "click", x: at[0], y: at[1], double: a.double === true, right: a.right === true, el: el ?? { id: 0, name, kind: "", x: at[0], y: at[1], w: 1, h: 1, enabled: true, password: false, aid: "" } });
      stepDone();
      const what = el?.name || name;
      return { ok: true, say: `Clicked ${what}${byVision ? " (found by vision: the control has no readable name)" : ""}. ${await after(o)}`, spoken: `Clicked ${short(what, 30)}.` };
    },
    type_text: async (a: Args): Promise<AbilityResult> => {
      await focusFirst(a);
      const o = await d.observe();
      const text = String(a.text ?? "");
      const into = s(a, "into");
      const el = into ? findEl(o, into, "box") : null;
      if (into && !el) return refuse(`I can't find a box called "${into}". ${elementsText(o, 14)}`);
      const v = checkStep({ op: "type", name: el?.name ?? "", kind: el?.kind, password: el?.password, text }, o);
      if (v.level === "never") return refuse(v.why);
      if (d.realWorld === "open" && SHOP.test(o.title)) return refuse(OPEN_ONLY);
      await start(`type in ${into || app(o)}`);
      if (el) {
        const filled = await d.act({ op: "set", el, text }).then(() => true, () => false);
        if (!filled) {
          const [x, y] = center(el);
          await d.act({ op: "click", x, y, el });
          await d.act({ op: "type", text });
        }
      } else await d.act({ op: "type", text });
      stepDone();
      let said = `Typed it${el ? ` into ${el.name || "the box"}` : ""}.`;
      if (a.enter === true) {
        const r = await pressKeys("enter", o);
        if (!r.ok) return { ok: true, say: `${said} ${r.say}` };
        said += " Pressed Enter.";
      }
      return { ok: true, say: `${said} ${await after(o, 300)}`, spoken: said };
    },
    press_keys: async (a: Args): Promise<AbilityResult> => {
      const o = await d.observe();
      return pressKeys(s(a, "keys"), o);
    },
    scroll_screen: async (a: Args): Promise<AbilityResult> => {
      const o = await d.observe();
      const n = Math.max(1, Math.min(20, Number(a.amount) || 5));
      await start("scroll");
      await d.act({ op: "scroll", lines: s(a, "direction") === "up" ? n : -n });
      stepDone();
      return { ok: true, say: `Scrolled ${s(a, "direction") || "down"}. ${await after(o, 250)}`, spoken: "Scrolled." };
    },
  };

  async function pressKeys(said: string, o: Obs): Promise<AbilityResult> {
    const keys = keysOf(said);
    if (!keys) return refuse(`"${said}" isn't a key or shortcut I know.`);
    const v = checkStep({ op: "keys", keys }, o);
    if (v.level === "never") return refuse(v.why);
    if (SUBMIT(keys) && sendsHere(o)) {
      const yes = d.confirm ? await d.confirm(`Pressing Enter in ${app(o) || "this app"} sends it. Shall I?`) : false;
      if (!yes) return refuse("Not sent: pressing Enter there would send it, and that needs your yes.");
    }
    await start(`press ${keys}`);
    await d.act({ op: "keys", keys });
    stepDone();
    return { ok: true, say: `Pressed ${keys}. ${await after(o, 300)}`, spoken: `Pressed ${keys}.` };
  }
}

export type ScreenOps = ReturnType<typeof screenOps>;
