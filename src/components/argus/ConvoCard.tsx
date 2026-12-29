// Companion page: the Conversation settings (owner's 20 answers, 2026-12-27). Shown inside "Argus: talk" and, for
// CRT Bot, as its own "Conversation" card; they also shape plain Omnex voice control. Small talk, chat with the
// local brain, asking back, wit, several asks in one sentence, knowledge, form of address, signature touches, mood
// and ratings. Loaded with the page (lazy).
import { emit, listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { COMPANION_SETTINGS_EVENT } from "../../lib/companion/settings";
import { decodeTalk, encodeTalk, talkKey, type TalkSettings } from "../../lib/argus/talk/settings";
import { Options, Row, Toggle } from "../companion/HomeParts";
import { Sel } from "../companion/p2/P2Parts";

function useConvo() {
  const [raw, setRaw] = useState<Record<string, string>>({});
  const load = useCallback(() => void api.settingsAll().then(setRaw).catch(() => {}), []);
  useEffect(() => {
    load();
    const un = listen(COMPANION_SETTINGS_EVENT, load);
    return () => void un.then((f) => f());
  }, [load]);
  const s = decodeTalk(raw);
  const set = <K extends keyof TalkSettings>(k: K, v: TalkSettings[K]) => {
    setRaw((r) => ({ ...r, [talkKey(k)]: encodeTalk(v) }));
    void api.settingsSet(talkKey(k), encodeTalk(v)).then(() => emit(COMPANION_SETTINGS_EVENT, {})).catch(() => {});
  };
  return { s, set };
}

const ASK: [TalkSettings["askBack"], string, string][] = [["sometimes", "Sometimes asks back", "Now and then, one short question"], ["often", "Keeps the conversation going", "Often ends with a question"], ["never", "Only answers", "No questions back"]];
const WIT: [TalkSettings["wit"], string, string][] = [["lots", "Lots of wit (default)", "Dry, film-style butler lines: \u201cAs you wish, sir.\u201d Calm, never mean; serious at work"], ["light", "Light wit", "Dry humor now and then; serious at work"], ["neutral", "Neutral", "No jokes"]];
const MULTI: [TalkSettings["multi"], string, string][] = [["all", "Do them all, one confirm", "“Lights blue, Spotify open, reminder set.”"], ["each", "Ask before each one", ""], ["first", "Only the first one", ""]];
const KNOW: [TalkSettings["knowledge"], string, string][] = [["offline", "Local AI and offline Wikipedia", "No internet (default); say \u201clook it up online\u201d to search the web once"], ["web", "Look it up online", "A quick web search when needed"]];
const ADDR: [TalkSettings["address"], string][] = [["sir", "Sir"], ["name", "My first name"], ["none", "Nothing"]];

export function ConvoShort() {
  const { s, set } = useConvo();
  return (
    <>
      <Row label="Small talk" sub="“Thank you” → “You're welcome”"><Toggle on={s.smallTalk} onChange={(v) => set("smallTalk", v)} label="Instant small-talk replies" /></Row>
      <Row label="Real conversation" sub="The local AI answers anything else"><Toggle on={s.chat} onChange={(v) => set("chat", v)} label="Chat with the local AI" /></Row>
      <Row label="Wit"><Sel label="Wit" value={s.wit} onChange={(v) => set("wit", v)} options={WIT.map(([v, t]) => [v, t])} /></Row>
    </>
  );
}

export function ConvoFull(props: { argus?: boolean }) {
  const { s, set } = useConvo();
  return (
    <>
      <h4>Conversation</h4>
      <Row label="Small talk" sub="Thanks, hello, how are you, good night: instant replies, no AI needed"><Toggle on={s.smallTalk} onChange={(v) => set("smallTalk", v)} label="Instant small-talk replies" /></Row>
      <Row label="Real conversation" sub="Anything that isn't a command goes to the local AI: quick model for chat, strong model for hard questions"><Toggle on={s.chat} onChange={(v) => set("chat", v)} label="Chat with the local AI" /></Row>
      <Row label="Understand any wording" sub="“Make it brighter in here” → brighten the lights: the quick local AI maps new wordings to commands; used twice, a wording becomes instant"><Toggle on={s.understand} onChange={(v) => set("understand", v)} label="Understand any wording" /></Row>
      {s.understand && <Row label="Ask the smart model when unsure" sub="Much slower (10–30 s on a PC where both models don't fit in video memory); only when the quick model isn't sure"><Toggle on={s.understandSmart} onChange={(v) => set("understandSmart", v)} label="Ask the smart model when unsure" /></Row>}
      <h4>Asking back</h4>
      <Options label="Asking back" value={s.askBack} onChange={(v) => set("askBack", v)} options={ASK} />
      <h4>Wit and opinions</h4>
      <Options label="Wit" value={s.wit} onChange={(v) => set("wit", v)} options={WIT} />
      <h4>Knowledge questions</h4>
      <Options label="Knowledge questions" value={s.knowledge} onChange={(v) => set("knowledge", v)} options={KNOW} />
      <h4>Several asks in one sentence</h4>
      <Options label="Several asks" value={s.multi} onChange={(v) => set("multi", v)} options={MULTI} />
      {props.argus !== false && <>
        <h4>What it calls you</h4>
        <Row label="Calls you" sub="Or say “call me …” / “don't call me sir”"><Sel label="What Argus calls you" value={s.address} onChange={(v) => set("address", v)} options={ADDR} /></Row>
        {s.address === "name" && <Row label="Your name"><input className="input cp-in p2-sel" value={s.callName} onChange={(e) => set("callName", e.target.value.slice(0, 30))} placeholder="The companion's name for you" aria-label="Your name" /></Row>}
        <Row label="Signature touches" sub="Time-of-day greeting, status quips, “Consider it done.”, “Good night, sir.”"><Toggle on={s.signature} onChange={(v) => set("signature", v)} label="Signature touches" /></Row>
      </>}
      <Row label="Notices your mood" sub="From your words and the camera; gentle, never nags, follows “Speaks up”"><Toggle on={s.mood} onChange={(v) => set("mood", v)} label="Notice my mood" /></Row>
      <Row label="Rate replies" sub="Say “good answer” or “bad answer”, or thumbs up / down to the camera; it tunes itself overnight"><Toggle on={s.rateReplies} onChange={(v) => set("rateReplies", v)} label="Rate replies" /></Row>
    </>
  );
}
