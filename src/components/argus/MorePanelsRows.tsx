// Companion → Argus: talk → HUD panels: an on/off for each of the more panels (morePanels.ts), all on by default, and
// a button to try them. Lazy (loaded with the card). Tests: tests/ui/morePanelsScreen.test.mjs.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { encodeOff, MORE_IDS, MORE_TITLES, parseOff, PANELS_OFF_KEY, type MoreId } from "../../lib/argus/talk/morePanels";
import { Row, Toggle } from "../companion/HomeParts";

const SUB: Record<MoreId, string> = {
  reminders: "Next reminders and running timers",
  messages: "Inbox, the worker's reports, finished downloads",
  omnex: "The latest Omnex changes",
  pc: "Temperatures, top apps, memory, uptime; pops up when something is too full or hot",
  music: "What's playing, art and lyrics; pops up when the song changes",
  camera: "A live thumbnail while the camera is on",
  answers: "Key facts and lists beside his answers",
};

export function MorePanelsRows() {
  const [off, setOff] = useState<Set<MoreId>>(new Set());
  useEffect(() => void api.settingsAll().then((r) => setOff(parseOff(r[PANELS_OFF_KEY]))).catch(() => {}), []);
  const flip = (id: MoreId, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(id);
    else next.add(id);
    setOff(next);
    void api.settingsSet(PANELS_OFF_KEY, encodeOff(next)).catch(() => {});
  };
  return (
    <>
      {MORE_IDS.map((id) => (
        <Row key={id} label={MORE_TITLES[id]} sub={SUB[id]}>
          <Toggle on={!off.has(id)} onChange={(v) => flip(id, v)} label={`${MORE_TITLES[id]} panel`} />
        </Row>
      ))}
      <Row label="Try the new panels" sub="Or say “show PC details”, “show my reminders”, “show messages”">
        <button className="btn btn-sm" onClick={() => void import("../../lib/argus/talk/morePanelsRun").then((m) => m.showMany(["reminders", "messages", "omnex", "pc", "music", "camera"]))}>Show them</button>
      </Row>
    </>
  );
}
