// Argus JARVIS brain, Task 3: the reflex layer and routing (commands out of sight), plus 120+ natural phrasings
// with the ability they need first. Coverage: that ability must be in the set the brain offers the model.
// Run: node --test tests/ui/brainRouting.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isReflex, routeFor } from "../../src/lib/voice/v3/reflex.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { bestByWords, pickAbilities } from "../../src/lib/argus/brain/pick.ts";
import { resolve, splitApps } from "../../src/lib/voice/v3/resolve.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const all = allAbilities();
const ON = { brain: true, shortcuts: true };

/** [what the owner says, the ability needed first] */
const CASES = [
  ["crank it", "change_volume"], ["turn the music down a bit", "change_volume"], ["its way too loud", "change_volume"], ["i cant hear anything make it louder", "change_volume"],
  ["pump it up", "change_volume"], ["lower the sound please", "change_volume"], ["set the volume to 35", "set_volume"], ["put the sound at 60 percent", "set_volume"],
  ["kill the sound", "mute_sound"], ["silence everything", "mute_sound"], ["pause the music", "media_control"], ["skip this song", "media_control"],
  ["go back a song", "media_control"], ["hold the music for a sec", "media_control"], ["unpause it", "media_control"], ["play some lo-fi", "play_music"],
  ["put on some daft punk", "play_music"], ["i want to listen to the weeknd", "play_music"], ["play my workout playlist on spotify", "play_music"], ["play the new mrbeast video on youtube", "play_music"],
  ["queue up bohemian rhapsody", "spotify_queue"], ["add blinding lights to the queue", "spotify_queue"], ["i love this song save it", "spotify_like"], ["shuffle my music", "spotify_shuffle"],
  ["whats this song", "whats_playing"], ["who sings this", "whats_playing"], ["open my game project", "open_project"], ["open roveplay", "open_app"],
  ["fire up spotify", "open_app"], ["launch steam", "open_app"], ["boot up blender for me", "open_app"], ["start discord", "open_app"],
  ["get vs code going", "open_app"], ["switch to chrome", "focus_app"], ["bring up discord", "focus_app"], ["go back to my code editor", "focus_app"],
  ["close spotify", "close_app"], ["quit discord", "close_app"], ["get rid of this window", "close_app"], ["kill chrome", "close_app"],
  ["close everything but chrome", "close_other_windows"], ["clean up my screen", "close_other_windows"], ["minimize chrome", "window_control"], ["make this window full size", "window_control"],
  ["snap discord to the left side", "snap_window"], ["put chrome on the right side", "snap_window"], ["show me the desktop", "show_desktop"], ["hide everything", "show_desktop"],
  ["whats open right now", "list_open_apps"], ["how many chrome windows do i have open", "list_open_apps"], ["is it gonna rain", "weather"], ["do i need an umbrella today", "weather"],
  ["hows the weather in chicago", "weather"], ["is it cold outside", "weather"], ["whats the forecast for tomorrow", "weather"], ["should i bring a jacket", "weather"],
  ["am i free tomorrow at 3", "calendar"], ["whats on my schedule friday", "calendar"], ["do i have any meetings today", "calendar"], ["whats new", "whats_new"],
  ["what did i miss", "whats_new"], ["catch me up", "whats_new"], ["anything new today", "whats_new"], ["set a timer for 10 minutes", "set_timer"],
  ["ring me in 20 minutes", "set_timer"], ["start a countdown for pizza 12 minutes", "set_timer"], ["remind me to stretch in an hour", "set_reminder"], ["dont let me forget to call mom in 30 minutes", "set_reminder"],
  ["nudge me about the laundry in 45 minutes", "set_reminder"], ["cancel the timer", "cancel_timers"], ["how much time is left on my timer", "timers_status"], ["write down buy milk", "save_note"],
  ["make a note that the meeting moved to thursday", "save_note"], ["jot this down call the dentist", "save_note"], ["read my notes", "read_notes"], ["how is my pc doing", "pc_status"],
  ["why is my computer so slow", "pc_status"], ["is my gpu running hot", "pc_status"], ["how much disk space do i have", "pc_status"], ["is the cpu working hard", "pc_status"],
  ["take a screenshot", "take_screenshot"], ["capture the screen", "take_screenshot"], ["lock the computer im leaving", "lock_pc"], ["open bluetooth settings", "open_windows_settings"],
  ["take me to the wifi settings", "open_windows_settings"], ["open my downloads folder", "open_folder"], ["show me my documents", "open_folder"], ["open what i just downloaded", "open_latest_download"],
  ["where did i put my resume", "find_file"], ["find the file called budget", "find_file"], ["open the budget spreadsheet", "open_file"], ["make a new folder called ideas on the desktop", "create_folder"],
  ["google how tall is mount everest", "web_search"], ["search youtube for lofi beats", "web_search"], ["go to reddit", "open_website"], ["open gmail", "open_website"],
  ["order me a pizza", "open_website"], ["who won the game last night", "web_lookup"], ["whats the price of bitcoin online", "web_lookup"], ["who was napoleon", "wiki_lookup"],
  ["tell me about the eiffel tower", "wiki_lookup"], ["how tall is the empire state building", "wiki_lookup"], ["whats the capital of australia", "wiki_lookup"], ["what is a black hole", "wiki_lookup"],
  ["what did i write about the gpu in my notes", "search_my_stuff"], ["whats in my project readme", "search_my_stuff"], ["find where i wrote about the save system", "search_my_stuff"], ["remember my favorite color is green", "remember"],
  ["keep in mind i like my coffee black", "remember"], ["whats my favorite color", "recall"], ["do you remember what i told you about my sister", "recall"], ["forget that", "forget"],
  ["undo that", "undo_last"], ["take that back", "undo_last"], ["put it back the way it was", "undo_last"], ["open settings in omnex", "open_omnex_page"],
  ["take me to the code page", "open_omnex_page"], ["show pc details", "show_panel"], ["bring up my reminders panel", "show_panel"], ["hide the panel", "hide_panel"],
  ["hud on", "full_hud"], ["turn on the camera so you can watch me", "camera_power"], ["use hand control", "hands_on_screen"], ["whats 15 percent of 80", "calculate"],
  ["how much is 12 times 7", "calculate"], ["convert 5 miles to km", "convert_units"], ["what did i work on yesterday", "day_log"], ["when did i last play valorant", "day_log"],
  ["tell the coding agent to run the tests", "tell_code_agent"], ["open the code session about the login bug", "open_code_session"], ["switch omnex to dark mode", "set_theme"], ["start a new chat about dinner ideas", "new_chat"],
];

