// Argus's full HUD by voice (owner's answer 9, 2026-12-27; zero tokens): "Argus, HUD on" / "suit up" lays the
// helmet-style overlay over every monitor; "HUD off" / "hide the HUD" (or Esc) takes it away. Works whichever
// companion is out. Put first in the phrase table so the older "hide the HUD" (clear the panels) can't take it; HUD
// off clears the panels too. Installed with Argus Control's phrases (argusControlCommands.ts); the work runs in
// src/lib/argus/hud/hudRt.ts. Tests: tests/ui/jarvisHud.test.mjs.
import { addActions, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";

const N = "[hey] [argus|hologram|companion] ";
const HUD = "(hud|heads up display|helmet view)";
/** What the recognizer hears instead of the short, unusual word "HUD" (owner, 2026-12-28: "goes with hard on or hot
 *  on"). Only as the whole request with on/off, so "head on" inside a longer sentence keeps its own meaning. */
const MISHEARD = "(hard|hot|hut|hood|heard|head|had|hug|hub|hurt|huh|whod|hud|hide|hut)";
const st = (op: "on" | "off" | "toggle"): Step => ({ action: "argus_hud", args: { op } });
const E = (describe: string, example: string, phrases: string[], to: () => Step): CatalogEntry => ({ group: "Argus Control", describe, example, phrases, to });

export const HUD_CATALOG: CatalogEntry[] = [
  E("full HUD on every monitor", "hud on",
    [`${N}${HUD} on [please]`, `${N}(show|open|bring up|pull up|turn on|activate|give me|start) [me] [the|my|your] [full] ${HUD} [please]`, `${N}full ${HUD}`, `${N}${HUD} mode [on]`, `${N}suit up`, `${N}[the] ${MISHEARD} on [please]`, `${N}turn [the] ${MISHEARD} on`],
    () => st("on")),
  E("hide the full HUD", "hud off",
    [`${N}${HUD} off [please]`, `${N}(hide|close|dismiss|turn off|deactivate|kill|lose) [the|my|your] [full] ${HUD} [please]`, `${N}${HUD} (away|down)`, `${N}[the] ${MISHEARD} off [please]`, `${N}turn [the] ${MISHEARD} off`],
    () => st("off")),
  E("show or hide the full HUD", "toggle the hud", [`${N}toggle [the|my|your] [full] ${HUD}`], () => st("toggle")),
];

let installed = false;
export function installArgusHud() {
  if (installed) return;
  installed = true;
  addActions(
    [{ id: "argus_hud", describe: "Argus's full HUD over every monitor: time, weather, system status, tasks, cards, now playing, calendar (Esc hides it).", params: [{ name: "op", type: "text", required: true, describe: "on|off|toggle" }], risk: "safe", examples: ["hud on", "hud off"], group: "Argus Control" }],
    [],
    (s) => (s.action === "argus_hud" ? (s.args.op === "off" ? "Hide the HUD" : "Show the HUD") : null),
  );
  for (const e of [...HUD_CATALOG].reverse()) if (!CATALOG.includes(e)) CATALOG.unshift(e);
  addCatalog([]); // drops the compiled phrase table so the new first entries count
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.argus_hud = async (a, ctx) => (await import("../argus/hud/hudRt")).hudVoice(String(a.op ?? "on"), ctx.speak);
    }).catch(() => {});
}
