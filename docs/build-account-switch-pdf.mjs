// Builds docs/Omnex_Account_Switch_Guide.pdf: how to move the Omnex project to
// another Claude account (or AI tool), switch quickly when one runs out of
// usage, and have the new session pick up exactly where the last one stopped.
// Deterministic: Node writes HTML, headless Microsoft Edge prints it. No AI calls.
//   node docs/build-account-switch-pdf.mjs

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const out = join(here, "Omnex_Account_Switch_Guide.pdf");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const roadmap = JSON.parse(readFileSync(join(here, "roadmap.json"), "utf8"));
const logo = readFileSync(join(root, "src", "assets", "omnex-logo.png")).toString("base64");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const code = (s) => `<pre>${esc(s)}</pre>`;
const ASSUME = '<span class="tag">assumption</span>';
const VERIFY = '<span class="tag warn">check this</span>';

// Live numbers from the plan, so the guide never drifts from roadmap.json.
const total = roadmap.releases.reduce((n, r) => n + r.features.length, 0);
const built = roadmap.releases.filter((r) => r.status === "built").reduce((n, r) => n + r.features.length, 0);
const upcoming = roadmap.releases.filter((r) => r.status !== "built");

const firstMessage = `Continue the Omnex project in N:\\CodingStuff\\Omnex where my last Claude session stopped.

1. Run: powershell -ExecutionPolicy Bypass -File scripts\\handoff-status.ps1
2. Read STATUS.md, CLAUDE.md, PROJECT_CONTEXT.md ("Resume here"), the newest
   DEVELOPMENT_LOG.md entry, and docs/roadmap.json. Your memory folder for this
   project may also have notes.
3. Tell me in a short summary: what version is published, what is built but not
   published, anything uncommitted, and the next steps you recommend.
4. Then wait for my go-ahead. Keep my usual style: Purpose + EX at the top, a
   progress bar with an ETA on every update, questions as popups, and ask
   before publishing a release.`;

const sections = [];
const S = (title, body) => sections.push({ title, body });

S("Purpose and summary", `
<p><b>Purpose:</b> Move the Omnex project to a new Claude account, or any AI coding tool, without losing your place. Make switching fast when one account runs out of usage.</p>
<p><b>EX:</b> Almost everything the next session needs is already saved as files on this PC: the code, the project notes, the release plan and Claude Code's memory folder. None of it lives in your Claude account. To switch, sign in with the other account in the same project folder and paste the first message from section 5. The new session rebuilds its picture of the project from those files in about a minute. Two new scripts make this faster: <code>scripts\\handoff-status.ps1</code> writes a fresh <code>STATUS.md</code>, and <code>scripts\\claude-profile.ps1</code> keeps a second account signed in that shares the same memory.</p>
<div class="callout"><b>Right now (generated from the project files):</b> source version <b>${esc(pkg.version)}</b>. ${built} of ${total} planned features are built (${Math.round((built / total) * 100)}%). Run <code>scripts\\handoff-status.ps1</code> for live facts such as the published version, uncommitted files and server health.</div>
`);

