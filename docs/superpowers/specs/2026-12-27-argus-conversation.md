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

## As built (conversation builder, 2026-12-27)
- **Where it runs:** `src/lib/convo/` (lazy; `VoiceControl.tsx` installs it after start-up). The controller calls `convo.take(text, decision)` at the top of its command step; `true` means the layer handled the words. Commands still win: only a run of `greet` (or the companion's mood answer, for Argus) is treated as small talk.
- **Small talk (answers 1, 2, 4, 20):** `smalltalk.ts` matches 24 kinds of everyday phrases with plain rules (zero model calls). It ignores names ("Argus", "buddy", "bot") and fillers. "Thanks, open Spotify" splits into small talk plus the command, and the command runs. `replies.ts` holds several replies per phrase for Argus (dry British butler, "sir" by default), CRT Bot (buddy) and plain voice (neutral). Back-to-back repeats are avoided. The commonest lines are pre-rendered in the main voice and added to the quick voice's warm list. The catalog's "Hello" entry no longer catches "thank you".
- **Routing (answers 1, 6):** `classify.ts` sends each sentence to one of: command, small talk, "starts with small talk", self-help, rating, "call me …", "don't call me sir", "don't say it like that", several asks, chat, or unclear. Unclear means a clear action that nothing matched. It goes to the existing meaning ladder, which ends with "Did you mean …?" and finally "I don't have that command". Argus words the guess as "I believe you meant “…”, sir. Shall I?". Questions that the rules only nearly matched go to chat. So do plain "ask …" requests with no AI named. Both are answered in place, by voice, with no switch to the Chat page. A leading companion name ("Argus, open notepad") is stripped when that makes a command match.
- **Brain (answers 2, 7, 8, 9, 10):** `chatRun.ts` and `chatBrain.ts` pick the model per sentence: Talk's `quickModel` for chat, `hardModel` for reasoning (`route.ts` rules), and the kinds the nightly tune moved to the strong model. A slower answer says "One moment" first. Knowledge questions use Argus Mind's key-less search (`argus_search`) by default. If that returns nothing, they fall back to the offline Wikipedia. With **knowledge = offline**, they use only the Library's offline Wikipedia (`search_everything` + `library_article`). Replies are 1–2 sentences, and "tell me more" gives up to six. The last 5 minutes of conversation go into the prompt. The answer streams sentence by sentence through `talkAnswer.ts` `streamReply`, which is shared with Argus's fast answers. With Argus, Mind memory records each turn and only uses it when asked (answer 3). No Rust changes were needed.
- **Settings (answers 5, 8, 12, 13, 14):** these sit in a separate block in `argus/talk/settings.ts`: `smallTalk`, `chat`, `askBack` (sometimes / often / never), `wit` (light / lots / neutral), `multi` (all / each / first), `knowledge` (web / offline), `address` (sir / name / none) + `callName`, `signature`, `mood`, `rateReplies`. The UI is `components/argus/ConvoCard.tsx`, shown inside "Argus: talk" and as its own "Conversation" card for CRT Bot. Argus is serious, with no wit and no questions back, whenever its style is professional (a work app is in front).
- **Several asks (answer 14):** "all" runs every part through the existing chain and speaks the results as one confirm (`controller.sayAll`). "each" asks "Shall I …?" before each part. "first" runs only the first.
- **Learning (answers 15, 19):** there are no new stores. Voice control's brain (`voice3/brain.json`) gains a `chat` part (`brainShape.ts`, `learn.ts`) that holds ratings, avoided replies, the kinds moved to the strong model, misunderstood sentences and notes. "No, I meant …" still uses the existing corrections. "Good answer" / "bad answer" within 3 minutes, or a camera thumbs up or down within 30 s of a reply, is logged. The autopilot's nightly job runs `tuneChat`: a kind with at least 2 bad ratings on the quick model, and more bad than good, moves to the strong model. The weekly job writes `weeklyReport` to the self-change log and the Inbox.
- **Self-knowledge (answer 16):** "what can you do" is answered from the catalog groups (and opens the help panel). "How do I make you …" answers "Just say “…”" when the phrase runs, or else gives the closest catalog entry. A short FAQ covers its own settings.
- **Typed (answer 17):** the companion chat's typed messages get the same replies for small talk, ratings, "call me …" and self-help (`typedTake`). They are spoken unless quiet mode is on. Other typed text still goes to the chat's agent, which keeps the thread.
- **Signature touches (answer 18):** `greet.ts` gives a time-of-day greeting when the owner sits down (camera) or returns after 20 minutes or more. It greets at most once every 3 hours, never with "only when asked", and not when the morning briefing is due. Lines held while the owner was away come with it (`heldLines` + the "welcome back" line, both unused until now). Argus's "how are you" is sometimes a status quip with real Guardian readings. "Done." becomes "Consider it done, sir." (`talkRt.ts` shape). "Good night" signs off with "Good night, sir." when "sir" is the address. Argus's quiet-mode lines are now used.
- **Mood (answers 10, 11):** mood words and clear camera expressions set a mood for 10 minutes. The brain is told to be gentle. A rare offer (a break reminder or a breather timer) is rate-limited by proactivity and never made with "only when asked".
- **Also fixed:** with Argus out, "talk softer" now lowers the volume. Whisper mode answers to "talk quietly" / "whisper to me".
- **Not wired:** Mind's own `quickModel` setting. Conversation uses Talk's `quickModel` / `hardModel`, per this spec's notes.
