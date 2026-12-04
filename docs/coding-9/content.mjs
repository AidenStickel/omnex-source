// Content for docs/Omnex_Coding_Cockpit_Plan.pdf (owner request, 2026-12-04):
// "I want to raise omnex to a 9 [for coding]. Build me a PDF and roadmap for the next update."
// The release itself lives in docs/roadmap.json (5.10, features N143-N153); this is the plan behind it.
// [[key]] is a citation; build.mjs numbers them in order of first use (IEEE style).

export const META = {
  kicker: "Omnex · plan for 5.10",
  title: "Coding cockpit",
  sub: "The next update: coding inside Omnex as good as the Claude and ChatGPT apps, with every AI and account in one place.",
  baseline: "Scored against Omnex 5.9.0 and the official Claude Code and Codex documentation on December 4, 2026.",
  purpose: "This plan sets out the 5.10 update that raises coding in Omnex from 5.9 to 9.1 out of 10.",
};

// Scores out of 10. claude = the Claude app's Code tab, codex = the Codex app, now/next = Omnex 5.9.0 / after 5.10.
export const CATS = [
  { id: "engine", name: "Agent quality", nine: "The model and engine doing the work match the best available.",
    claude: 9, codex: 9, now: 9, next: 9,
    why: "Omnex runs the same Claude Code and Codex programs on your own plans [[src]]." },
  { id: "sessions", name: "Sessions inside the app", nine: "Start, watch, steer, follow up and stop an agent without leaving the app.",
    claude: 9, codex: 9, now: 4, next: 9,
    why: "Coding sessions run in a separate terminal window or the terminal panel. Omnex watches them through hooks, and its chat bridge runs with tools off [[src]]." },
  { id: "parallel", name: "Parallel, isolated work", nine: "Several agents at once, each in its own copy of the code.",
    claude: 9, codex: 8, now: 4, next: 9,
    why: "Omnex lists parallel sessions live. They share one folder, so they can overwrite each other [[src]]." },
  { id: "review", name: "Reviewing changes", nine: "A full diff, undo per file or hunk, and comments on lines the agent then fixes.",
    claude: 9, codex: 8, now: 5, next: 9,
    why: "The Changes panel shows the project's git diff. Undo covers only files Omnex itself wrote [[src]]." },
  { id: "control", name: "Control and safety", nine: "Permission modes, plan-first runs and approvals from anywhere.",
    claude: 9, codex: 8, now: 7, next: 9,
    why: "Allow or Deny Claude Code prompts from the Inbox and the phone [[src]]. No permission modes or plan review." },
  { id: "git", name: "Git and pull requests", nine: "Commit, open a pull request, watch its checks, fix failures and merge.",
    claude: 9, codex: 8, now: 3, next: 9,
    why: "Reviewed commits and branches through the GitHub page [[src]]. No pull requests or checks." },
  { id: "run", name: "Run, preview and test", nine: "Start the app, see it in a preview pane, run tests and hand failures to the agent.",
    claude: 9, codex: 7, now: 5, next: 9,
    why: "A browser pane, a terminal and installed-runtime starts exist [[src]]. Nothing ties them to a session." },
  { id: "anywhere", name: "Work from anywhere", nine: "Sessions keep running with the laptop closed and you steer them from any device.",
    claude: 9, codex: 9, now: 6, next: 9,
    why: "The phone sees agents and approves prompts [[src]]. Sessions need the PC on and start only there." },
  { id: "setup", name: "Project setup and context", nine: "Point at files with @, edit project instructions, pick tools and skills per project.",
    claude: 9, codex: 8, now: 6, next: 9,
    why: "Omnex sets up connectors and installs skills for both programs [[src]]. No @-mentions or instruction editor." },
  { id: "limits", name: "Limits and every AI", nine: "Live usage, several accounts, and a way to keep going when one runs out.",
    claude: 6, codex: 5, now: 10, next: 10,
    why: "Live plan meters, account switching and a queue that waits for resets, for both programs [[src]]." },
];

