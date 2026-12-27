// Voice control: the long list of built-in phrasings (zero tokens). Each entry maps several natural ways of
// saying something to one step of the action registry (commands.ts). Patterns are written in a small syntax:
//   (a|b c)   one of these words or phrases       [the|my]  optional words
//   {slot}    any words, passed to the step         Text is matched lowercase, with digits for number words.
// Every entry's example must match that entry (tests/ui/voiceSmart.test.mjs checks it), and help lists them all.
import type { ArgValue, Step } from "./commands.ts";
import { calculate, convertUnits, parseDuration } from "./everyday.ts";
import { STUDIO_CATALOG } from "./studioCommands.ts";
import { MODEL_CATALOG } from "./modelSlotCommands.ts";
import { looksLikeVoiceQuery } from "./library.ts";

type Slots = Record<string, string>;
export interface CatalogEntry {
  group: string;
  describe: string;
  example: string;
  phrases: string[];
  to: (slots: Slots) => Step | null;
}

const st = (action: string, args: Record<string, ArgValue> = {}): Step => ({ action, args });
const ask = (action: string, missing: string, q: string, args: Record<string, ArgValue> = {}): Step => ({ action, args, missing, ask: q });
const go = (page: string) => st("open_page", { page });
const press = (page: string, labels: string) => st("ui_press", { page, labels });
const typeIn = (page: string, field: string, text: string) => st("ui_type", { page, field, text });
const keys = (k: string) => st("press_keys", { keys: k });
const send = (text: string) => st("send_message", { text });
const app = (name: string) => st("app_command", { name });
const voice = (what: string, value?: string) => st("voice_set", value ? { what, value } : { what });
const lib = (op: string, query?: string) => st("voice_library", query ? { op, query } : { op });
/** "this voice", "my voice": the current one. */
const which = (q: string | undefined) => (q && !/^(this|that|my|the current|my current|current)$/.test(q) ? q : undefined);

const E = (group: string, describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group, describe, example, phrases, to });

