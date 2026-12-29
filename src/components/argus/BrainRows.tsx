// Companion → Argus: talk → "Understand, then act" (JARVIS brain part 1, Task 6): the brain's settings with the
// owner's defaults (argus/brain/settings.ts), the kept memories and a way to forget them. Lazy (loaded with the card).
// Tests: tests/ui/brainSettings.test.mjs.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { BRAIN_KEYS, decodeBrain, encodeBrain, type BrainSettings } from "../../lib/argus/brain/settings";
import { MEMORY_KEY, parseMemories } from "../../lib/argus/brain/memory";
import { VISION_MODEL_KEY } from "../../lib/argus/brain/vision";
import { Row, Toggle } from "../companion/HomeParts";
import { Sel } from "../companion/p2/P2Parts";

export function BrainRows() {
  const [raw, setRaw] = useState<Record<string, string>>({});
  useEffect(() => void api.settingsAll().then(setRaw).catch(() => {}), []);
  const s = decodeBrain(raw);
  const set = <K extends keyof BrainSettings>(k: K, v: BrainSettings[K]) => {
    const value = encodeBrain(k, v);
    setRaw((r) => ({ ...r, [BRAIN_KEYS[k]]: value }));
    void api.settingsSet(BRAIN_KEYS[k], value).catch(() => {});
  };
  const setText = (key: string, value: string) => {
    setRaw((r) => ({ ...r, [key]: value }));
    void api.settingsSet(key, value).catch(() => {});
  };
  const mems = parseMemories(raw[MEMORY_KEY]);
  const forgetAll = () => {
    setRaw((r) => ({ ...r, [MEMORY_KEY]: "[]" }));
    void api.settingsSet(MEMORY_KEY, "[]").catch(() => {});
  };
  return (
    <>
      <h4>Understand, then act</h4>
      <Row label="Understand anything" sub="Argus works out what you mean and does it with his abilities, no command list. Off: the older commands only."><Toggle on={s.on} onChange={(v) => set("on", v)} label="Understand, then act" /></Row>
      {s.on && <>
        <Row label="Instant shortcuts" sub="A sentence Omnex already knows exactly runs at once, without thinking"><Toggle on={s.shortcuts} onChange={(v) => set("shortcuts", v)} label="Instant shortcuts" /></Row>
        <Row label="Cloud help" sub="When the AI on this PC can't manage"><Sel label="Cloud help" value={s.cloud} onChange={(v) => set("cloud", v)} options={[["never", "Never"], ["ask", "Ask each time"], ["auto", "Automatic"]]} /></Row>
        <Row label="Real-world tasks" sub="Orders and shopping, like “order me a pizza”"><Sel label="Real-world tasks" value={s.realWorld} onChange={(v) => set("realWorld", v)} options={[["open", "Open the site"], ["checkout", "Up to checkout"], ["all", "All the way, with a yes"]]} /></Row>
        <Row label="Show the steps" sub="Multi-step work: live steps on a HUD panel, or also said out loud"><Sel label="Show the steps" value={s.narrate} onChange={(v) => set("narrate", v)} options={[["panel", "On a panel"], ["voice", "Panel and voice"]]} /></Row>
        <Row label="Use my screen" sub="For anything without an ability: read windows, click, type and press keys (never buys, sends or deletes by itself). Esc or “stop” stops it"><Toggle on={s.screen} onChange={(v) => set("screen", v)} label="Use my screen" /></Row>
        {s.screen && <Row label="Most steps" sub="For one request on screen or a website (read, click, read again). The Stop button on the steps panel, Esc or “stop” end it"><Sel label="Most steps" value={String(s.steps)} onChange={(v) => set("steps", Number(v))} options={[["12", "12"], ["16", "16"], ["24", "24"], ["30", "30"]]} /></Row>}
        <Row label="Notice my screen" sub="Every few seconds, the window in front and its top buttons, plus your clipboard's text, so “this” and “that” make sense. Local only, nothing saved; skipped in full-screen games"><Toggle on={s.glance} onChange={(v) => set("glance", v)} label="Notice my screen" /></Row>
        <Row label="See my screen" sub="When names aren't enough, look with the vision model on this PC (qwen2.5vl:3b). Never during a full-screen game; nothing saved"><Toggle on={s.vision} onChange={(v) => set("vision", v)} label="See my screen" /></Row>
        {s.vision && <Row label="Vision model" sub="Ollama name; it loads only when needed and runs on the processor when the graphics card is full"><input className="input cp-in p2-sel" value={raw[VISION_MODEL_KEY] ?? "qwen2.5vl:3b"} onChange={(e) => setText(VISION_MODEL_KEY, e.target.value)} aria-label="Vision model" /></Row>}
        <Row label="Learn about me" sub="Keep useful facts you mention (likes, people, projects), on this PC"><Toggle on={s.learn} onChange={(v) => set("learn", v)} label="Learn about me" /></Row>
        <Row label="Memories" sub={mems.length ? `${mems.length} kept. Say “forget that” to drop the newest.` : "None yet"}>
          <button className="btn btn-sm btn-ghost" disabled={!mems.length} onClick={forgetAll}>Forget all</button>
        </Row>
        <Row label="Offline Wikipedia" sub="The .zim archive Argus reads for facts"><input className="input cp-in p2-sel" value={raw[BRAIN_KEYS.zim] ?? s.zim} onChange={(e) => setText(BRAIN_KEYS.zim, e.target.value)} aria-label="Offline Wikipedia archive" /></Row>
        <Row label="My folders" sub="“Search my stuff” also reads these; ; between them. Documents = your Documents folder"><input className="input cp-in p2-sel" value={raw[BRAIN_KEYS.folders] ?? s.folders.join(";")} onChange={(e) => setText(BRAIN_KEYS.folders, e.target.value)} aria-label="Folders to search" /></Row>
      </>}
    </>
  );
}