test("at least 120 natural phrasings, and each one's ability is offered to the model", () => {
  assert.ok(CASES.length >= 120, `${CASES.length} cases`);
  const missing = [];
  for (const [said, want] of CASES) {
    assert.ok(all.some((a) => a.name === want), `no ability ${want}`);
    if (!pickAbilities(said, all).some((a) => a.name === want)) missing.push(`${said} → ${want}`);
  }
  assert.deepEqual(missing, []);
});

test("none of them is a reflex: they all go to the brain", () => {
  for (const [said] of CASES) {
    if (isReflex(said)) continue;
    assert.equal(routeFor(said, { kind: "none" }, ON), "brain", said);
  }
});

test("the deterministic word picker alone gets most of them right (the model does the rest)", () => {
  const right = CASES.filter(([said, want]) => bestByWords(said, all)?.name === want).length;
  assert.ok(right / CASES.length >= 0.7, `${right}/${CASES.length}`);
});

test("the reflex layer: short whole commands that must answer instantly", () => {
  for (const t of ["stop", "cancel", "never mind", "shut up", "mute", "unmute", "mute the sound", "volume up", "volume down", "louder", "quieter", "volume 40", "set the volume to 40 percent", "hands on", "hands off", "camera on", "turn off the camera", "stop listening", "go to sleep", "yes", "no", "Argus, stop", "stop please"])
    assert.ok(isReflex(t), t);
  for (const t of ["I told him to stop listening to that song", "turn the music down and open RovePlay", "crank it", "stop the music in five minutes", "can you mute discord for me", "what's the volume at", "set a timer", "yes I want to open spotify"])
    assert.ok(!isReflex(t), t);
});

test("routing: exact built-ins run at once (instant shortcuts); fuzzy, several asks or nothing go to the brain", () => {
  const run = (via) => ({ kind: "run", via });
  assert.equal(routeFor("open spotify", run("built-in"), ON), "reflex");
  assert.equal(routeFor("work mode", run("your command “work mode”"), ON), "reflex", "the owner's own command still wins");
  assert.equal(routeFor("open spotify", run("built-in"), { brain: true, shortcuts: false }), "brain");
  assert.equal(routeFor("make it brighter", run("synonym"), ON), "brain");
  assert.equal(routeFor("open spotify and turn it up", run("built-in, several"), ON), "brain");
  assert.equal(routeFor("open spotify and discord", run("built-in"), ON), "brain");
  assert.equal(routeFor("is it gonna rain", { kind: "none" }, ON), "brain");
  assert.equal(routeFor("is it gonna rain", { kind: "none" }, { brain: false, shortcuts: true }), "old", "the brain off: the older path");
  assert.equal(routeFor("stop", run("built-in"), { brain: false, shortcuts: false }), "reflex");
});

// Owner, live test 2026-12-28: "Open Notepad and Spotify" opened nothing ("no app called 'notepad and spotify'").
const APPS = ["Notepad", "Spotify", "Discord", "Google Chrome"];
const ctx = { brain: emptyBrain(), memory: { lastApp: null, lastSite: null }, macros: [], learned: emptyStore(), apps: APPS };
test("several apps in one sentence go to the brain, and the built-in never opens 'X and Y' as one app", () => {
  for (const said of ["open notepad and spotify", "open notepad, spotify and discord", "close notepad and open spotify", "open notepad and type hello"]) {
    const d = resolve(said, ctx);
    assert.equal(routeFor(said, d, { ...ON, apps: APPS }), "brain", said);
    if (d.kind === "run") assert.ok(!d.steps.some((s) => / and |,/.test(String(s.args.name ?? ""))), `${said}: ${JSON.stringify(d.steps)}`);
  }
  const two = resolve("open notepad and spotify", ctx);
  assert.equal(two.kind, "run");
  assert.deepEqual(two.steps.map((s) => s.args.name), ["notepad", "spotify"], "with the brain off, both still open");
  assert.deepEqual(splitApps({ action: "open_app", args: { name: "notepad, spotify and discord" } }).map((s) => s.args.name), ["notepad", "spotify", "discord"]);
  assert.equal(splitApps({ action: "open_app", args: { name: "notepad and type hello" } }).length, 1, "another kind of request is left alone");
  assert.equal(splitApps({ action: "open_app", args: { name: "Command and Conquer" } }, ["Command and Conquer"]).length, 1, "an app with that exact name");
});
