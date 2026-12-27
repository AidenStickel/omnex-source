// Argus Talk in the companion window (its own lazy chunk, loaded by holoDrive.ts when Argus is the character): the
// HUD panels' store (HudPanels.tsx draws them) and the monitors setting (owner's answer 18): stay where put
// (default), follow attention (head direction from the camera, else the window in front) or home-and-visit.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { CAMERA_SEE_EVENT, type CameraSee } from "../lib/camera/events";
import { COMPANION_SETTINGS_EVENT } from "../lib/companion/settings";
import { cleanPanel, HudStore, HUD_EVENT, MAX_PANELS, PANEL_W, panelSide, type Panel } from "../lib/argus/talk/hud";
import { attentionScreen, Follower, sameSpot, screenOf, visitPlan, yawScreen, type Pt, type Scr } from "../lib/argus/talk/monitors";
import { decodeTalk, encodeTalk, talkKey, type TalkSettings } from "../lib/argus/talk/settings";
import type { CompanionRuntime } from "./runtime";

interface Win { x: number; y: number; w: number; h: number; focused: boolean }

/** Room each side of the ring for panels (px). */
export const PANEL_ROOM = PANEL_W + 14;

export class ArgusTalkWin {
  readonly hud = new HudStore();
  s: TalkSettings = decodeTalk({});
  /** Gliding to another monitor: its area (the ring isn't kept on the old one meanwhile). */
  travel: Scr | null = null;
  private screens: Scr[] = [];
  private active = -1;
  private yaw: number | null = null;
  private yawAt = 0;
  private follower = new Follower();
  private visit: { from: Pt; fromScr: number; backAt: number } | null = null;
  private un: Promise<UnlistenFn>[] = [];
  private timers: number[] = [];
  private lastPoll = 0;

  constructor(private rt: CompanionRuntime) {}

  start() {
    void this.load();
    this.un = [
      listen<{ panel?: Panel; hide?: string }>(HUD_EVENT, (e) => this.onHud(e.payload)),
      listen(COMPANION_SETTINGS_EVENT, () => void this.load()),
      listen<CameraSee>(CAMERA_SEE_EVENT, (e) => {
        const y = e.payload?.yaw;
        this.yaw = typeof y === "number" && e.payload?.look ? y : null;
        this.yawAt = Date.now();
      }),
    ];
    this.timers.push(window.setInterval(() => this.tick(), 500));
  }

  stop() {
    this.un.forEach((u) => void u.then((f) => f()));
    this.timers.forEach((t) => window.clearInterval(t));
    this.un = [];
    this.timers = [];
  }

  private async load() {
    this.s = decodeTalk(await api.settingsAll().catch(() => ({})));
    if (this.s.monitors !== "follow") this.follower = new Follower();
    if (!this.s.panels && this.hud.list.length) (this.hud.list = []), this.changed();
  }

  private save(k: keyof TalkSettings, v: TalkSettings[keyof TalkSettings]) {
    void api.settingsSet(talkKey(k), encodeTalk(v)).catch(() => {});
  }

  private onHud(p: { panel?: Panel; hide?: string } | null) {
    if (!p) return;
    if (p.hide === "*") this.hud.list = [];
    else if (p.hide) this.hud.hide(p.hide);
    const c = cleanPanel(p.panel);
    if (c && this.s.panels) {
      this.hud.show(c, Date.now());
      if (this.s.monitors === "home") this.startVisit(c.ttlMs);
    }
    this.changed();
  }

  private changed() {
    this.rt.onView(this.rt.view);
  }

  /** Extra window width each side while panels show. */
  room = () => (this.hud.list.length ? PANEL_ROOM : 0);
  /** Which side of the ring the panels go. */
  side = () => panelSide(this.rt.roam.x, this.rt.area, this.rt.dims().size);
  max = MAX_PANELS;

  hidePanel(id: string) {
    this.hud.hide(id);
    this.changed();
  }

  /** Each frame (holoDrive): arrived on the other monitor → that's its area now. */
  frame() {
    if (this.travel && !this.rt.roam.target) {
      this.rt.area = { ...this.travel };
      this.travel = null;
    }
  }

  private here = () => screenOf(this.screens, { x: this.rt.roam.x, y: this.rt.roam.y });

  private goTo(i: number, spot?: Pt) {
    const here = this.here();
    const to = this.screens[i];
    if (!to || this.rt.drag) return;
    const from = this.screens[here] ?? this.rt.area;
    this.rt.roam.target = spot ?? sameSpot(from, to, { x: this.rt.roam.x, y: this.rt.roam.y }, this.rt.dims().size);
    this.travel = to;
  }

  private tick() {
    const now = Date.now();
    if (this.hud.prune(now)) this.changed();
    const mode = this.s.monitors;
    if (mode === "stay") return;
    if (now - this.lastPoll > 1000) {
      this.lastPoll = now;
      void this.poll();
    }
    if (this.travel || this.rt.drag || !this.screens.length) return;
    const here = this.here();
    if (mode === "home") {
      if (this.s.homeScreen < 0 && here >= 0) (this.s.homeScreen = here), this.save("homeScreen", here);
      const v = this.visit;
      if (v && now >= v.backAt && !this.hud.list.length) {
        this.visit = null;
        if (here !== v.fromScr) this.goTo(v.fromScr, v.from);
      }
      return;
    }
    const cam = this.screens.findIndex((s) => s.left <= 0 && 0 < s.right && s.top <= 0 && 0 < s.bottom);
    const look = now - this.yawAt < 2000 ? yawScreen(this.screens, this.yaw, cam < 0 ? 0 : cam) : -1;
    const go = this.follower.step(now, here, attentionScreen({ look, active: this.active }));
    if (go >= 0) this.goTo(go);
  }

  /** Home mode: something to show while the owner works on another monitor → visit, then go home. */
  private startVisit(ttl: number) {
    const home = this.s.homeScreen;
    const here = this.here();
    const plan = visitPlan(home, this.active, Date.now(), ttl > 0 ? ttl : 15000);
    if (!plan || here !== home || this.visit) {
      if (this.visit && plan) this.visit.backAt = Math.max(this.visit.backAt, plan.backAt);
      return;
    }
    this.visit = { from: { x: this.rt.roam.x, y: this.rt.roam.y }, fromScr: here, backAt: plan.backAt };
    this.goTo(plan.go);
  }

  private async poll() {
    if (!this.screens.length || Math.random() < 0.1) this.screens = await invoke<Scr[]>("companion_screens").catch(() => invoke<Scr[]>("companion_monitors")).catch(() => this.screens);
    const wins = await invoke<Win[]>("companion_desk_wins").catch(() => [] as Win[]);
    const f = wins.find((w) => w.focused);
    this.active = f ? screenOf(this.screens, { x: f.x + f.w / 2, y: f.y + Math.min(f.h / 2, 40) }) : -1;
  }
}