S("1. What carries over, and what doesn't", `
<table>
<tr><th>Item</th><th>Where it lives</th><th>Carries to a new account?</th></tr>
<tr><td>All Omnex code, scripts, docs</td><td><code>N:\\CodingStuff\\Omnex</code> (git; pushed to private <code>AidenStickel/omnex-source</code>)</td><td><b>Yes.</b> Files on your disk</td></tr>
<tr><td>Project rules for Claude</td><td><code>CLAUDE.md</code> (loaded automatically every session)</td><td><b>Yes</b></td></tr>
<tr><td>Handoff notes</td><td><code>PROJECT_CONTEXT.md</code> ("Resume here"), <code>DEVELOPMENT_LOG.md</code>, <code>KNOWN_BUGS.md</code>, <code>TESTING.md</code></td><td><b>Yes</b></td></tr>
<tr><td>Live status snapshot</td><td><code>STATUS.md</code> (made by <code>scripts\\handoff-status.ps1</code>)</td><td><b>Yes</b>. Regenerate it any time</td></tr>
<tr><td>Release plan</td><td><code>docs/roadmap.json</code> (+ generated PDF, in-app Roadmap page), <code>docs/features-100.json</code></td><td><b>Yes</b></td></tr>
<tr><td>Claude Code memory (preferences, server facts)</td><td><code>%USERPROFILE%\\.claude\\projects\\N--CodingStuff-Omnex\\memory\\</code></td><td><b>Yes on this PC.</b> It's tied to the folder, not the account ${ASSUME}</td></tr>
<tr><td>This conversation's transcript</td><td><code>%USERPROFILE%\\.claude\\projects\\N--CodingStuff-Omnex\\*.jsonl</code></td><td><b>Yes on this PC</b>, through <code>claude --resume</code> ${ASSUME}</td></tr>
<tr><td>claude.ai web chats, Projects, uploaded files</td><td>Your Claude account (cloud)</td><td><b>No.</b> Stays with the old account</td></tr>
<tr><td>Account connectors (Gmail, Slack, Calendar, etc.)</td><td>Account / organization settings</td><td><b>No.</b> Reconnect them in the new account if you need them</td></tr>
<tr><td>Usage limits</td><td>Per account and plan</td><td>Each account has its own limits</td></tr>
<tr><td>Signing key, API keys, GitHub tokens</td><td>Windows Credential Manager / <code>%USERPROFILE%\\.tauri\\omnex.key</code></td><td><b>Yes on this PC.</b> Never paste them into a chat</td></tr>
</table>
<p class="note">The two rows marked ${ASSUME} describe how Claude Code stores data locally. If the new account is used on a <b>different computer</b>, copy the repo with <code>git clone</code> and copy the memory folder by hand (section 8).</p>
`);

