// Camera Part 4: reads one hand: its sign and its finger count, from the hand-shape numbers (handFeat.ts) by
// nearest match (knn.ts) over the built-in examples (seeds.ts) plus your own, and, when the hand-sign model runs,
// its answer mixed in. The auto-improver swaps in a new brain after it learns (setBrain). Part 4b: your own small
// network (mlp.ts) runs next to the nearest match where the picker (picker.ts) found it reads better. Pure:
// tests/ui/cameraKnn.test.mjs, tests/ui/cameraSmart.test.mjs.
import { features } from "./handFeat.ts";
import { DEFAULT_KNN, Knn, type Ex, type KnnParams } from "./knn.ts";
import { countSeeds, signSeeds } from "./seeds.ts";
import { predictMlp, type Mlp } from "./mlp.ts";
import { combine, type Pick } from "./picker.ts";
import type { P3 } from "./euro.ts";

/** Part 4b: your network for a part and who owns which class. */
export interface SmartPart {
  mlp: Mlp;
  pick: Pick;
}

export interface HandRead {
  sign: string;
  conf: number;
  /** Small = a hard case (two signs nearly tied). */
  margin: number;
  count: number;
  countConf: number;
  f: number[];
  /** Part 4b: what each reader said alone (agreement auto-labels need them). */
  alt?: { knn: string; net: string | null };
}

export interface BrainParams {
  signs: KnnParams;
  counts: KnnParams;
  /** How much the hand-sign model's answer counts against the nearest match (0..1). */
  gestureW: number;
}

export const DEFAULT_BRAIN: BrainParams = { signs: DEFAULT_KNN, counts: { ...DEFAULT_KNN, reject: 0.5, k: 5 }, gestureW: 0.4 };

/** MediaPipe's gesture model labels as signs. */
export const MODEL_SIGN: Record<string, string> = { Closed_Fist: "fist", Open_Palm: "palm", Pointing_Up: "point", Thumb_Down: "thumbsDown", Thumb_Up: "thumbsUp", Victory: "peace", ILoveYou: "rockOn" };
/** Finger counts the model's labels imply. */
const MODEL_COUNT: Record<string, number> = { Closed_Fist: 0, Open_Palm: 5, Pointing_Up: 1, Victory: 2 };

export class Brain {
  p: BrainParams;
  sign: Knn;
  count: Knn;
  /** Your own examples in it (signs, counts). */
  mine: { signs: number; counts: number };
  /** Part 4b: your networks (none until the self-improve loop keeps one). */
  smart: { signs: SmartPart | null; counts: SmartPart | null } = { signs: null, counts: null };

  constructor(user: { signs: Ex[]; counts: Ex[] } = { signs: [], counts: [] }, p: BrainParams = DEFAULT_BRAIN) {
    this.p = p;
    // Your own examples count extra, except ones shared from another setup (u: false, calibration limits fix 5).
    const us = user.signs.map((e) => ({ ...e, u: e.u ?? true }));
    const uc = user.counts.map((e) => ({ ...e, u: e.u ?? true }));
    this.sign = new Knn([...signSeeds(), ...us], p.signs);
    this.count = new Knn([...countSeeds(), ...uc], p.counts);
    this.mine = { signs: us.filter((e) => e.u).length, counts: uc.filter((e) => e.u).length };
  }

  /** One hand's sign and count from its shape numbers (and the model's answer, if any). */
  readFeatures(f: number[], gesture?: { name: string; score: number } | null): HandRead {
    const k = this.sign.classify(f);
    const ns = this.smart.signs ? predictMlp(this.smart.signs.mlp, f) : null;
    const s = this.smart.signs && ns ? combine(k, ns, this.smart.signs.pick) : k;
    const kc = this.count.classify(f);
    const c = this.smart.counts ? combine(kc, predictMlp(this.smart.counts.mlp, f), this.smart.counts.pick) : kc;
    let sign = s.label;
    let conf = s.conf;
    let margin = s.margin;
    let count = c.label === "other" ? 0 : Number(c.label);
    let countConf = c.conf;
    const g = gesture && gesture.score >= 0.5 ? gesture : null;
    const gw = this.p.gestureW;
    if (g && MODEL_SIGN[g.name]) {
      const m = MODEL_SIGN[g.name];
      if (m === sign) conf = Math.min(1, conf * (1 - gw) + g.score * gw + gw * 0.5);
      else if (g.score * gw > conf * (1 - gw)) {
        sign = m;
        margin = g.score * gw - conf * (1 - gw);
        conf = g.score * gw;
      }
      const mc = MODEL_COUNT[g.name];
      if (mc !== undefined && mc !== count && g.score * gw > countConf * (1 - gw)) {
        count = mc;
        countConf = g.score * gw;
      }
    }
    return { sign, conf, margin, count, countConf, f, alt: { knn: k.label, net: ns?.label ?? null } };
  }

  read(h: P3[], world?: P3[] | null, gesture?: { name: string; score: number } | null, aspect?: number): HandRead {
    return this.readFeatures(features(h, world, aspect), gesture);
  }
}

let brain: Brain | null = null;
let version = 0;
/** The brain in use (built-in examples only until the auto-improver loads yours). */
export function currentBrain(): Brain {
  return (brain ??= new Brain());
}
export function setBrain(b: Brain | null) {
  brain = b;
  version++;
}
/** Changes whenever the brain is swapped (caches of hand readings check it). */
export const brainVersion = () => version;