export const CATALOG: CatalogEntry[] = [
  // ---- Voice models first: their phrasings are strict (modelSlotCommands.ts) ----
  ...MODEL_CATALOG,
  // ---- Omnex pages ----
  E("Omnex pages", "Your plan limits and resets", "show my limits", ["(show|check|open) [me] [my] (limits|plan limits|usage limits|resets)"], () => go("usage")),
  E("Omnex pages", "Spending and charts", "show my spending", ["(show|check|open) [me] [my] (spending|costs|spend|charts)"], () => go("analytics")),
  E("Omnex pages", "Is an AI down? (AI status)", "is claude down", ["is (claude|chatgpt|gemini|the ai|openai|anthropic) down", "(check|show) [the] ai status"], () => go("aistatus")),
  E("Omnex pages", "This week's report", "show my weekly report", ["(show|open) [me] [my] [this weeks] weekly report", "how was my week"], () => go("report")),
  E("Omnex pages", "Disk space", "how much disk space do i have", ["how much (disk|storage|drive) space (do i have|is left|have i got)", "(show|check) [my] (disk space|drive space)"], () => go("storage")),
  E("Omnex pages", "Inbox: approvals and notifications", "check my inbox", ["(check|open|show) [my] inbox", "(any|do i have any) (approvals|notifications|messages)"], () => go("inbox")),
  E("Omnex pages", "Local models", "show my local models", ["(show|open|list) [my] (local models|home models)"], () => go("models")),
  E("Omnex pages", "Browse and download AI models", "browse ai models", ["browse [the] [ai] models", "(get|find) (a new|another) model"], () => go("aimodels")),
  E("Omnex pages", "AI skills", "browse ai skills", ["(browse|find|show) [ai] skills"], () => go("skills")),
  E("Omnex pages", "Chat history", "show my chat history", ["(show|open) [my] (chat|conversation) history", "show [me] [my] (old|past|previous) chats"], () => go("history")),
  E("Omnex pages", "What's coming next (roadmap)", "whats coming next", ["whats coming (next|soon)", "show [me] the roadmap", "whats planned"], () => go("roadmap")),
  E("Omnex pages", "What's new in Omnex", "whats new in omnex", ["whats new in omnex", "what changed in omnex", "show [me] whats new"], () => go("whatsnew")),
  E("Omnex pages", "Add an API key or AI", "add an api key", ["add [an|a] [new] (api key|key|provider|ai provider)", "connect [an|a] (ai|provider)"], () => go("connections")),
  E("Omnex pages", "Accounts", "switch accounts", ["(switch|change) [my] accounts", "switch account", "show [my] accounts"], () => go("accounts")),
  E("Omnex pages", "Your profile", "edit my profile", ["(edit|change|show) [my] profile"], () => go("profile")),
  E("Omnex pages", "Make a picture (Images)", "make an image", ["(make|create|generate|draw) (an|a) (image|picture|drawing|illustration)"], () => go("images")),
  E("Omnex pages", "Compare AIs (Multi-AI)", "compare ais", ["compare [the] (ais|models|answers|ai answers)"], () => go("multi")),
  E("Omnex pages", "Workflows", "show my workflows", ["(show|list) [me] [my] workflows"], () => go("workflows")),
  E("Omnex pages", "Schedules", "show my schedules", ["(show|list) [me] [my] (schedules|scheduled prompts)"], () => go("schedules")),
  E("Omnex pages", "Browser tasks", "open the browser agent", ["(open|start|show) [the] browser (agent|tasks)", "do (it|this|that) in the browser"], () => go("browser")),
  E("Omnex pages", "PDF reader", "read a pdf", ["(read|open) a pdf"], () => go("pdf")),
  E("Omnex pages", "Documents", "write a document", ["(write|create|start) (a|new) (document|doc)"], () => go("documents")),
  E("Omnex pages", "Voice settings", "open voice settings", ["(open|show|change) [the] voice (settings|control settings|control)"], () => go("voicecontrol")),
  E("Omnex pages", "Sync server", "check the sync server", ["(check|open|show) [the] sync [server]"], () => go("server")),
  E("Omnex pages", "Automation queue", "show the queue", ["(show|open) [me] the (queue|task queue)"], () => go("automation")),
  // ---- chat ----
  E("Chat", "Copy the last answer", "copy the last answer", ["copy [the|that] [last] (answer|reply|response)", "copy (that|the) answer"], () => st("copy_last_answer")),
  E("Chat", "Answer again", "try again", ["(regenerate|redo) [the] [last] [answer|reply|response]", "try [that] again"], () => st("regenerate")),
  E("Chat", "Summarize the chat (AI)", "summarize this chat", ["summarize (this|the) (chat|conversation)", "give me a summary [of (this|the) (chat|conversation)]"], () => send("Summarize this conversation in a few short bullet points.")),
  E("Chat", "Rename the chat", "rename this chat to trip plans", ["rename (this|the) (chat|conversation) [to] {title}", "call this (chat|conversation) {title}"], (s) => st("chat_rename", { title: s.title })),
  E("Chat", "Rename the chat (asks for the name)", "rename this chat", ["rename (this|the) (chat|conversation)"], () => ask("chat_rename", "title", "What should the chat be called?")),
  E("Chat", "Delete the chat (asks first)", "delete this chat", ["delete (this|the) (chat|conversation)"], () => st("chat_delete")),
  E("Chat", "Thumbs up on the last answer", "thumbs up", ["(thumbs up|good answer|great answer|i like that answer|like that answer)"], () => press("chat", "Thumbs up")),
  E("Chat", "Thumbs down on the last answer", "thumbs down", ["(thumbs down|bad answer|that was wrong|that answer was wrong)"], () => press("chat", "Thumbs down")),
  E("Chat", "Web research on or off", "turn on web research", ["(turn on|turn off|use|enable|disable|toggle) web (research|search)", "research the web"], () => press("chat", "Web research")),
  E("Chat", "Voice mode (hands-free chat)", "start voice mode", ["(start|open|turn on|stop|close|turn off) voice mode", "lets talk"], () => press("chat", "Voice mode")),
  E("Chat", "Attach files", "attach a file", ["attach (a|some) (file|files)", "add [an] attachment"], () => press("chat", "Attach files")),
  E("Chat", "Improve the prompt", "improve my prompt", ["improve (my|the|this) (prompt|message)"], () => press("chat", "Improve prompt")),
  E("Chat", "Explain more simply (AI)", "explain that simpler", ["explain (that|it) (simpler|more simply|like im 5|like i am 5)", "simplify (that|it)"], () => send("Explain your last answer more simply.")),
  E("Chat", "Keep going (AI)", "keep going", ["(continue|keep going|go on|tell me more)"], () => send("Continue.")),
  E("Chat", "Make it shorter (AI)", "make it shorter", ["make (it|that) shorter", "(shorter|tldr|too long)"], () => send("Make your last answer shorter.")),
  E("Chat", "Make it longer (AI)", "make it longer", ["make (it|that) (longer|more detailed)", "more (detail|details)"], () => send("Expand your last answer with more detail.")),
  E("Chat", "Translate the answer (AI)", "translate that to spanish", ["translate (that|it|this) (to|into) {lang}"], (s) => send(`Translate your last answer into ${s.lang}.`)),
  E("Chat", "Turn it into a list (AI)", "make it a list", ["(make|turn) (it|that) (a|into a) (list|bullet list)", "(make|turn) (it|that) into bullet points", "bullet points"], () => send("Rewrite your last answer as bullet points.")),
  // ---- Code ----
  E("Code", "New coding session", "new coding session", ["(new|start a|start a new|open a new) (code|coding) session"], () => press("code", "New session|New|Start")),
  E("Code", "Allow the agent's request (asks first)", "allow it", ["(allow|approve) (it|that|this|the request|the action)"], () => press("code", "Allow")),
  E("Code", "Deny the agent's request", "deny it", ["(deny|reject|decline) (it|that|this|the request)"], () => press("code", "Deny")),
  E("Code", "Keep going on another AI", "keep going on another ai", ["keep going on (another|a different) (ai|model)"], () => press("code", "Keep going on another AI")),
  E("Code", "Stop the agent's turn", "stop this turn", ["stop (this|the) turn", "stop the agent"], () => press("code", "Stop this turn")),
  E("Code", "Review the changes", "review the changes", ["(review|show) [the|my] changes", "show [me] the diff"], () => press("code", "Review")),
  E("Code", "Commit the changes (asks first)", "commit the changes", ["commit [the|my|these] changes"], () => press("code", "Commit")),
  E("Code", "Merge (asks first)", "merge it", ["merge (it|this|the changes|now)"], () => press("code", "Merge now|Merge")),
  E("Code", "Check again", "check again", ["check (again|now)", "run the checks [again]"], () => press("code", "Check now")),
  E("Code", "Open the session in a terminal", "open it in a terminal", ["open (it|this|the session) in [a] terminal"], () => press("code", "Open in terminal (the CLI, resumed)")),
  E("Code", "Session board", "show the session board", ["(show|open) [the] session board"], () => press("code", "Session board")),
  E("Code", "Side chat on this session", "open a side chat", ["(open|start) a side chat"], () => press("code", "Side chat: a fork of this session")),
  E("Code", "Delete the session (asks first)", "delete this session", ["delete (this|the) [code] session"], () => press("code", "Delete this session")),
  E("Code", "Run the tests (asks first)", "run the tests", ["run [the|all] tests", "test it"], () => st("code_send", { text: "Run the tests and fix any failures." })),
  // ---- notes ----
  E("Notes", "Read your newest notes", "read my notes", ["read [me] my (notes|latest notes|last note|newest note)", "what are my notes"], () => st("read_notes")),
  E("Notes", "Search your notes", "search my notes for groceries", ["search [my] notes for {q}", "find {q} in my notes"], (s) => typeIn("notes", "Search notes", s.q)),
  E("Notes", "New checklist", "new checklist", ["(new|start a|make a) (checklist|to do list|todo list)"], () => press("notes", "A new checklist")),
  E("Notes", "Delete your newest note (asks first)", "delete my last note", ["delete (my|the) (last|latest|newest) note"], () => st("delete_last_note")),
  // ---- library, learn, installs ----
  E("Library and installs", "Search the library", "search the library for chess", ["search the library for {q}", "find {q} in the library"], (s) => typeIn("library", "Search the library", s.q)),
  E("Library and installs", "Pause the library downloads", "pause the downloads", ["pause [the|my|all] (download|downloads)"], () => press("library", "Pause")),
  E("Library and installs", "Topics for the AI to learn", "learn about rust", ["learn about {q}", "teach the ai about {q}"], (s) => typeIn("library", "Topics to learn", s.q)),
  E("Library and installs", "Check what's installed", "check my installs", ["check (my|the) installs [again]", "whats installed"], () => st("installs_check")),
  E("Library and installs", "Search the installs", "search installs for godot", ["search [the] installs for {q}", "find {q} in installs"], (s) => typeIn("installs", "Search installs", s.q)),
  E("Library and installs", "Get the free natural voice", "get the natural voice", ["(get|install|download|set up) the natural voice"], () => app("natural_voice")),
  // ---- automation ----
  E("Automation", "Turn automation back on", "resume automation", ["(resume|unpause|turn on|start) [the] (automation|automations|queue)"], () => st("resume_automation")),
  E("Automation", "What's running", "whats running", ["(whats|what is) running", "(show|any) running tasks", "whats in the queue"], () => st("automation_status")),
  // ---- usage questions ----
  E("Usage questions", "How much AI you used today", "how much have i used today", ["how much (have i|did i) (use|used|spend|spent) today", "how much ai (have i used|did i use) today", "(whats|what is) my usage [today]", "how many tokens (have i used|did i use) today"], () => st("usage_today")),
  E("Usage questions", "Spending this month", "how much have i spent this month", ["how much (have i|did i) (spent|spend) [this month]", "whats my budget", "how much budget is left"], () => st("usage_today")),
  E("Usage questions", "When your limits reset", "when does my claude limit reset", ["when (does|do|will) my {provider} (limit|limits) reset", "how much {provider} (is left|do i have left)"], (s) =>
    /claude|chatgpt|codex|gemini|openai|gpt/.test(s.provider) ? st("limit_reset", { provider: s.provider }) : null),
  E("Usage questions", "When all your limits reset", "when do my limits reset", ["when (does|do|will) my (limit|limits) reset", "how much (is left|do i have left) on my plan"], () => st("limit_reset")),
  // ---- Omnex window and settings ----
  E("Omnex window", "Full screen on or off", "full screen", ["[go|toggle|enter|exit|leave] full screen", "fullscreen"], () => app("fullscreen")),
  E("Omnex window", "A new Omnex window", "open a new window", ["(open|new) [a] [new] [omnex] window"], () => app("new_window")),
  E("Omnex window", "Quick entry box", "open quick entry", ["(open|show) [the] quick (entry|box|ask)"], () => app("quick_entry")),
  E("Omnex window", "Wallboard (second screen)", "open the wallboard", ["(open|show) [the] wallboard"], () => app("wallboard")),
  E("Omnex window", "The tutorial", "start the tutorial", ["(start|show|open) [me] the (tutorial|tour)", "how do i use omnex"], () => app("tutorial")),
  E("Omnex window", "Report a bug or send feedback", "report a bug", ["(report a bug|send feedback|give feedback|report a problem)"], () => app("feedback")),
  E("Omnex window", "Hide or show the menu", "hide the menu", ["(hide|show|collapse|expand|toggle) the (menu|sidebar|side panel)"], () => app("toggle_menu")),
  E("Omnex window", "Check for Omnex updates", "check for updates", ["check for [omnex] updates", "is there an update"], () => app("check_updates")),
  E("Omnex window", "Send files to your phone (asks first)", "send files to my phone", ["send [some] files to my phone"], () => app("send_files_to_phone")),
  // ---- voice ----
  E("Voice", "Speak faster", "speak faster", ["(speak|talk) (faster|quicker)", "speed up [your|the] voice"], () => voice("faster")),
  E("Voice", "Speak slower", "speak slower", ["(speak|talk) (slower|more slowly)", "slow down [your|the] voice"], () => voice("slower")),
  E("Voice", "A female voice", "use a female voice", ["(use|switch to) a (female|womans|woman) voice"], () => voice("voice_female")),
  E("Voice", "A male voice", "use a male voice", ["(use|switch to) a (male|mans|man) voice"], () => voice("voice_male")),
  E("Voice", "A British voice", "use a british voice", ["(use|switch to) a british [female] voice"], () => voice("voice_british_female")),
  E("Voice", "A British male voice", "use a british male voice", ["(use|switch to) a british (male|man) voice"], () => voice("voice_british_male")),
  E("Voice", "Change the wake phrase", "change the wake word to jarvis", ["(change|set) [the|your] wake (word|phrase) to {value}", "call yourself {value}"], (s) => voice("wake_phrase", s.value)),
  E("Voice", "Turn voice control off", "turn off voice control completely", ["(turn off|disable) voice control (completely|entirely|for good)"], () => voice("off")),
  // ---- voice library ----
  E("Voice library", "Open the voice library", "open the voice library", ["(open|show) [me] [the|my] voice library", "voice library", "browse [the|all] [the] voices"], () => lib("open")),
  E("Voice library", "The next voice", "next voice", ["[the] next voice", "(try|use|switch to|pick) (another|a different|the next) voice", "(another|different) voice"], () => lib("next")),
  E("Voice library", "The previous voice", "previous voice", ["[the] previous voice", "(go back to|use|switch to) the (previous|last) voice", "last voice"], () => lib("previous")),
  E("Voice library", "Say which voices there are", "list voices", ["(list|name) [me] [the|my|all] [the] [available] voices", "(what|which) voices (do you have|are there|can you use|are available|can i use)"], () => lib("list")),
  E("Voice library", "Preview a voice", "preview the noir voice", ["(preview|sample|demo) [the|a] {query} voice", "(preview|sample|demo) voice", "(play|hear) [me] [a] (sample|preview) of the {query} voice", "what does (the|my|this) {query} voice sound like", "what does (this|my|the current) voice sound like", "(let me hear|play) the {query} voice"], (s) => lib("preview", which(s.query))),
  E("Voice library", "Add a voice to favorites", "favorite this voice", ["(favorite|favourite|star) [the] {query} voice", "add [the] {query} voice to [my] (favorites|favourites)"], (s) => lib("favorite", which(s.query))),
  E("Voice library", "Remove a voice from favorites", "unfavorite this voice", ["(unfavorite|unfavourite|unstar) [the] {query} voice", "remove [the] {query} voice from [my] (favorites|favourites)"], (s) => lib("unfavorite", which(s.query))),
  E("Voice library", "Switch to a voice by name or style", "switch to the storyteller voice", ["(switch to|change to|use|try|pick|select|choose) [the|a|an] {query} voice", "(switch|change|set) [the|your|my] voice to [the|a] {query}"], (s) => (which(s.query) ? lib("use", s.query) : null)),
  E("Voice library", "Switch to a character voice", "use the british assistant", ["(switch to|use|change to) the {query}"], (s) => (looksLikeVoiceQuery(s.query) ? lib("use", s.query) : null)),
  E("Voice", "Undo the last action", "undo that", ["undo [that|it|the last (thing|action|command)]"], () => st("undo")),
  E("Voice", "Do it again", "do that again", ["do (it|that) again", "again", "repeat [the] last command", "(one|1) more time"], () => st("repeat")),
  E("Voice", "Make voice commands from your apps and projects", "find new voice commands", ["(update|refresh|rescan) [my|the] voice commands [now]", "(find|make|scan for) new voice commands"], () => st("voice_update_commands")),
  E("Voice", "Your custom commands", "list my custom commands", ["(list|show) [me] my (custom commands|own commands|shortcuts|macros|voice shortcuts)"], () => st("macro_list")),
  E("Voice", "Rename the custom command you just made", "call it focus instead", ["call (it|that|this) {phrase} instead", "rename (it|that|this) to {phrase}"], (s) => st("macro_rename", { phrase: s.phrase })),
  E("Voice", "Forget a custom command (asks first)", "forget the command work mode", ["(forget|delete) [the] [custom] command {phrase}"], (s) => st("macro_delete", { phrase: s.phrase })),
  // ---- everyday ----
  E("Everyday", "The time", "what time is it", ["what time is it", "(whats|what is) the time", "[tell me] the time"], () => st("tell_time")),
  E("Everyday", "Today's date", "whats the date", ["(whats|what is) (the date|todays date|the day)", "what day is it [today]", "whats today"], () => st("tell_date")),
  E("Everyday", "A timer", "set a timer for 5 minutes", ["(set|start) a timer for {duration}", "timer for {duration}", "{duration} timer"], (s) => (parseDuration(s.duration) ? st("timer", { duration: s.duration }) : null)),
  E("Everyday", "A timer (asks how long)", "set a timer", ["(set|start) a timer"], () => ask("timer", "duration", "For how long?")),
  E("Everyday", "A reminder", "remind me to stretch in 20 minutes", ["remind me to {text} in {duration}", "remind me in {duration} to {text}"], (s) => (parseDuration(s.duration) ? st("reminder", { text: s.text, duration: s.duration }) : null)),
  E("Everyday", "A reminder (asks when)", "remind me to call mom", ["remind me to {text}"], (s) => ask("reminder", "duration", "In how long?", { text: s.text })),
  E("Everyday", "Cancel timers", "cancel my timers", ["(cancel|stop|clear) (the|my|all) (timer|timers|reminder|reminders|alarm|alarms)"], () => st("timers_cancel")),
  E("Everyday", "Time left on timers", "how much time is left", ["how (much time|long) is left [on (the|my) timer]"], () => st("timers_status")),
  E("Everyday", "A sum", "calculate 15 percent of 80", ["(calculate|compute|work out) {expr}"], (s) => (calculate(s.expr) !== null ? st("calc", { expr: s.expr }) : null)),
  E("Everyday", "Convert units", "convert 5 miles to km", ["convert {q}", "how many {a} (are in|in|is in) {b}"], (s) => {
    const q = s.q ?? `how many ${s.a} in ${s.b}`;
    return convertUnits(q) ? st("convert", { query: q }) : null;
  }),
  E("Everyday", "Flip a coin", "flip a coin", ["flip a coin", "heads or tails", "toss a coin"], () => st("random", { kind: "coin" })),
  E("Everyday", "Roll a die", "roll a die", ["roll a (die|dice)", "roll the (die|dice)"], () => st("random", { kind: "die" })),
  E("Everyday", "A random number", "pick a number between 1 and 10", ["pick a [random] number between {min} and {max}", "pick a random number"], (s) => st("random", s.min ? { kind: "number", min: s.min, max: s.max } : { kind: "number" })),
  E("Everyday", "What's on this page", "whats on my screen", ["(whats|what is) on (my|the) screen", "describe (my|the) screen", "what am i looking at"], () => st("describe_screen")),
  // "Thank you" is not a hello: thanks and other small talk get their own replies (lib/convo, owner 2026-12-27).
  E("Everyday", "Hello", "hello", ["(hello|hi there|good morning|good afternoon|good evening)"], () => st("greet")),
  // ---- the computer: extras ----
  E("Computer", "Maximum volume", "max volume", ["(max|maximum|full) volume", "turn it all the way up"], () => st("volume", { op: "set", level: "100" })),
  E("Computer", "Half volume", "half volume", ["half volume", "volume [to] half"], () => st("volume", { op: "set", level: "50" })),
  E("Computer", "File Explorer", "open file explorer", ["(open|show) [the] (file explorer|explorer|my files)"], () => st("open_app", { name: "file explorer" })),
  E("Computer", "Task Manager", "open task manager", ["(open|show) [the] task manager"], () => st("open_app", { name: "task manager" })),
  E("Computer", "Close the browser tab (asks first)", "close this tab", ["close (this|the) tab"], () => keys("ctrl+w")),
  E("Computer", "Reopen the closed tab (asks first)", "reopen the closed tab", ["(reopen|restore|bring back) [the] [last] closed tab"], () => keys("ctrl+shift+t")),
  E("Computer", "Next tab (asks first)", "next tab", ["(next|switch) tab"], () => keys("ctrl+tab")),
  E("Computer", "Previous tab (asks first)", "previous tab", ["(previous|last) tab"], () => keys("ctrl+shift+tab")),
  E("Computer", "Copy in the app (asks first)", "copy that", ["copy (that|this|it|the selection)"], () => keys("ctrl+c")),
  E("Computer", "Paste in the app (asks first)", "paste", ["paste [it|that|here]"], () => keys("ctrl+v")),
  E("Computer", "Select all (asks first)", "select all", ["select (all|everything)"], () => keys("ctrl+a")),
  E("Computer", "Save the file (asks first)", "save the file", ["save (the|this) (file|document)", "save it"], () => keys("ctrl+s")),
  E("Computer", "Undo in the app (asks first)", "undo in the app", ["undo in (the|this) (app|program)"], () => keys("ctrl+z")),
  E("Computer", "Find on the page (asks first)", "find on the page", ["find on [the|this] page"], () => keys("ctrl+f")),
  E("Computer", "Print (asks first)", "print this", ["print (this|it|the page)"], () => keys("ctrl+p")),
  E("Computer", "Refresh the browser page (asks first)", "refresh the browser", ["(refresh|reload) the (browser|web page|website)"], () => keys("f5")),
  E("Computer", "Snap the window left or right (asks first)", "snap this window left", ["snap [this|the] [window] {side}"], (s) => (s.side === "left" || s.side === "right" ? keys(`win+${s.side}`) : null)),
  E("Computer", "Switch windows (asks first)", "switch windows", ["(switch|flip) (windows|between windows)", "alt tab"], () => keys("alt+tab")),
  E("Computer", "Control Panel", "open control panel", ["(open|show) [the] control panel"], () => st("open_app", { name: "control panel" })),
  // ---- Voice Studio (studioCommands.ts) ----
  ...STUDIO_CATALOG,
];

