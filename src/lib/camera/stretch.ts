// Camera Part 3: a 1-minute guided stretch break. CRT Bot leads each step and checks the ones the camera can see
// (arms up, looking left and right, a big stretch); a step he can't see just runs on a timer. Stops on Force camera
// off. Pose uses are only on when the owner turns them on.
import { camId, onCam } from "./camEvents";
import { botAnim, botLine } from "./botKit";
import { FORCE_OFF_EVENT } from "./stream";
import type { CameraPlus } from "./plus";

const STEPS: { say: string; want?: string[]; ms: number }[] = [
  { say: "Stretch break! Reach both arms up high.", want: ["pose:armsUp", "pose:stretch"], ms: 15000 },
  { say: "Look over your left shoulder.", want: ["head:lookLeft"], ms: 10000 },
  { say: "And now your right.", want: ["head:lookRight"], ms: 10000 },
  { say: "Roll your shoulders back a few times.", ms: 9000 },
  { say: "Last one: a big stretch, arms wide.", want: ["pose:stretch", "pose:armsUp"], ms: 15000 },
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
      await botLine(st.say, mode);
      const seen = await new Promise<boolean>((done) => {
        if (!st.want) return void window.setTimeout(() => done(false), st.ms);
        const un = onCam((e) => {
          if (st.want?.includes(camId(e))) {
            un();
            window.clearTimeout(t);
            done(true);
          }
        });
        const t = window.setTimeout(() => (un(), done(false)), st.ms);
      });
      if (seen) await botLine("Nice!", "bubble");
    }
    if (!stop) {
      botAnim("happy", "happy");
      await botLine("All done. Feel better?", mode);
    }
  } finally {
    window.removeEventListener(FORCE_OFF_EVENT, off);
    running = false;
  }
}
