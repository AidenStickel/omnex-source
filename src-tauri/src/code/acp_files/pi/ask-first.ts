// Asks before risky commands and blocks edits to private files. Pi itself does not ask.
// This is a seat belt, not a wall: it reads the command text and cannot catch every trick.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const RISKY: [RegExp, string][] = [
  [/\b(rm|del|erase|rmdir|rd|Remove-Item|ri|shred|format|diskpart)\b/i, "deletes files"],
  [/\bgit\s+(push|reset\s+--hard|clean|checkout\s+--|restore|branch\s+-D)\b/i, "changes Git history or drops work"],
  [/\b(curl|wget|irm|iwr|Invoke-WebRequest|Invoke-RestMethod|scp|ssh)\b/i, "uses the internet"],
  [/\b(npm|pnpm|yarn)\s+(publish|i|install|add)\b|\b(pip|cargo|winget|choco)\s+install\b|\bnpx\b/i, "installs or runs new software"],
  [/\b(schtasks|reg\s+(add|delete)|Set-ExecutionPolicy|setx|sc\s+(create|delete)|Start-Process)\b/i, "changes Windows"],
];
const PRIVATE = /(^|[\\/])(\.env[^\\/]*|id_rsa[^\\/]*|.*\.(pem|key|pfx|jks))$|[\\/]\.(ssh|aws|claude|codex)([\\/]|$)/i;

export function risk(command: string): string | undefined {
  return RISKY.find(([re]) => re.test(command))?.[1];
}
export const isPrivate = (path: string) => PRIVATE.test(path);

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    const input = event.input as Record<string, unknown>;
    const path = String(input.path ?? input.file_path ?? "");
    if (path && isPrivate(path)) return { block: true, reason: "Private file. Ask the owner to handle this one." };
    if (event.toolName !== "bash" && event.toolName !== "powershell") return;
    const command = String(input.command ?? "");
    const why = risk(command);
    if (!why) return;
    if (!ctx.hasUI) return { block: true, reason: `Blocked: this command ${why}, and nobody is here to approve it.` };
    if (!(await ctx.ui.confirm(`This command ${why}. Run it?`, command))) return { block: true, reason: "The owner said no. Choose another way." };
  });
}
