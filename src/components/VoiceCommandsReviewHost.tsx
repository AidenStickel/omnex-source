// Listens for "update voice commands" and opens the review window. Mounted once in App; the window itself
// loads only when it opens (it is not part of the start-up files).
import { lazy, Suspense, useEffect, useState } from "react";
import { VOICE_UPDATE_COMMANDS } from "../lib/voice/learned";

const VoiceCommandsReview = lazy(() => import("./VoiceCommandsReview").then((m) => ({ default: m.VoiceCommandsReview })));

export function VoiceCommandsReviewHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(VOICE_UPDATE_COMMANDS, on);
    return () => window.removeEventListener(VOICE_UPDATE_COMMANDS, on);
  }, []);
  return open ? (
    <Suspense fallback={null}>
      <VoiceCommandsReview onClose={() => setOpen(false)} />
    </Suspense>
  ) : null;
}
