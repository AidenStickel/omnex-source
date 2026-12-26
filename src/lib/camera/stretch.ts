// Camera Part 3: a 1-minute guided stretch break. CRT Bot leads each step and checks the ones the camera can see
// (arms up, looking left and right, a big stretch); a step he can't see just runs on a timer. Stops on Force camera
// off. Pose uses are only on when the owner turns them on.
import { camId, onCam } from "./camEvents";
import { botAnim, botLine } from "./botKit";
import { FORCE_OFF_EVENT } from "./stream";
import type { CameraPlus } from "./plus";
import { tune, tuneLine, type TuneKey } from "../companion/tune.ts";

// Each step's line and time live in Tune everything (tune/camera3.ts).
const STEPS: { say: TuneKey; want?: string[]; ms: TuneKey }[] = [
  { say: "cam.stretch.say1", want: ["pose:armsUp", "pose:stretch"], ms: "cam.stretch.ms1" },
  { say: "cam.stretch.say2", want: ["head:lookLeft"], ms: "cam.stretch.ms2" },
  { say: "cam.stretch.say3", want: ["head:lookRight"], ms: "cam.stretch.ms3" },
  { say: "cam.stretch.say4", ms: "cam.stretch.ms4" },
  { say: "cam.stretch.say5", want: ["pose:stretch", "pose:armsUp"], ms: "cam.stretch.ms5" },
];

let running = false;

export async function runStretch(plus: CameraPlus) {
  if (running) return;
  running = true;
  let stop = false;
  const off = () => (stop = true);
  window.addEventListener(FORCE_OFF_EVENT, off);
  const mode = plus.speak === "never" ? "bubble" : plus.speak === "bubble" ? "bubble" : "voice";
  try {
    for (const st of STEPS) {
      if (stop) return;
      botAnim("stretchlead", "waving");
      await botLine(tuneLine(st.say), mode);
      const ms = tune(st.ms) as number;
      const seen = await new Promise<boolean>((done) => {
        if (!st.want) return void window.setTimeout(() => done(false), ms);
        const un = onCam((e) => {
          if (st.want?.includes(camId(e))) {
            un();
            window.clearTimeout(t);
            done(true);
          }
        });
        const t = window.setTimeout(() => (un(), done(false)), ms);
      });
      if (seen) await botLine(tuneLine("cam.stretch.nice"), "bubble");
    }
    if (!stop) {
      botAnim("happy", "happy");
      await botLine(tuneLine("cam.stretch.done"), mode);
    }
  } finally {
    window.removeEventListener(FORCE_OFF_EVENT, off);
    running = false;
  }
}