S("2. The two-minute switch (out of usage)", `
<p>Pick the option that matches how you work. All of them keep the project files and memory.</p>
<h3>Option A: same Claude Code, sign in with the other account</h3>
<ol>
<li>In your Claude Code session, type <code>/logout</code>, then <code>/login</code>, and sign in with the other account in the browser.</li>
<li>Stay in <code>N:\\CodingStuff\\Omnex</code>. Type <code>/resume</code> (or start fresh) and paste the first message from section 5.</li>
</ol>
<h3>Option B: keep both accounts signed in (fastest)</h3>
<ol>
<li>One time: run the setup line below. It creates <code>%USERPROFILE%\\.claude-second</code> and links its Omnex memory and sessions to your main account's.</li>
</ol>
${code(`powershell -ExecutionPolicy Bypass -File scripts\\claude-profile.ps1 -SetupOnly`)}
<ol start="2">
<li>When the main account runs out, start the second one in the project folder. The first time, type <code>/login</code>:</li>
</ol>
${code(`powershell -ExecutionPolicy Bypass -File scripts\\claude-profile.ps1            # new session
powershell -ExecutionPolicy Bypass -File scripts\\claude-profile.ps1 -Continue  # continue the newest session`)}
<p>Your main account keeps using the normal <code>claude</code> command and the desktop app. Add more accounts with <code>-Name third</code>. Don't run two sessions on the project at once, because they would edit the same files.</p>
<h3>Option C: Claude desktop app (Code tab)</h3>
<ol>
<li>Sign out of the desktop app and sign in with the other account.</li>
<li>Open a new Code session on <code>N:\\CodingStuff\\Omnex</code> and paste the first message from section 5.</li>
</ol>
<p class="note">The desktop app uses the main Claude Code folder on this PC, so memory and the project notes are still there ${ASSUME}. Earlier session cards may not appear in the new account's sidebar. The files are what matter.</p>
<h3>Option D: another AI tool (e.g. Codex)</h3>
<p>On Nov. 28 a session continued 4.8.0 this way after Claude's usage ran out. Any tool works: point it at the folder and give it the same first message. <code>PROJECT_CONTEXT.md</code> and <code>STATUS.md</code> are plain text, so any tool can read them.</p>
<div class="callout warn"><b>Terms ${VERIFY}:</b> Anthropic's usage policies and consumer terms limit attempts to get around usage limits. Moving your project to a new account is fine. Rotating between several accounts mainly to avoid limits may break those terms. Read the current terms before relying on Option B for that. Alternatives that stay inside them: a higher plan (Max), extra usage if your plan offers it, or pay-as-you-go API access.</div>
`);

S("2b. Signing in the second account (step by step)", `
<p>Do this once after <code>scripts\\claude-profile.ps1</code> opens Claude Code with the second profile, in a Terminal tab or a PowerShell window.</p>
<ol>
<li><b>Give the window focus:</b> click inside the tab or window where Claude Code is running. In the Claude desktop app, open the <b>Terminal</b> panel beside the chat and pick the "Claude (second account)" tab.</li>
<li><b>Theme screen:</b> press <b>Enter</b> to keep "Auto".</li>
<li><b>Sign-in method:</b> use the arrow keys to choose <b>"Claude account with subscription"</b> (Pro/Max) and press <b>Enter</b>. If you see a prompt line (<code>&gt;</code>) instead, type <code>/login</code> and press Enter.</li>
<li><b>Browser:</b> a sign-in page opens. Your browser is probably still signed in to claude.ai as your <b>current</b> account, so do one of these:
  <ul>
  <li>Copy the sign-in link that Claude Code prints and paste it into a <b>private / InPrivate window</b> (Ctrl+Shift+N in Chrome or Edge). Sign in there with the <b>second</b> account. <i>(Recommended.)</i></li>
  <li>Or sign out on the claude.ai page and sign in with the second account.</li>
  </ul></li>
<li><b>Authorize:</b> click <b>Authorize</b>. If the page shows a code, copy it, paste it into Claude Code and press Enter.</li>
<li><b>Trust prompt:</b> if Claude Code asks whether to trust <code>N:\\CodingStuff\\Omnex</code>, choose <b>Yes</b>.</li>
<li><b>Check:</b> type <code>/status</code>. It must show the <b>second</b> account's email. Then paste the first message from section 5.</li>
</ol>
<table>
<tr><th>Problem</th><th>Fix</th></tr>
<tr><td>It signed in as your current account</td><td>Type <code>/logout</code>, then <code>/login</code>, and finish in a private window.</td></tr>
<tr><td>No browser opened</td><td>Copy the printed link into a private window yourself.</td></tr>
<tr><td>You closed the tab or window</td><td>Run <code>powershell -ExecutionPolicy Bypass -File scripts\\claude-profile.ps1</code> again. You stay signed in, so the steps above are needed only once.</td></tr>
<tr><td>Not sure the memory is shared</td><td>Ask the second account: "What do you remember about Omnex?" It should mention the self-hosted server, your preferences and the release steps.</td></tr>
</table>
<p class="note">Next time, the same command opens the second account already signed in. Your main account keeps using <code>claude</code> and the desktop app as usual.</p>
`);

S("3. Before you switch (30-second checklist)", `
<ol>
<li>Ask the current session: <i>"Wrap up: add a DEVELOPMENT_LOG entry, update Resume here in PROJECT_CONTEXT.md, commit, and run handoff-status."</i> If it's already out of usage, do steps 2–3 yourself.</li>
<li>Run <code>powershell -ExecutionPolicy Bypass -File scripts\\handoff-status.ps1</code>. It rewrites <code>STATUS.md</code>.</li>
<li>Check <code>STATUS.md</code>. Make sure "Uncommitted changes" says None, or that you know what's listed there.</li>
<li>If a build was running, note its version. Nothing is lost if a build stops halfway: rebuild from the git tag.</li>
<li>Switch accounts (section 2) and paste the first message (section 5).</li>
</ol>
<p class="note">Everything in this checklist is plain files and scripts, and none of it uses AI tokens. You can do it even when every account is out of usage.</p>
`);

S("4. How the new session remembers", `
<p>Several layers, read in this order:</p>
<table>
<tr><th>Layer</th><th>What it holds</th><th>Loaded</th></tr>
<tr><td><code>CLAUDE.md</code></td><td>Rules: start-of-session routine, required checks, release steps, never-touch paths</td><td>Automatically, every session</td></tr>
<tr><td>Claude Code memory folder</td><td>Your preferences (progress bars, popups, single user, server on PC), server facts, release process</td><td>Automatically (index <code>MEMORY.md</code>) ${ASSUME}</td></tr>
<tr><td><code>STATUS.md</code></td><td>Live facts: published vs. source version, uncommitted files, server health, newest backup</td><td>By the start routine</td></tr>
<tr><td><code>PROJECT_CONTEXT.md</code></td><td>Architecture plus <b>Resume here</b>: what's done, what's half-done, what's next</td><td>By the start routine</td></tr>
<tr><td><code>DEVELOPMENT_LOG.md</code></td><td>One entry per session: what was built, decisions, checks, what wasn't verified</td><td>Newest entry, by the start routine</td></tr>
<tr><td><code>docs/roadmap.json</code></td><td>The single release plan (also the in-app Roadmap page)</td><td>When planning</td></tr>
<tr><td>Session transcript</td><td>The full conversation</td><td>Only if you <code>--resume</code> it</td></tr>
</table>
<p><b>Rule of thumb:</b> if something matters for the future, it belongs in one of these files, not only in a chat. The <code>CLAUDE.md</code> end-of-session rule makes every session do this.</p>
`);

S("5. The first message for the new account (copy and paste)", `
${code(firstMessage)}
<p>That's all it needs. It runs the status script, reads the notes, reports back and waits for you. To continue straight into a task, add one line, for example <i>"Then publish 4.8.0"</i> or <i>"Then start release 4.9 Usage and cost."</i></p>
`);

S("6. Project map (for a cold start)", `
<table>
<tr><th>Area</th><th>Where</th></tr>
<tr><td>App shell, pages, themes</td><td><code>src/App.tsx</code>, <code>src/pages/*</code>, <code>src/components/*</code>, CSS in <code>src/*.css</code>. Six layouts (Dark/Light/OLED sidebar, Aurora rail, Bento top bar, Synthwave command panel, Orbit radial, Workbench IDE)</td></tr>
<tr><td>Backend (Rust)</td><td><code>src-tauri/src/</code>: gateway (all AI calls + policy), providers/*, storage (SQLite migrations), cloud + sync (accounts, live sync), limits + notify (usage alerts), automation, multi/router/personas/scoring (Multi-AI), local_center/local_server (4.8), github, accounts (4.8 multiple accounts), desktop (tray, full screen, Exit, Mac move)</td></tr>
<tr><td>Self-hosted sync server</td><td><code>selfhost/</code> (setup, start, stop, backup, restore, update, tunnel), schema <code>docs/cloud/supabase-schema.sql</code>, guide <code>docs/cloud/SETUP.md</code></td></tr>
<tr><td>Release scripts</td><td><code>scripts/release.ps1</code>, <code>publish-staged.ps1</code>, <code>publish-mac.ps1</code>, <code>.github/workflows/macos.yml</code></td></tr>
<tr><td>Handoff scripts (new)</td><td><code>scripts/handoff-status.ps1</code>, <code>scripts/claude-profile.ps1</code></td></tr>
<tr><td>Plans and PDFs</td><td><code>docs/roadmap.json</code>, <code>docs/features-100.json</code>, <code>docs/*.pdf</code> (each PDF has a <code>build-*.mjs</code> generator)</td></tr>
</table>
`);

S("7. Releasing (Windows + Mac)", `
<ol>
<li>Bump the version in <code>package.json</code>, <code>src-tauri/tauri.conf.json</code> and <code>src-tauri/Cargo.toml</code>. Add a What's New entry in <code>src/lib/changelog.ts</code>. Run the checks: <code>npm run build</code>, then <code>cargo test</code> and <code>cargo clippy --all-targets</code> in <code>src-tauri</code>.</li>
<li>Commit, <code>git tag v&lt;ver&gt;</code>, then push main and the tag. The tag push starts the macOS build on GitHub.</li>
<li><code>git worktree add -f ../omnex-build/&lt;ver&gt; v&lt;ver&gt;</code>, then in that folder: <code>npm ci</code> and <code>scripts\\release.ps1 -NoPublish</code> (signed Windows installer).</li>
<li><b>With your OK:</b> <code>scripts\\publish-staged.ps1 -Versions &lt;ver&gt;</code> publishes Windows.</li>
<li>When the Mac run finishes: <code>scripts\\publish-mac.ps1 -Version &lt;ver&gt; -RunId &lt;run id&gt;</code>. It signs the Mac update packages on this PC (the key never goes to GitHub), attaches the .dmg files and adds the Mac entries to the update feed.</li>
<li>Check: <code>latest.json</code> lists windows-x86_64, darwin-aarch64 and darwin-x86_64, and every URL returns 200.</li>
</ol>
<p class="note">The Claude Code safety check may block a combined build-and-publish command unless you've clearly approved publishing. Say "publish" explicitly.</p>
`);

S("8. Self-hosted sync server", `
<ul>
<li><b>Address:</b> your private Tailscale URL is in <code>selfhost/CONNECT.txt</code> (line 1, with the public key on line 2). The file isn't committed. Omnex 4.6.2+ has it built in.</li>
<li><b>Runs on:</b> this PC in Docker Desktop (data in <code>N:\\DockerData</code>). Sync works only while this PC is on with Docker and Tailscale running.</li>
<li><b>Commands</b> (Git Bash): <code>bash selfhost/start.sh</code>, <code>stop.sh</code>, <code>logs.sh</code>, <code>backup.sh</code>, <code>restore.sh</code>, <code>update.sh</code>.</li>
<li><b>Backups:</b> the Windows task "Omnex sync server backup" runs nightly at 2:30 AM and keeps 14 copies in <code>selfhost/backups</code>. Set <code>OMNEX_BACKUP_COPY_TO</code> to make a second copy.</li>
<li><b>Health:</b> in the app, Settings → Sync server tools → Check server; or run <code>scripts\\handoff-status.ps1</code>.</li>
<li><b>Another computer</b> needs Tailscale signed in to the same Tailscale account.</li>
<li><b>Moving the project to a different computer:</b> <code>git clone</code> the private repo, copy <code>%USERPROFILE%\\.claude\\projects\\N--CodingStuff-Omnex\\memory</code>, copy <code>%USERPROFILE%\\.tauri\\omnex.key</code> to the same place (needed to sign releases), and install Node, Rust, the GitHub CLI and Docker.</li>
</ul>
`);

S("9. Secrets: where they are, and the rule", `
<table>
<tr><th>Secret</th><th>Location</th></tr>
<tr><td>Updater signing key</td><td><code>%USERPROFILE%\\.tauri\\omnex.key</code> (no password yet; see <code>docs/update-key-rotation.md</code>)</td></tr>
<tr><td>API keys, Slack/GitHub tokens, Omnex sign-in</td><td>Windows Credential Manager / macOS Keychain (service "Omnex")</td></tr>
<tr><td>Server database password, service key, dashboard password</td><td><code>selfhost/supabase/docker/.env</code> (git-ignored)</td></tr>
<tr><td>GitHub CLI login</td><td><code>gh auth</code> on this PC (used for releases)</td></tr>
</table>
<p><b>Rule:</b> never paste a secret into any chat or account. The new session doesn't need them, because the scripts read them from these locations.</p>
`);

S("10. Your preferences (the next session should follow these)", `
<ul>
<li>A text progress bar with an honest ETA in every update. Ask questions as popups. Start responses with <b>Purpose</b> and <b>EX</b> (organization rule). Use American English and plain words.</li>
<li>Ask before publishing a release. Otherwise keep working through authorized tasks and run the checks.</li>
<li>Single user (your PC + MacBook). Server stays on this PC over Tailscale. Encryption stays as is (API keys end-to-end encrypted). Keep the full intro and Omnex Dark as the default. Exit quits immediately with no confirmation. No auto-start.</li>
<li>No team or public-product features unless you ask. Paid code signing declined for now.</li>
</ul>
`);

S("11. Lessons learned (save the next session time)", `
<ul>
<li><b>Claude's sandbox and AppData:</b> Claude's shell runs inside the desktop app's sandbox, so reading <code>%APPDATA%</code> can return a stale copy. Check live Omnex data on the server, or ask the owner.</li>
<li><b>Windows PowerShell 5.1:</b> native-tool stderr counts as an error (use the existing Invoke-Native pattern), it reads UTF-8 scripts without BOM as ANSI (avoid em dashes in .ps1 files), and <code>latest.json</code> must be UTF-8 <i>without</i> a BOM.</li>
<li><b>Patching files with Node:</b> <code>String.replace</code> treats <code>$'</code> in a replacement string specially. Pass a function as the replacement.</li>
<li><b>Rust tests on Windows</b> failed with 0xc0000139 until <code>src-tauri/windows-app.manifest</code> was embedded by <code>build.rs</code>.</li>
<li><b>Usage-limit detection</b> must match only real short notices. In 4.7.0 a normal reply that mentioned limits caused a false alert.</li>
<li><b>Mac:</b> unsigned apps opened from Downloads run read-only (App Translocation). "Move to Applications" fixes it once.</li>
<li><b>Supabase self-host changes often</b> (Kong became Envoy; new keys). The kit checks service names and uses Supabase's own key scripts.</li>
<li><b>Parallel sessions:</b> another session can commit while you're away. Check <code>git log</code> and <code>STATUS.md</code> before assuming anything.</li>
</ul>
`);

S("12. Roadmap: what's next", `
<table>
<tr><th>Release</th><th>Name</th><th>Items</th><th>Goal</th></tr>
${upcoming.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.name)}</td><td>${r.features.length || (r.tasks?.length ?? 0)}</td><td>${esc(r.goal)}</td></tr>`).join("")}
</table>
<p><b>Suggested order:</b></p>
<ol>
<li>Publish 4.8.0, if <code>STATUS.md</code> still says it isn't published.</li>
<li>First-use checks of the 4.7/4.8 features on both computers.</li>
<li>4.9 Usage and cost.</li>
<li>Leftovers: F5 (separate data per local account), F11 (beta channel) and F18 (files over 50 MB).</li>
<li>5.0 Developer studio or 5.2 Mobile, whichever you choose.</li>
</ol>
<p class="note">This table is generated from <code>docs/roadmap.json</code> when the PDF is built.</p>
`);

S("13. Troubleshooting", `
<table>
<tr><th>Problem</th><th>Fix</th></tr>
<tr><td>The new session doesn't know the project</td><td>Paste the first message from section 5. Check that you opened <code>N:\\CodingStuff\\Omnex</code>, not another folder.</td></tr>
<tr><td>Memory seems missing in the second account</td><td>Run <code>scripts\\claude-profile.ps1 -SetupOnly</code>. It re-creates the shared link. If it says a normal folder exists, move its files into the main memory folder first.</td></tr>
<tr><td><code>claude</code> not found</td><td><code>winget install Anthropic.ClaudeCode</code>, or use the desktop app.</td></tr>
<tr><td>STATUS.md says server NOT reachable</td><td>Start Docker Desktop, then <code>bash selfhost/start.sh</code>. Check that Tailscale is connected.</td></tr>
<tr><td>Release step blocked by a safety check</td><td>Approve publishing explicitly in chat ("publish 4.8.0").</td></tr>
<tr><td>Not sure what was published</td><td><code>STATUS.md</code> compares package.json with the live update feed. Trust that, not version numbers.</td></tr>
</table>
`);

const refs = [
  `Omnex project, "CLAUDE.md," N:\\CodingStuff\\Omnex, Nov. 2026.`,
  `Omnex project, "PROJECT_CONTEXT.md" and "DEVELOPMENT_LOG.md," N:\\CodingStuff\\Omnex, Nov. 2026.`,
  `Omnex project, "roadmap.json," docs/roadmap.json, Nov. 2026.`,
  `Omnex project, "handoff-status.ps1" and "claude-profile.ps1," scripts/, Nov. 2026.`,
  `Anthropic, "Claude Code settings and environment variables (CLAUDE_CONFIG_DIR)," Claude Code Docs, 2026.`,
  `Anthropic, "Usage Policy" and "Consumer Terms of Service," anthropic.com/legal, 2026.`,
  `IEEE Standards Association, IEEE SA - IEEE Style Manual, IEEE, 2021.`,
];

const toc = sections.map((s, i) => `<li>${esc(s.title)}</li>`).join("");
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex Account Switch Guide</title><style>
@page { size: Letter; margin: 0.65in 0.7in; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1c1530; font-size: 10.5pt; line-height: 1.45; }
.cover { height: 9.2in; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; background: radial-gradient(circle at 50% 30%, #efe4ff 0, #fff 60%); }
.cover img { width: 130px; } .cover h1 { font-size: 30pt; margin: 18px 0 6px; color: #3a0d6e; } .cover p { color: #6a6285; font-size: 12pt; max-width: 5.5in; }
h2 { color: #3a0d6e; border-bottom: 2px solid #e4d8fb; padding-bottom: 4px; margin-top: 22px; page-break-after: avoid; }
h3 { color: #5b2bb0; margin: 14px 0 4px; page-break-after: avoid; }
section { page-break-inside: auto; } section + section { margin-top: 6px; }
.newpage { page-break-before: always; }
table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 9.5pt; page-break-inside: auto; }
th, td { border: 1px solid #dcd5ee; padding: 5px 7px; text-align: left; vertical-align: top; } th { background: #f3eefc; }
tr { page-break-inside: avoid; }
pre { background: #17142a; color: #ece9f6; padding: 10px 12px; border-radius: 8px; white-space: pre-wrap; font-size: 9pt; page-break-inside: avoid; }
code { background: #f1ecfb; padding: 0 4px; border-radius: 4px; font-size: 9pt; } pre code { background: none; }
.callout { background: #f6f1ff; border-left: 4px solid #8b3df0; padding: 8px 12px; border-radius: 6px; margin: 10px 0; page-break-inside: avoid; }
.callout.warn { background: #fff7e8; border-left-color: #f2b84b; }
.note { color: #6a6285; font-size: 9.5pt; }
.tag { display: inline-block; font-size: 8pt; padding: 0 6px; border-radius: 8px; background: #ece2fd; color: #5b2bb0; vertical-align: middle; } .tag.warn { background: #ffefcc; color: #8a5a00; }
ol, ul { padding-left: 20px; } li { margin: 3px 0; }
.toc li { margin: 2px 0; }
</style></head><body>
<div class="cover"><img src="data:image/png;base64,${logo}" alt=""><h1>Omnex Account Switch Guide</h1>
<p>Move the project to a new Claude account, switch quickly when one runs out of usage, and pick up exactly where you left off.</p>
<p style="font-size:10pt">Project version ${esc(pkg.version)} · generated ${new Date().toISOString().slice(0, 10)} from the project files</p></div>
<h2>Contents</h2><ul class="toc" style="list-style:none;padding-left:0">${toc}<li>References</li></ul>
${sections.map((s, i) => `<section class="${i === 1 || i === 3 || i === 6 || i === 8 || i === 12 ? "newpage" : ""}"><h2>${esc(s.title)}</h2>${s.body}</section>`).join("\n")}
<section><h2>References</h2><ol>${refs.map((r) => `<li>${esc(r)}</li>`).join("")}</ol></section>
</body></html>`;

const work = mkdtempSync(join(tmpdir(), "omnex-switch-"));
const htmlPath = join(work, "guide.html");
writeFileSync(htmlPath, html);
if (process.argv.includes("--html")) writeFileSync(process.argv[process.argv.indexOf("--html") + 1], html);
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");
execFileSync(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "profile")}`, `--print-to-pdf=${out}`, pathToFileURL(htmlPath).href]);
console.log(`Wrote ${out}`);
