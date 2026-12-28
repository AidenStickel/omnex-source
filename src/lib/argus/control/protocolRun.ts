// Argus Control: runs a protocol's steps in order (plain code, no AI). Each step goes to one helper in `deps`, so
// the voice command, the Companion page's Run button and the game watcher share it, and the tests use fakes.
// A failed step is reported and the rest still run. "Say" lines are spoken last, after the work is done.
// Tests: tests/ui/argusControl.test.mjs.
import { colorName } from "./colors.ts";
import { describeStep, type Protocol, type ProtoStep } from "./protocols.ts";

export interface RunDeps {
  rgb: { color(hex: string, name?: string): Promise<string>; effect(name: string): Promise<string>; brightness(p: number): Promise<string>; off(): Promise<string>; on(): Promise<string> };
  /** A PC step (pc_action): open_app, open_url, window close, volume, media. */
  pc(kind: string, args: Record<string, unknown>): Promise<unknown>;
  perf(mode: "gaming" | "ai"): Promise<unknown>;
  companionMode(mode: string): Promise<unknown>;
  quiet(on: boolean): Promise<unknown>;
  dnd(on: boolean): Promise<unknown>;
  wallpaper(path: string): Promise<unknown>;
  /** A smart home step: "turn_on" + "desk lamp". */
  ha(service: string, target: string): Promise<unknown>;
  wait(ms: number): Promise<void>;
  /** A voice command step ("open downloads"): matched again and run like a spoken command (safe ones only). */
  voice?(text: string): Promise<unknown>;
}

export interface RunReport { done: string[]; failed: { step: string; why: string }[]; say: string[] }

export async function runStepOf(s: ProtoStep, d: RunDeps): Promise<void> {
  const v = s.value ?? "";
  switch (s.kind) {
    case "open_app": await d.pc("open_app", { name: v }); return;
    case "close_app": await d.pc("window", { op: "close", name: v }); return;
    case "open_url": await d.pc("open_url", { url: v }); return;
    case "rgb_color": await d.rgb.color(v, colorName(v)); return;
    case "rgb_effect": await d.rgb.effect(v); return;
    case "rgb_brightness": await d.rgb.brightness(Number(v)); return;
    case "rgb_off": await d.rgb.off(); return;
    case "rgb_on": await d.rgb.on(); return;
    case "perf_mode": await d.perf(v === "gaming" ? "gaming" : "ai"); return;
    case "volume": await d.pc("volume", { op: "set", level: v }); return;
    case "media": await d.pc("media", { op: v === "play" ? "play" : "pause" }); return;
    case "dnd": await d.dnd(v === "on"); return;
    case "quiet": await d.quiet(v === "on"); return;
    case "companion_mode": await d.companionMode(v); return;
    case "wallpaper": await d.wallpaper(v); return;
    case "ha": {
      const [svc, target] = v.split(/:(.*)/);
      await d.ha(svc, target ?? "");
      return;
    }
    case "wait": await d.wait(Math.min(30, Number(v) || 0) * 1000); return;
    case "say": return;
    case "voice":
      if (!d.voice) throw new Error("voice commands run only while voice control is on");
      await d.voice(v);
      return;
  }
}

const why = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : "it didn't work");

export async function runProtocol(p: Protocol, d: RunDeps): Promise<RunReport> {
  const r: RunReport = { done: [], failed: [], say: [] };
  for (const s of p.steps) {
    if (s.kind === "say") {
      r.say.push(s.value ?? "");
      continue;
    }
    try {
      await runStepOf(s, d);
      r.done.push(describeStep(s));
    } catch (e) {
      r.failed.push({ step: describeStep(s), why: why(e) });
    }
  }
  return r;
}

/** What Argus says after a run: the protocol's own line, plus what didn't work. */
export function reportLine(p: Protocol, r: RunReport): string {
  const said = r.say.join(" ").trim() || `${p.name} protocol engaged.`;
  if (!r.failed.length) return said;
  const f = r.failed.slice(0, 2).map((x) => `${x.step} (${x.why.replace(/\.$/, "")})`).join("; ");
  return `${said} ${r.failed.length === 1 ? "One step" : `${r.failed.length} steps`} didn't work: ${f}.`;
}