export const EVIDENCE = {
  claude: "The Code tab runs parallel sessions (local, cloud, SSH, WSL) with worktrees, side chats, permission modes, browser, terminal and file panes, diff review with line comments, and pull-request monitoring with auto-fix [[desk]]. Cloud sessions are generally available (Sep 23) [[clog]].",
  codex: "The Codex app arrived on macOS (Feb 2) and Windows (Mar 4), with remote access (Jun 25), Codex Cloud and code review through a plugin (Sep 29) [[rn]]. The desktop app supports git worktrees [[cxwt]].",
  note: "My earlier quick rating was Omnex 7, Claude 9 and ChatGPT 8.5. Scoring each of the ten areas lowers all three. The gap stays the same.",
};

export const HOW = [
  ["Claude Code", "Runs headless with streamed JSON in and out (`-p --input-format stream-json --output-format stream-json`), so Omnex can draw the session and send follow-ups [[cli]], [[headless]]. It resumes or forks a session by id, starts in a git worktree with `--worktree`, and takes a `--permission-mode` [[cli]]."],
  ["Codex", "`codex app-server` speaks a JSON-RPC protocol built for custom clients, with thread start, turn start and interrupt [[cxapp]]. `codex exec --json` streams events and `codex exec resume` continues a session [[cxexec]]. Sandbox and approval options set how far it may go [[cxcmd]]."],
  ["Omnex today", "The chat bridge already starts both programs on your plans and accounts, without API keys [[src]]. Hooks, approvals, the live agent list and replay already read their sessions [[src]]. 5.10 turns that into full sessions with tools on, inside Omnex."],
];

