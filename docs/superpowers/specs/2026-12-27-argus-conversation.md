# Smarter conversation for Argus, CRT Bot and Omnex voice (owner's 20 answers, 2026-12-27)

**Purpose:** Record the owner's decisions for real conversation and small talk.

**EX:** Common phrases such as "thank you" get instant canned replies. Everything else that is not a command goes to the local brain, and the model is picked per sentence. Argus speaks as a dry, witty British butler. CRT Bot keeps its buddy style. Corrections are remembered.

## The problem today
- "thank you" maps to the same reply as "hello" (`src/lib/voice/catalog.ts`, the "Hello" entry with `st("greet")`).
- Longer phrasings ("thanks Argus, that's great") match no command. The controller then says "I don't have that command" (`src/lib/voice/controller.ts` ~line 820).

## Answers
| # | Topic | Decision |
|---|---|---|
| 1 | Non-commands | **Both**: instant canned replies for common phrases (thanks → "You're welcome"), and the local AI brain for everything else. "I don't have that command" only when an action was clearly asked for. |
| 2 | Reply speed | **Smart picks per sentence**: basics are instant (< 0.5 s, pre-rendered audio). Simple chat goes to the fast model (qwen3:1.7b, < 1 s). Questions that need thinking go to Qwen4 (qwen4:35b-a3b, 2–5 s), and Argus says "One moment" first. |
| 3 | Memory | **Remember, never bring up**: key facts go into Mind memory on this PC. They are used only when the owner asks ("what did I tell you about…"). |
| 4 | Personality | **JARVIS: dry British wit** for Argus. |
| 5 | Two-way talk | Setting with all 3 (sometimes asks back / often / only answers). **Default: sometimes**, at most one question per reply. |
| 6 | Not understood | **Best guess and check**: "I believe you meant opening Spotify. Shall I?" Chat simply gets a natural reply. |
| 7 | Follow-ups | **Within a conversation**: the last few minutes are context, so "it", "that" and "do that again" work. |
| 8 | Knowledge | **Default: web search allowed** (looks things up online when needed). **Backup choice** (setting): the local AI first, checked against the offline Wikipedia, with no internet. |
| 9 | Reply length | **Short, more if asked**: 1–2 sentences; "tell me more" gives the long version. |
| 10 | Mood | **Yes, gently**: notices mood from voice, words and the camera (if on), adjusts tone, and occasionally offers help. It never nags. |
| 11 | Starts chats | Follows the existing **proactivity** setting (matters / very / asked). |
| 12 | Form of address | Setting (sir / first name / nothing; "call me …" by voice). **Default: "sir"**. |
| 13 | Opinions and wit | Setting with all 3 (light wit / lots / neutral). **Default: light wit**, serious while working or when something is wrong. |
| 14 | Several asks in one sentence | Setting with all 3 (do all with one confirm / ask before each / only the first). **Default: do all, one confirm**: "Lights blue, Spotify open, reminder set for six." |
| 15 | Learning | **Remember fixes**: "no, I meant…" and "don't say it like that" are saved on this PC and used from then on. |
| 16 | Self-help | **Full self-knowledge**: it knows its commands, settings and the Argus guide, and teaches by voice ("how do I make you dim the lights?"). |
| 17 | Typing | **Both, same brain**: typed messages get the same replies, spoken unless quiet mode is on. |
| 18 | Signature touches | All four: time-of-day greeting when the owner sits down (camera) or wakes the PC; status quips ("All systems nominal."); styled acknowledgements ("Right away.", "Consider it done."); "Good night, sir." with dimming or sleep. |
| 19 | Tuning | **Both**: "good answer" / "bad answer" (or thumbs up/down by camera) logged locally, the nightly autopilot tunes replies and model choice, plus a weekly report of misunderstood phrases. |
| 20 | Who gets it | **Everyone, own personality**: the same smart brain for Argus, CRT Bot and plain Omnex voice. Argus is the JARVIS-style butler; CRT Bot keeps its playful buddy style. |

## Notes
- Answer 8 uses the internet by default. This departs from the all-local north star at the owner's explicit choice, and the offline choice stays one setting away.
- Brain models: the Argus Talk defaults `quickModel` qwen3:1.7b and `hardModel` qwen4:35b-a3b (`src/lib/argus/talk/settings.ts`).
