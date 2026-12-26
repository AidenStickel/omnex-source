# Local AI skills: GitHub / Claude-style Agent Skills for Omnex's local models

Date: 2026-12-26. Owner: "Okay you recommend I build the local ai GitHub skill system for omnex. I want to do that as well."

## Background
- A skill is a folder with `SKILL.md` (front matter `name`, `description`; markdown instructions) plus optional scripts and resources. It is an open standard (agentskills.io).
- Omnex already has an AI skills store (Installs → AI skills, `src/components/SkillsStore.tsx`). It searches skillsmp.com, pins installs to a GitHub commit, shows files, warnings and token cost, and copies skills into Claude Code's, Codex's and Pi's folders. Local models in Omnex can't use skills yet.
- The guide for the owner is `docs/Omnex_Skills_with_Local_AI.pdf`.

## Owner's answers (10)
1. **Where:** AI Chat, the Companion (voice and the Companion chat), the Code page, and Automation.
2. **Triggering** is a setting with all three choices: auto + ask (default: the model picks a matching skill and Omnex shows "Using skill: X" with Stop; force one with /skill-name), only when I ask, or fully automatic.
3. **Scripts:** a setting. Ask first in a safe work folder (default: every script run shows the exact command and asks; runs in a separate work folder; never touches the user's files without asking), or trusted skills run freely (only skills the owner marks trusted; others ask). Scripts never run unasked otherwise.
4. **Models:** any local model, with a capability check. Omnex tests each model's tool calling once and warns "this skill needs a stronger model" for heavy skills.
5. **Sources:** all four. The Omnex skills store, any GitHub URL (paste a repo or folder link, pinned to a commit), the skills already installed for Claude Code / Codex / Pi, and the owner's own skills, created and edited in Omnex.
6. **Too heavy** (like brag on a small model): say why, then offer try anyway / use a bigger local model / hand it to Claude Code (cloud) if allowed.
7. **Small-model helpers:** all four.
   - Simplify the instructions: a short numbered-steps version kept beside the original.
   - A step-by-step runner: one step at a time, checking each result.
   - Learn from runs: remember what worked or failed per skill and model, like the voice self-improve.
   - Test each skill after install: "works with your model: yes / partly / no".
8. **Manage:** the AI skills page gets a "Local AI" section (enable per skill, test, trust, simplify), plus a small skills picker in every chat or agent.
9. **Outputs:** a per-skill folder `Documents\Omnex\Skills\<skill>\<date>`, plus a card in the chat to open or preview them.
10. **Voice:** the companion runs skills by voice with a confirm ("Hey CRT Bot, use the brag skill on my project" → he says what it will do, then runs it and reports progress like jobs).

## Constraints
- Local first, with no tokens. Cloud only through the existing per-feature cloud permission and "hand to Claude Code".
- Safety: show files before install; pin commits; scripts ask first by default and run in a work folder; never run downloaded code unreviewed.
- Start-up budget is 1500 KB (now 1470), so everything new loads lazily. File-size cap about 8,000 tokens.

## 10 more answers (owner, 2026-12-26)
11. **Updates:** check GitHub weekly and show exactly what changed (text and scripts); the owner approves each update.
12. **Suggestions:** both. When a request matches a known store skill, say "There's a skill for this: X. Install?", and show a few weekly picks on the AI skills page.
13. **Chaining:** skills can call other skills, shown as a plan (e.g. research → write report → make PDF) that the owner approves once.
14. **Omnex tools for skills:** files and projects (the work folder freely; asks before the owner's files), browser and web search, notes, documents and PDFs, voice and companion (speak results, show progress on CRT Bot).
15. **More tools:** camera (photo, scan, QR, look; asks first), downloads through the Downloads bar (asks first), and installing programs a skill needs through the Installs page (asks first).
16. **Missing programs:** before running, detect what the skill needs (e.g. ffmpeg, a browser, Node for brag) and offer one-click installs through the Installs page.
17. **Sharing:** a setting with all three choices: export only (folder or zip), publish to the owner's GitHub (asks first every time), or keep private.
18. **Run stats:** time and tokens, success history per skill and model, a readable step log of every step, tool call and script run, and compare models side by side.
19. **Starter pack:** ready-made skills tuned for small local models: summarize a file, write a report, make a PDF, daily standup, code review checklist, email draft, meeting notes.
20. **Phone:** later. The phone triggering skills on the PC comes in a later update.

## 10 more answers, round 3 (owner, 2026-12-26)
21. **Skill memory:** a setting. Each skill has its own small private notes file (default; viewable and clearable), or uses Omnex's main memory.
22. **Scheduling:** through Automation. Pick a skill and a time (e.g. "daily standup at 9:00"); results land in a chat and he can speak them.
23. **Progress view:** a setting with all three choices. A live steps card in the chat plus CRT Bot's working animation and % in his status card (default), chat only, or the Jobs queue only.
24. **Mid-run questions:** yes, with a question card (choices plus type your own), and by voice if the run was started by voice.
25. **Background and idle runs:** a setting per skill. Queue heavy skills for when the PC is idle, or run only while watched.
26. **Risk check before use:** a script scan (network calls, deleting files, registry edits, hidden downloads), a prompt-injection check (instructions to ignore the user, leak data or run things silently), a local AI plain-words summary of what it really does, and risky skills blocked until explicitly allowed.
27. **Organize:** categories and tags, favorites pinned to the top of every picker, search (Ctrl K and the pickers), and per-project skill sets.
28. **Smart offers:** the companion suggests a liked skill in the moment, gently (a few times a day at most; a setting to turn it off).
29. **Make skills:** both. "Make a skill that …" drafts a SKILL.md to edit, and "save what we just did as a skill" works from a chat.
30. **Language:** keep each skill as written (no auto-translation).
