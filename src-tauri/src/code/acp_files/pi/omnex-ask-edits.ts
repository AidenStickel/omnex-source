// Omnex (N182): in Omnex's Ask and Plan modes, Pi asks before it writes or edits a file.
// Omnex sets OMNEX_ASK_EDITS=1 for those modes; pi-acp shows ctx.ui.confirm as a permission request,
// which Omnex turns into an Allow / Deny card on the desktop and the phone.
// Risky commands are covered by ask-first.ts (from the Omnex starter kit), which ships next to this file.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const EDIT_TOOLS = new Set(["edit", "write", "multiedit", "apply_patch"]);

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (process.env.OMNEX_ASK_EDITS !== "1") return;
    if (!EDIT_TOOLS.has(String(event.toolName).toLowerCase())) return;
    const input = event.input as Record<string, unknown>;
    const path = String(input.path ?? input.file_path ?? "a file");
    if (!ctx.hasUI) return { block: true, reason: "Omnex is in Ask mode and nobody is here to approve this edit." };
    if (!(await ctx.ui.confirm(`Edit ${path}?`, path))) return { block: true, reason: "The owner said no to this edit. Choose another way or ask." };
  });
}
