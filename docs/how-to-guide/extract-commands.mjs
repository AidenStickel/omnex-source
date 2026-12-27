// Reads every built-in voice and companion command from the live code (src/lib/voice/*) and writes
// commands.json for build.mjs. Zero tokens: it imports the same phrase tables the app uses (node strips the types).
// Run: node docs/how-to-guide/extract-commands.mjs   (build.mjs runs it first by itself)
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.resolve(here, "../../src/lib");
const imp = (f) => import(pathToFileURL(path.join(lib, f)).href);

const { ACTIONS, matchCommand } = await imp("voice/commands.ts");
const { CATALOG } = await imp("voice/catalog.ts");
await imp("voice/v3/actions3.ts");
await imp("voice/v3/teachActions.ts");
const { installCompanion } = await imp("voice/companionCommands.ts");
installCompanion({ "companion.on": "1" });
const { installCameraVoice } = await imp("voice/cameraCommands.ts");
installCameraVoice();
const { live } = await imp("companion/live.ts");
// Argus (December 27): the app loads these after start-up; here they are read as if Argus were the companion with
// live answers and a calendar on, so their examples resolve. Phrases that still need something waiting (a protocol
// to save, a draft to send, an installed game, a Home Assistant device) get no step and their own badge.
const { talkLive } = await imp("argus/talk/talkCommands.ts");
talkLive.argus = true;
const { mindFlags } = await imp("argus/mind/settings.ts");
mindFlags.live = true;
mindFlags.calendar = true;
(await imp("voice/argusMindCommands.ts")).installArgusMind();
(await imp("voice/argusControlCommands.ts")).installArgusControl();
(await imp("voice/argusHandsCommands.ts")).installArgusHands();
await imp("argus/guardian/voiceActions.ts");

const first = (t) => {
  const st = matchCommand(t);
  return st?.steps?.[0] ?? st;
};
const key = (st) => (st ? `${st.action}:${st.args?.op ?? ""}` : "none");

const catalog = CATALOG.map((e) => {
  const step = first(e.example);
  return { group: e.group, describe: e.describe, example: e.example, phrases: e.phrases, action: step?.action ?? null, op: step?.args?.op ?? null };
});
// Phrases that only count while the companion is on: with it off, the example no longer runs the same step.
live.on = false;
for (const c of catalog) if (c.action && key(first(c.example)) !== `${c.action}:${c.op ?? ""}`) c.onOnly = true;
live.on = true;

const actions = ACTIONS.map((a) => ({ id: a.id, group: a.group, describe: a.describe, examples: a.examples, risk: a.risk, pc: !!a.pc }));
fs.writeFileSync(path.join(here, "commands.json"), JSON.stringify({ catalog, actions }, null, 1));

const count = (list) => list.reduce((m, e) => ((m[e.group] = (m[e.group] ?? 0) + 1), m), {});
console.log("phrase groups:", catalog.length, count(catalog));
console.log("actions:", actions.length, count(actions));
console.log("examples that need a waiting game:", catalog.filter((e) => !e.action).map((e) => e.example));
console.log("only while the companion is on:", catalog.filter((e) => e.onOnly).map((e) => e.example));