// lift: points this feature adds to each area (they add up to next - now). size S/M/L. phase A-E.
export const FEATURES = [
  { id: "N143", phase: "A", size: "L", lift: { sessions: 4 }, name: "Agent sessions inside Omnex",
    get: "Start Claude Code or Codex on any project folder from Omnex, with any of your accounts. Watch the replies, tool calls and file edits live. Type follow-ups, stop, resume, or fork a side chat to ask a question without adding it to the session.",
    how: "Claude Code through streamed JSON, Codex through its app server [[cli]], [[cxapp]]. Each session runs in its project folder with tools on, under the account you pick. The 5.9 chat bridge stays as it is for plain chats.",
    done: "A change is asked for, made, followed up and stopped with no terminal window." },
  { id: "N147", phase: "A", size: "M", lift: { control: 2 }, name: "Permission modes and plan first",
    get: "Pick how much each session may do: Plan, Ask, Accept edits or Auto. In Plan, the agent writes a plan you read and approve before anything changes. Prompts reach the Inbox and your phone as they do today.",
    how: "Claude Code's permission modes and Codex's sandbox and approval settings, set per session [[cli]], [[cxcmd]]. Approvals reuse the 5.8 PermissionRequest hook [[src]], [[hooks]].",
    done: "A plan is shown, edited, approved and carried out; Ask mode stops at every edit." },
  { id: "N145", phase: "B", size: "M", lift: { parallel: 5 }, name: "A worktree for every session",
    get: "Each session works in its own copy of the repository on its own branch, so parallel agents never clash. When it is done: Merge, Keep as a branch, or Discard. Old copies are cleaned up for you.",
    how: "Omnex runs `git worktree add` itself, the same way for both agents, so it costs no AI tokens. Claude Code's own `--worktree` option uses the same layout [[cli]].",
    done: "Claude Code and Codex change the same repository at once with no conflicts, then merge one and discard the other." },
  { id: "N146", phase: "B", size: "M", lift: { review: 4 }, name: "Review with line comments",
    get: "A full diff of the session against its starting point, file by file. Undo a file or a hunk. Click a line, write a comment, and Send comments turns them into the agent's next task.",
    how: "Plain git diffs of the session's worktree, drawn with the existing Changes panel's viewer. Comments become one follow-up message with file and line numbers.",
    done: "Two line comments go to the agent, it fixes both, and the diff updates." },
  { id: "N144", phase: "B", size: "S", lift: { sessions: 1 }, name: "Session board and notices",
    get: "Every session as a card: running, waiting for you, done or failed, with its agent, account, branch, context left, cost and files changed. A notice on your PC and phone when one needs you or finishes.",
    how: "Built on the 5.7 live agent list and 5.8 Inbox, which already receive the session events [[src]].",
    done: "Five sessions show the right state, and a finished one notifies the phone within 10 seconds." },
  { id: "N148", phase: "C", size: "L", lift: { git: 6 }, name: "Pull requests, checks and auto-fix",
    get: "Commit with a suggested message, push, and open a pull request from the session. Omnex watches the checks; when one fails it hands the error to the same session to fix (three tries at most). Review comments become tasks too. Merge asks you first.",
    how: "Uses GitHub's own `gh` tool on your sign-in. Watching checks is a timer, so it costs no tokens; only the fixes use your plan.",
    done: "A pull request's failing check is fixed by the agent and merged after your OK." },
  { id: "N149", phase: "C", size: "M", lift: { run: 4 }, name: "Run, preview and test",
    get: "Save how to start each project once. Run starts the dev server and shows the page in the preview pane, with its console and logs. Test runs the project's tests, lists failures, and Send to agent hands them over.",
    how: "Run settings per project, the 5.6.8 browser pane and the terminal [[src]]. Test output is read with simple patterns, so it costs no tokens.",
    done: "A broken page is seen in the preview, a failing test goes to the agent, and both pass afterwards." },
  { id: "N150", phase: "D", size: "L", lift: { anywhere: 2 }, name: "Sessions on your always-on PC",
    get: "Run a session on the PC that hosts your sync server instead of this one. It keeps working when your laptop sleeps or you leave, and you steer it from the laptop, the Mac or the phone.",
    how: "A small Omnex agent host on the server PC, reached over your existing Tailscale link [[src]]. It works like Claude's SSH sessions and cloud sessions, on hardware you own [[desk]].",
    done: "A session started from the laptop keeps running with the laptop closed and finishes on the server PC." },
  { id: "N151", phase: "D", size: "M", lift: { anywhere: 1 }, name: "Coding from the phone",
    get: "The phone shows every session, its live log and its diff. Approve prompts, leave comments, merge a pull request, or start a new task on a project.",
    how: "Built on the phone's agent list and approvals from 5.8.4 [[src]].",
    done: "A task is started, reviewed and merged from the phone alone." },
  { id: "N152", phase: "E", size: "M", lift: { setup: 3 }, name: "Project setup and @-mentions",
    get: "Type @ to point the agent at files and folders. Edit the project's CLAUDE.md and AGENTS.md in Omnex. Turn connectors and skills on or off per project.",
    how: "Uses the 5.8 connector hub and the skills store, scoped to the project [[src]].",
    done: "An @-mentioned file is used in the answer and a project-only skill loads only there." },
  { id: "N153", phase: "E", size: "M", lift: {}, name: "Keep going on another AI",
    get: "When a plan or account runs low mid-task, Omnex offers to continue the same task in the other agent or on another account, in the same worktree, with a summary of what was done. It asks first.",
    how: "Live plan meters, the 5.9 rotation rules and chat briefs already exist [[src]]. Asking first matches your 5.9 choice [[decisions]].",
    done: "A session that hits its limit continues in the other agent without losing work." },
];

export const PHASES = [
  { id: "A", name: "Foundation", text: "Sessions run inside Omnex, with permission modes." },
  { id: "B", name: "Isolate and review", text: "Worktrees, the review screen and the session board." },
  { id: "C", name: "Ship it", text: "Pull requests, checks, auto-fix, preview and tests." },
  { id: "D", name: "Anywhere", text: "Sessions on the always-on PC and coding from the phone." },
  { id: "E", name: "Setup and edge", text: "@-mentions, project setup and keep going on another AI." },
];

export const CHECK = [
  "Start a Claude Code session on a project from Omnex, ask for a change, follow up and stop it, with no terminal window.",
  "Run Claude Code and Codex at once on the same repository, each in its own worktree, with no clashes.",
  "Read a plan in Plan mode, change one step, approve it and watch it run.",
  "Comment on two lines of a diff; the agent fixes both.",
  "Open a pull request; a check fails; the agent fixes it; merge after your OK.",
  "Start the dev server, see the page in the preview pane, run the tests and send a failure to the agent.",
  "From the phone alone: approve a prompt, read the diff and merge.",
  "Hit a usage limit mid-task and continue on the other agent or account in the same worktree.",
];

