// Pill Tabs Argus hub (Clean Slate A, docs/overhaul-looks/preview/r2-cs-a.js "argus"): the top of the Stage page.
// Left: the Live stage panel (Argus's hologram or CRT Bot, the state chips, size and the ask line) with the
// protocols as big pills under it. Right: "Calling it", "How Argus acts", then "HUD panels" (Simple) or "Tune
// everything" (Advanced). Every other setting stays in the cards below (HomeP2).
import { lazy, Suspense, type ReactNode } from "react";
import { CHARACTER_IDS, charName, charWakeNames } from "../../../lib/companion/characters";
import { HOLO_ID, HOLO_NAME, isHolo } from "../../../lib/companion/holo/id";
import type { CompanionSettings } from "../../../lib/companion/settings";
import { TALK_STEPS } from "../../../lib/companion/talk";
import { LineIco } from "../../argus/LineIco";
import { Row, Seg, Toggle, type SetFn } from "../HomeParts";
import { P2Card } from "./P2Parts";

const TalkActs = lazy(() => import("../../argus/TalkCard").then((m) => ({ default: m.TalkActs })));
const TalkHud = lazy(() => import("../../argus/TalkCard").then((m) => ({ default: m.TalkHud })));
const ProtoPills = lazy(() => import("../../argus/ProtoPills").then((m) => ({ default: m.ProtoPills })));

export const PERSONALITY: [CompanionSettings["personality"], string][] = [["buddy", "Friendly buddy"], ["calm", "Calm assistant"], ["playful", "Playful"], ["custom", "Custom"]];

/** CRT Bot's "How it acts": its personality and how much it talks. */
function CrtActs(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  return (
    <div className="agx-acts">
      <small className="muted">Personality</small>
      <Seg label="Personality" value={s.personality} onChange={(v) => set("personality", v)} options={PERSONALITY} />
      <small className="muted">Speaks up</small>
      <Seg label="How much it talks" value={s.talk} onChange={(v) => set("talk", v)} options={TALK_STEPS.map((t, i) => [i, t.label] as [number, string])} />
    </div>
  );
}

export function StageTop(props: { s: CompanionSettings; set: SetFn; stage: ReactNode; adv: boolean; openCard: (k: string) => void; tune: ReactNode; bubble: ReactNode }) {
  const { s, set, openCard } = props;
  const holo = isHolo(s.character);
  const name = s.name || charName(s.character);
  const wake = s.name || charWakeNames(s.character)[0];
  const swap = holo ? CHARACTER_IDS[0] : HOLO_ID;
  return (
    <div className="agx">
      <div className="agx-col">
        <P2Card className="agx-stage p2-stage" title="Live stage" icon={<LineIco n="eye" s={15} />} right={<button className="p2-all" onClick={() => set("character", swap)}>{holo ? `Use ${charName(CHARACTER_IDS[0])}` : `Use ${HOLO_NAME}`}</button>}>
          {props.stage}
        </P2Card>
        <Suspense fallback={null}>
          <ProtoPills onNew={() => openCard("control")} />
        </Suspense>
      </div>
      <div className="agx-col">
        <P2Card title="Calling it" icon={<LineIco n="mic" s={15} />} onAll={() => openCard("calling")}>
          <Row label="Wake word" sub={`Say “Hey ${wake}”, then talk`}><Toggle on={s.callWake} onChange={(v) => set("callWake", v)} label="Wake word" /></Row>
          <Row label="Push-to-talk" sub="The voice hotkey"><Toggle on={s.callPtt} onChange={(v) => set("callPtt", v)} label="Push-to-talk key" /></Row>
          <Row label="Always listen" sub="Mic stays on; Mic off pauses it"><Toggle on={s.alwaysListen} onChange={(v) => set("alwaysListen", v)} label="Always listen for my wake word" /></Row>
        </P2Card>
        <P2Card title={`How ${name} acts`} icon={<LineIco n="user" s={15} />} onAll={() => openCard(holo ? "argustalk" : "behavior")}>
          {holo ? <Suspense fallback={null}><TalkActs /></Suspense> : <CrtActs s={s} set={set} />}
        </P2Card>
        {props.adv ? (
          <P2Card title="Tune everything" icon={<LineIco n="sliders" s={15} />}>{props.tune}</P2Card>
        ) : holo ? (
          <P2Card title="HUD panels" icon={<LineIco n="layers" s={15} />} onAll={() => openCard("argustalk")}><Suspense fallback={null}><TalkHud /></Suspense></P2Card>
        ) : (
          <P2Card title="Speech bubble" icon={<LineIco n="layers" s={15} />} onAll={() => openCard("bubble")}>{props.bubble}</P2Card>
        )}
      </div>
    </div>
  );
}
