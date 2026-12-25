// N182 Any coding agent (ACP): Pi, OpenCode, Gemini CLI and your own agents in the Code page.
// The list comes from the PC (Rust: src-tauri/src/code/acp.rs, file <data>/code/acp-agents.json).
// Run the tests: node --test tests/ui

export interface AcpAgent { id: string; name: string; installed: boolean; install?: string; note?: string }
export interface AcpList { agents: AcpAgent[]; file?: string | null }
export interface AgentOption { id: string; label: string; desc?: string }

const names: Record<string, string> = {};

/** Session agent ids for ACP agents start with "acp:" (acp:pi); Claude Code and Codex are plain. */
export const isAcp = (agent?: string | null) => !!agent && agent.startsWith("acp:");

/** Remembers the names from the latest snapshot, so every label says "Pi", not "acp:pi". */
export function rememberAcp(list?: AcpList | null) {
  for (const a of list?.agents ?? []) names[a.id] = a.name;
}

/** The agent's name: from the list, else its id with a capital letter. */
export function acpName(agent: string): string {
  if (names[agent]) return names[agent];
  const id = agent.slice(4);
  return id ? id[0].toUpperCase() + id.slice(1) : "Agent";
}

/** Picker options: Claude Code, Codex, then the ACP agents (missing ones say how to install them). */
export function agentOptions(installed: { claude: boolean; codex: boolean } | undefined, list?: AcpList | null): AgentOption[] {
  const out: AgentOption[] = [
    { id: "claude", label: "Claude Code", desc: installed?.claude ? "Anthropic" : "Not installed" },
    { id: "codex", label: "Codex", desc: installed?.codex ? "OpenAI" : "Not installed" },
  ];
  for (const a of list?.agents ?? []) {
    out.push({ id: a.id, label: a.name, desc: a.installed ? "Agent Client Protocol" : `Not installed${a.install ? ` · ${a.install}` : ""}` });
  }
  return out;
}
