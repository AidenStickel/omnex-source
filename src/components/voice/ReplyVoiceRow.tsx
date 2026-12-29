// Fast Brain step 1, Task 5: the reply voice switch on the Voice page (Speaking). The default keeps Argus's cloned
// voice; the owner decides. Tests: tests/ui/replyVoiceScreen.test.mjs.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { parseReplyVoice, REPLY_VOICE_KEY, setReplyVoice, type ReplyVoice } from "../../lib/voice/v3/replyVoice";

const CHOICES: { id: ReplyVoice; label: string; hint: string }[] = [
  { id: "clone", label: "Cloned voice for everything", hint: "Argus's own voice. It makes speech at about 0.6× real time, so a long answer starts after a short wait." },
  { id: "auto", label: "Auto", hint: "The cloned voice for short set replies (made ahead, instant) and the fast voice for answers written on the spot." },
  { id: "fast", label: "Fast voice for everything", hint: "Kokoro on this PC: speech starts in about 0.1 s, but it isn't Argus's cloned voice." },
];

export function ReplyVoiceRow() {
  const [v, setV] = useState<ReplyVoice>("clone");
  useEffect(() => void api.settingsAll().then((r) => setV(parseReplyVoice(r[REPLY_VOICE_KEY]))).catch(() => {}), []);
  const pick = (id: ReplyVoice) => {
    setV(id);
    setReplyVoice(id);
    void api.settingsSet(REPLY_VOICE_KEY, id).catch(() => {});
  };
  return (
    <fieldset className="vp-stack" aria-label="Reply voice" style={{ border: 0, padding: 0, margin: 0 }}>
      <span>Reply voice <span className="muted small">· speed versus Argus's own voice (see “Time to first word” on Analytics)</span></span>
      {CHOICES.map((c) => (
        <label key={c.id} className="row toggle">
          <input type="radio" name="reply-voice" checked={v === c.id} onChange={() => pick(c.id)} />
          <span>{c.label} <span className="muted small">· {c.hint}</span></span>
        </label>
      ))}
    </fieldset>
  );
}
