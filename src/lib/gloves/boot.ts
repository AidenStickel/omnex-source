// Smart gloves: started after start-up by camera/boot.ts (one dynamic import). Starts the runtime (idle until a
// paired glove sends frames) and puts in "calibrate my gloves".
import { startGloves } from "./runtime";
import { installGloveVoice } from "./voice";

let booted = false;
export async function bootGloves() {
  if (booted) return;
  booted = true;
  installGloveVoice();
  await startGloves();
}