export const RISKS = [
  ["The programs change", "Claude Code and Codex update often and their output can change. Pin tested versions, check them at start-up and keep the terminal route as a fallback."],
  ["Codex details", "Parts of the Codex protocol were read from summaries of its docs [[cxapp]]. Check them against `codex --help` and the app-server docs before building."],
  ["Loops that spend usage", "Auto-fix stops after three tries and always shows what it spent."],
  ["Agents with real tools", "Sessions get tools only in their own worktree, never in Omnex's data folder. Auto mode stays off until you allow it."],
  ["Disk space", "Worktrees copy the code, not the build caches. Omnex deletes merged and discarded ones after a week."],
];

export const DECISIONS = [
  ["Version", "Ship this as 5.10, with 6.0 moving after it, or make it 6.0?"],
  ["Default mode", "New sessions start in Ask (recommended), Accept edits or Plan?"],
  ["Auto mode", "Allow fully automatic sessions at all, and if so only inside a worktree?"],
  ["Merging", "Always ask before a merge (recommended), or allow merge when checks pass?"],
  ["Always-on PC", "Run remote sessions on the PC that hosts your sync server?"],
  ["Keep going", "When a plan runs low, ask before moving to another AI (as in 5.9) or move automatically?"],
];

export const ZERO = [
  "Worktrees, diffs, test runs and check watching are plain programs and timers. They spend no AI tokens.",
  "Only the agents' own turns, including auto-fixes, use your Claude or ChatGPT plan.",
  "No new paid service: GitHub's `gh`, git and your own PC do the rest.",
];

export const ASSUME = [
  "The scores are my judgment on a 0 to 10 scale for each of ten equally weighted areas. Another reviewer could score a point differently.",
  "The Claude app column comes from Anthropic's Claude Code desktop documentation and changelog, read on December 4, 2026 [[desk]], [[clog]].",
  "The Codex column is partly inferred. Some Codex details came from page summaries, and a few areas had no official page.",
  "The Omnex column comes from the 5.9.0 code. The scores for features untested on your real accounts assume they work.",
  "Sizes are my estimates: S small, M medium, L large. The whole update is about the size of 5.9.",
  "The score after 5.10 assumes every feature meets its done-when test. The check in Part 4 confirms it.",
];

const CC = "https://code.claude.com/docs/en/";
export const REFS = {
  src: { a: "Omnex project", t: "Omnex source code, version 5.9.0", s: "Git tag v5.9.0, Dec. 2026", u: null },
  decisions: { a: "Omnex project", t: "Owner decisions for 5.9", s: "project notes, Dec. 2026", u: null },
  roadmap: { a: "Omnex project", t: "Build roadmap", s: "docs/roadmap.json, Dec. 2026", u: null },
  desk: { a: "Anthropic", t: "Desktop", s: "Claude Code Docs", u: CC + "desktop" },
  cli: { a: "Anthropic", t: "CLI reference", s: "Claude Code Docs", u: CC + "cli-reference" },
  headless: { a: "Anthropic", t: "Run Claude Code programmatically", s: "Claude Code Docs", u: CC + "headless" },
  hooks: { a: "Anthropic", t: "Hooks reference", s: "Claude Code Docs", u: CC + "hooks" },
  clog: { a: "Anthropic", t: "Changelog", s: "claude.com", u: "https://claude.com/changelog" },
  rn: { a: "OpenAI", t: "ChatGPT release notes", s: "OpenAI Help Center", u: "https://help.openai.com/en/articles/6825453-chatgpt-release-notes" },
  cxapp: { a: "OpenAI", t: "App server", s: "Codex documentation", u: "https://learn.chatgpt.com/codex/app-server" },
  cxexec: { a: "OpenAI", t: "Non-interactive mode", s: "Codex documentation", u: "https://learn.chatgpt.com/codex/non-interactive-mode" },
  cxcmd: { a: "OpenAI", t: "Developer commands", s: "Codex documentation", u: "https://learn.chatgpt.com/codex/developer-commands?surface=cli" },
  cxwt: { a: "OpenAI", t: "Git worktrees", s: "Codex documentation", u: "https://learn.chatgpt.com/codex/environments/git-worktrees" },
};