// ---------- the pattern compiler ----------

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === " " && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** "a|b (c|d)" -> ["a", "b (c|d)"]: only top-level bars separate alternatives. */
function splitAlts(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "|" && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^$\\]/g, "\\$&");

function tokRe(tok: string): string {
  if (/^\{\w+\}$/.test(tok)) return `(?<${tok.slice(1, -1)}>.+?)`;
  if (tok.startsWith("(") || tok.startsWith("[")) {
    const inner = splitAlts(tok.slice(1, -1)).map((alt) => splitTop(alt).map(tokRe).join(" ")).join("|");
    return `(?:${inner})`;
  }
  return esc(tok);
}

/** "(show|check) [my] limits" -> a regex for the whole sentence. */
export function compilePhrase(p: string): RegExp {
  let re = "";
  let atStart = true;
  for (const tok of splitTop(p.trim())) {
    const optional = tok.startsWith("[");
    const body = tokRe(tok);
    if (optional) re += atStart ? `(?:${body} )?` : `(?: ${body})?`;
    else {
      re += atStart ? body : ` ${body}`;
      atStart = false;
    }
  }
  return new RegExp(`^${re}$`);
}

let compiled: { e: CatalogEntry; res: RegExp[] }[] | null = null;
/** Companion: its phrase table loads after start-up (companionCommands.ts) and goes in before the Chat group. */
export function addCatalog(entries: CatalogEntry[]) {
  const at = CATALOG.findIndex((e) => e.group === "Chat");
  CATALOG.splice(at < 0 ? CATALOG.length : at, 0, ...entries.filter((e) => !CATALOG.includes(e)));
  compiled = null;
}
const table = () => (compiled ??= CATALOG.map((e) => ({ e, res: e.phrases.map(compilePhrase) })));

/** Teaching a custom command: "when I say work mode, open VS Code and open Chrome". */
const TEACH = /^when i say ["“']?(.+?)["”']?[, ]+(?:then |please |you should |do |go and )?((?:open|launch|start|go|switch|take|search|turn|set|play|pause|show|close|minimize|maximize|new|run|type|press|mute|volume|lock|read|google|create|make).+)$/i;

/** A catalog step for what was said (`n` normalized, `s` with casing), or null. */
export function matchCatalog(n: string, s: string): Step | null {
  const teach = s.replace(/[.!?]+$/, "").match(TEACH);
  if (teach) return st("macro_create", { phrase: teach[1].trim().toLowerCase(), commands: teach[2].trim() });
  for (const { e, res } of table()) {
    for (const re of res) {
      const m = n.match(re);
      if (!m) continue;
      const slots: Slots = {};
      for (const [k, v] of Object.entries(m.groups ?? {})) if (v !== undefined) slots[k] = v.trim();
      const out = e.to(slots);
      if (out) return out;
    }
  }
  return null;
}

/** Help: every catalog entry with its group and an example. */
export function catalogHelp(): { group: string; describe: string; example: string }[] {
  return CATALOG.map(({ group, describe, example }) => ({ group, describe, example }));
}
