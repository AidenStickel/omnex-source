// "Say it plainer" (Argus Brain 2, step 1.4): everyday wordings turned into the built-in phrase they mean, with plain
// rules and no model call. The fixed phrases stay exact, so politeness ("could you just …"), questions about the time,
// weather and timers, and roundabout wishes ("it's too dark in here") used to go to chat. A rewrite only counts when
// the normal matcher runs it, so apps, protocols, colors and effects are checked against what this PC has.
//   plainer(text)  the candidates, best first; pick(text, d, decide) the first that runs, or null.
// Runs on a sentence nothing matched, and on one a catch-all took ("open up my downloads" → an app called downloads).
// Loaded with the conversation layer (lazy). Pure: tests/ui/plainer.test.mjs.
import { numberWordsToDigits } from "../everyday.ts";
import { normalize } from "../text.ts";
import { checkAppName, type Decision } from "../v3/resolve.ts";

const START = /^(?:(?:um+|uh+|er+|like|hey|ok|okay|so|well|yo|alright|please|actually|just|quickly|maybe|hold on|hang on|wait|omnex|argus|buddy)\s+|(?:can|could|would|will) (?:you|we)(?: please| just| quickly| maybe| kindly| like| go ahead and)*\s+|(?:i want|i need|i would like|id like|i wanna) (?:you )?to\s+|(?:go ahead and|do me a favor and|be a dear and|help me)\s+)+/;
const END = /(?:\s+(?:for me|please|thanks|thank you|real quick|quickly|right now|now|if you can|if you could|if you dont mind|will you|would you|buddy|argus))+$/;
const GERUND: Record<string, string> = { opening: "open", closing: "close", turning: "turn", playing: "play", pausing: "pause", starting: "start", stopping: "stop", setting: "set", switching: "switch", muting: "mute", minimizing: "minimize", maximizing: "maximize", launching: "launch", skipping: "skip", dimming: "dim", taking: "take", showing: "show", making: "make", putting: "put", reminding: "remind", moving: "move" };

/** Without the politeness and fillers around it: "um could you like open notepad for me" → "open notepad". */
export function unwrap(n: string): string {
  let t = n;
  for (let p = ""; p !== t; ) (p = t), (t = t.replace(START, "").replace(END, "").trim());
  return t.replace(/^(?:would you |do you )?mind (\w+ing) /, (m, g: string) => (GERUND[g] ? `${GERUND[g]} ` : m)).replace(/ (?:um+|uh+) /g, " ");
}

const DUR = "((?:\\d+(?:\\.\\d+)?|an?|half an?|a couple of|a few) (?:hours?|minutes?|mins?|seconds?|secs?)(?: and (?:a half|\\d+ (?:minutes?|seconds?)))?)";
const CLOCK = "\\d{1,2}(?: \\d{2})?(?: (?:am|pm|a m|p m))?(?: tomorrow| tonight)?|noon|midnight";
const ROOM = "(?:it|its|it is|the room|my room|this room|the place|this place|the office|my office|things|everything)";
const BIT = "(?:(?:a bit|a little|a little bit|way|much|far|really|so|just|kinda|kind of|slightly|a tad) )*";
const LIGHT = "(?:lights?|lighting|rgb|leds?)";
const FOLDER = "(downloads|documents|pictures|desktop|music|videos)";
const CAM = "(?:the |my |this )?(?:webcam|web cam|cam|camera)";
const TIMER = "(?:the |my |that |this )?(?:timers?|countdown|alarm)";
const LATER = "(?: (?:today|tonight|tomorrow|outside|out there|out|later|later today|this (?:morning|afternoon|evening|week|weekend)|right now|now|at all|again))*";
const SKY = "(?:rain|raining|rainy|snow|snowing|snowy|storm|storming|stormy|hail|cold|chilly|freezing|hot|warm|humid|windy|sunny|cloudy|foggy|icy|nice|wet)";
const WEAR = "(?:umbrella|jacket|coat|raincoat|sweater|hoodie|gloves|sunscreen|sunglasses|shorts|boots|scarf|hat)";

/** Things "put on" means wearing or doing, not playing. */
const WORN = "(?:clothes|clothing|pants|jeans|shirt|shoes|socks|boots|makeup|sunscreen|lotion|perfume|cologne|deodorant|weight|muscle|coffee|tea|water|dinner|lunch|gloves|glasses|hat|jacket|coat|pressure|a show|lipstick)";
const TUNES = "(?:music|songs?|tunes?|album|playlist|radio|jazz|rock|pop|metal|punk|blues|soul|funk|disco|techno|house music|classical|country music|hip hop|rap|reggae|lo fi|lofi|ambient|soundtrack|beats)";
const WISH = "(?:i wanna|i want to|i would like to|id like to|i feel like|im in the mood to|lets|can i|i am in the mood to)";

type Rule = [RegExp, string | ((m: RegExpExecArray) => string)];
const re = (s: string) => new RegExp(`^(?:${s})$`);
const weather = (m: RegExpExecArray) => (/\btomorrow\b/.test(m[0]) ? "whats the weather tomorrow" : "whats the weather");

const RULES: Rule[] = [
  // ---- time, timers, reminders ----
  [re("(?:(?:have |do |have you |do you |you |we )*(?:got|have) the time(?: on you)?|(?:do you know|any idea|tell me|you know|got any idea|know) (?:what time it is|what the time is|the time)|what time (?:it is|do you have|have you got|we at)|hows the time)(?: now)?"), "what time is it"],
  [re(`(?:give me|i need|i want|get me|start|make|put|put on|set|run|do)(?: me)?(?: up)? (?:a |an )?(\\d+(?:\\.\\d+)? (?:hour|minute|min|second|sec)s?) (?:timer|countdown)(?: .+)?`), "set a timer for $1"],
  [re(`(?:time|count down|countdown|count)(?: me)?(?: for)? ${DUR}(?: (?:for|on) .+)?`), "set a timer for $1"],
  [re(`(?:put|stick|get) ${DUR} on the (?:clock|timer)|${DUR} on the (?:clock|timer)`), (m) => `set a timer for ${m[1] ?? m[2]}`],
  [re(`(?:wake me(?: up)?|give me a (?:shout|nudge|ping|heads up|call)|ping me|alert me|let me know|tell me|come get me|buzz me) (?:in|after) ${DUR}`), "set a timer for $1"],
  [re(`(?:nudge|ping|tell|alert|buzz|poke|warn) me (?:in|after) ${DUR} (?:to|that i (?:need|have) to|about) (.+)`), "remind me to $2 in $1"],
  [re(`(?:nudge|ping|tell|alert|buzz|poke) me to (.+) in ${DUR}`), "remind me to $1 in $2"],
  [re("(?:dont|do not|never) let me forget (?:to |about )?(.+?) ((?:at|in) \\d.*|tomorrow.*|tonight)"), "remind me $2 to $1"],
  [re(`(?:how (?:long|much longer|much time|many minutes)|when|is|hows|how is|whats|check|check on|what is)\\b(?: (?:is|does|do|until|till|before|left|have|i|we|on|for|will|there|got|remaining|the|my))* ${TIMER}(?: (?:goes|go|going|off|end|ends|ending|done|up|over|finished|rings?|left|at|doing|almost|nearly|still|running|be|get))*`), "how much time is left"],
  [re("(?:set|make|create|add|give me)(?: me| up)? (?:a |another )?reminder (at|for|in) (.+?) (?:to|about|for|that says) (.+)"), (m) => `remind me ${m[1] === "for" ? "at" : m[1]} ${m[2]} to ${m[3]}`],
  [re("(?:set|make|create|add|give me)(?: me| up)? (?:a |another )?reminder (?:to|about) (.+) ((?:at \\d|in (?:\\d|an? )).*)"), "remind me $2 to $1"],
  [re(`(?:set|make|create|put)(?: me| up)? (?:an? |my |the )?alarm (?:for|at) (${CLOCK})`), "remind me at $1 to alarm"],
  [re(`(?:wake me(?: up)?|get me up) at (${CLOCK})`), "remind me at $1 to wake up"],
  // ---- weather ----
  [re(`(?:is it|is it going to|is it gonna|is it supposed to|will it|will it be|is it going to be|is it gonna be|is there going to be|are we getting|are we going to get|will there be|any chance of|chance of|any)(?: any| be| too| really| going to)* ${SKY}${LATER}`), weather],
  [re(`(?:do|should|will|would) i (?:need|bring|wear|take|grab|want|pack|put on)(?: to (?:bring|wear|take|grab))? (?:a |an |my |some )?${WEAR}(?: with me)?${LATER}`), weather],
  [re(`how (?:hot|cold|warm|chilly|windy|wet) (?:is it|will it be|does it get|is it going to be|is it gonna be)${LATER}`), weather],
  [re(`(?:whats it like|what is it like|hows it looking|how is it|whats the (?:temperature|temp|forecast|weather like)|hows the weather(?: looking)?) (?:outside|out there|out|out today|outside today|today|tomorrow|tonight|right now)${LATER}|whats the (?:temperature|temp|forecast)`), weather],
  // ---- briefings ----
  [re("(?:give me|lets hear|let me hear|let me have|i want|ill take|read me|start|run|do|time for|ready for)?\\s*(?:my|the|a|todays) (?:daily |morning |evening |status |quick )?(?:briefing|brief|rundown)(?: today| now)?"), "brief me"],
  [re("(?:whats|what does|hows|how does) my (?:day|today) (?:look|looking)(?: like)?(?: today)?|whats my day like(?: today)?|what do i have (?:going on )?today"), "brief me"],
  [re("(?:what did i|did i) miss(?: anything| much| while i was (?:away|gone|out|asleep))?|(?:what|anything|did anything) happen(?:ed)? while i was (?:gone|out|asleep|sleeping|at work)"), "what happened while i was away"],
  // ---- lights ----
  [re(`${ROOM}(?: is| looks| seems| feels)? ${BIT}too dark(?: in here| in this room| to see)?`), "lights on"],
  [re(`${ROOM} (?:is |are )?(?:a bit|a little|a little bit|kinda|kind of|pretty|really|so|very) dark (?:in here|in this room)`), "brighten the lights"],
  [re(`(?:${ROOM}|the ${LIGHT}|that ${LIGHT}|these lights)(?: is| are| looks| seems)? ${BIT}too bright(?: in here| in this room| for me)?`), "dim the lights"],
  [re(`(?:make|turn|get) ${ROOM} ${BIT}(?:brighter|lighter)(?: in here)?|brighten ${ROOM}(?: up)?(?: a bit| a little)?(?: in here)?`), "brighten the lights"],
  [re(`(?:make|turn|get) ${ROOM} ${BIT}(?:darker|dimmer|less bright)(?: in here)?|(?:dim|darken) ${ROOM}(?: down)?(?: a bit| a little)?(?: in here)?`), "dim the lights"],
  [re(`(?:i want|i need|i would like|id like|i feel like|give me|lets have|lets get|put on|get me|can i get) (?:some )?([a-z]+(?: [a-z]+)?) (?:lights|lighting|rgb|leds)(?: in here| on)?`), "set the lights to $1"],
  [re(`(?:make|turn|paint|light) (?:up )?(?:the room|my room|this room|the place|this place|the office|my office) (?:to |in )?([a-z]+(?: [a-z]+)?)`), "set the lights to $1"],
  [re(`(?:turn on|switch on|put on|activate|start|do|set|enable|give me|go to|use) (?:the )?(.+?) (?:mode|effect|${LIGHT})(?: on)?`), "$1 mode"],
  [re(`(?:shuffle|mix up|randomi[sz]e|scramble|surprise me with) (?:the |my )?${LIGHT}(?: (?:effects?|patterns?|colou?rs?|modes?))?`), "shuffle the lights"],
  [re(`(?:switch to|go to|give me|show me|change to|skip to|get|try|lets try|put on|change|switch) (?:the next|the|a different|another|a new|a) ${LIGHT} (?:effect|pattern|mode|show)`), "next effect"],
  // ---- camera, hands, gestures ----
  [re(`(?:turn|switch|flip|power|put) on ${CAM}(?: and (?:watch|track|follow) me)?|(?:turn|switch|flip|power|put) ${CAM} on(?: and (?:watch|track|follow) me)?|(?:enable|activate|start(?: up)?|fire up) ${CAM}|(?:start|begin) (?:tracking|watching|following) (?:me|my (?:hands?|face|body|movements?|motion|moves))`), "turn on the camera"],
  [re(`(?:turn|switch|flip|power|shut|cut) off ${CAM}|(?:turn|switch|flip|power|shut|cut) ${CAM} (?:off|down)|(?:disable|deactivate|kill|stop|shut down) ${CAM}`), "turn off the camera"],
  [re("(?:snap|grab|get|shoot|click|capture|take) (?:a |an |another |my )?(?:quick |nice )?(?:photo|picture|pic|selfie|snapshot|shot)(?: of (?:me|us|myself))?(?: with the (?:webcam|camera))?"), "take a photo"],
  [re("(?:whats|what is) (?:this )?in my hands?|what (?:have i got|do i have|did i pick up) in my hands?|what am i holding(?: up| here| right now)"), "what am i holding"],
  [re("(?:let me |i will |ill |i can )?(?:move|control|use|steer|drive) (?:the |my )?(?:mouse|cursor|pointer) (?:with|using|by) (?:my )?(?:hands?|fingers?)"), "mouse mode on"],
  [re("(?:the |my |these )?(?:hand )?gestures?(?: control)? (?:arent|are not|dont|do not|isnt|is not|doesnt|wont|stopped|stop|never|keep|keeps) .*(?:work\\w*|miss\\w*|fail\\w*|regist\\w*|recogni\\w*|respond\\w*|detect\\w*|breaking)"), "open the gesture doctor"],
  [re("(?:the |my )?swipes? (?:arent|are not|dont|do not|isnt|wont|stopped|never|keep|keeps) (?:.* )?(?:work\\w*|miss\\w*|fail\\w*|regist\\w*|recogni\\w*|detect\\w*|go(?:ing)? through)|(?:it|the camera|omnex|argus|you|the webcam) (?:doesnt|dont|never|cant|wont|isnt|keeps?|barely|hardly)(?: ever)? (?:picks?|picking|see|sees|seeing|catch|catches|get|gets|notice|notices|detect|detects|register|registers|recogni[sz]es?|miss|misses|missing)(?: up)?(?: on)? my swip(?:es?|ing)"), "calibrate my swipes"],
  // ---- the companion, monitors ----
  [re("(?:go |please )?hide(?: yourself| away| for (?:a bit|now|a while|a minute))?|go (?:and )?hide"), "hide"],
  [re("(?:(?:do you |you |i )?(?:want to|wanna|feel like|lets|fancy) )?(?:play|playing) (?:a |some |another )?games?(?: with me| together| with you)?"), "play a game"],
  [re("(?:talk|speak|say it|say that|be) (?:up )?(?:a bit |a little |a little bit |more )?(louder|quieter|softer|slower|faster)"), "talk $1"],
  [re("(?:hop|jump|move|fly|go|get|come|head|switch|slide|float)(?: yourself)?(?: over)? (?:onto|on to|over to|to|on) (?:the )?(?:monitor|screen|display) (?:number )?(\\d)"), "go to monitor $1"],
  // ---- media ----
  [re("(?:play|repeat|put on|replay) (?:that|the) (?:last|previous) (?:song|track|one)(?: again)?|(?:go|skip|take me) back (?:a|one) (?:song|track)|back (?:a|one) (?:song|track)"), "previous song"],
  [re("skip (?:this(?: one| song| track)?|that (?:song|track))|(?:im |i am )?(?:sick|tired) of this (?:song|track|one)|not this (?:song|track)(?: again)?"), "next song"],
  [re("pause (?:this|that|it)(?: for a (?:sec|second|moment|minute|bit))?"), "pause the music"],
  [re(`(?:put on|throw on|lets hear|let me hear|lets listen to|lets play|spin|blast) (?:some |a little |a bit of )(?!.*\\b${WORN}\\b)(.+)`), "play $1"],
  [re("(?:put on|throw on|blast) (my .+? (?:playlist|album|mix|music))"), "play $1"],
  [re(`${WISH} (?:listen|listening) to (?:some |a little |a bit of )?(?!(?:me|you|him|her|them|us|my (?!playlist|music|mix|album|songs?)|your|what|how|why|the (?:news|rain|teacher|doctor|boss)|this|that|it)\\b)(.+)`), "play $1"],
  [re(`${WISH} (?:hear|hearing) some (?!(?:more|good|bad|news|advice|ideas?|jokes?|stories|facts|details|feedback|thoughts|opinions?|options|noise|silence|of|new)\\b)([a-z0-9]+(?: [a-z0-9]+){0,3})`), "play $1"],
  [re(`(?:${WISH} (?:hear|hearing|listen to)|play me|give me|im in the mood for|i am in the mood for) (?:some |a little |a bit of )?((?:.+ )?${TUNES}(?: .+)?)`), "play $1"],
  // ---- apps, folders, pages ----
  [re(`(?:open|open up|show|show me|pull up|bring up|go to) (?:my |the )?${FOLDER}(?: folder)?`), "open my $1"],
  [re("get (?!(?:it|this|that|things|everything|something|dinner|lunch|breakfast|the party|the ball|my (?:hopes|day|life|act))\\b)(.+?) (?:going|open|opened|up|up and running|running|started|launched|up and going)"), "open $1"],
  [re("(?:take me|bring me|go|get me|jump|hop|flip) back (?:in)?to (?!(?:sleep|bed|work|school|normal|basics|what|when|where|how|why|the|my|your|that|this|it|being|doing)\\b)(.+)"), "switch to $1"],
  [re("(?:look up|look online for|find me|google) (.+?)(?: online| on the web)?"), "search the web for $1"],
  [re("(?:change|check|see|adjust|open|look at|update|edit|tweak|view) (?:my |some |the |some of my )?(settings|preferences|options)"), "open settings"],
];

/** Protocols are run by name: "time for movie night", "let's do movie night", "what does movie night do". */
const PROTO_RUN = re("(?:activate|start|run|begin|launch|engage|do|turn on|initiate|kick off|fire up|lets do|lets start|lets have|lets go with|its time for|time for|ready for|set up|go) (?:the |my )?(.+?)(?: mode| time| now)?");
const PROTO_TIME = re("its (.+?) time|(.+?) time");
const PROTO_READ = re("what (?:does|is|happens in|happens with|happens on|happens during|will) (?:the |my )?(.+?)(?: do| for)?|whats in (?:the |my )?(.+)");

/** The built-in phrases this sentence may mean, best first. `protocols`: the names of the owner's protocols. */
export function plainer(text: string, protocols: string[] = []): string[] {
  const said = normalize(text);
  const all = numberWordsToDigits(said);
  const n = unwrap(all);
  if (!n || n.split(" ").length > 16) return [];
  const out: string[] = [];
  const names = new Map(protocols.map((p) => [normalize(p), p]));
  for (const [r, to] of [[PROTO_RUN, "engage # protocol"], [PROTO_TIME, "engage # protocol"], [PROTO_READ, "what does the # protocol do"]] as const) {
    const m = r.exec(n);
    const name = m && names.get((m[1] ?? m[2] ?? "").trim());
    if (name) out.push(to.replace("#", normalize(name)));
  }
  // The words as said too: "skip this one" isn't "skip this 1".
  for (const s of new Set([n, all, unwrap(said)])) for (const [r, to] of RULES) {
    const m = r.exec(s);
    if (m) out.push(typeof to === "string" ? to.replace(/\$(\d)/g, (_, i: string) => m[Number(i)] ?? "").replace(/\s+/g, " ").trim() : to(m));
  }
  if (n !== all) out.push(unwrap(said), n);
  return [...new Set(out)].filter((p) => p !== all && p !== said);
}

/** Catch-alls that take any words: a sharper meaning may win over them. */
const CATCH_ALL = new Set(["open_app", "switch_app", "window", "play_media", "search", "timer"]);
const OPENS = new Set(["open_app", "switch_app"]);

/** Worth a second look: nothing ran, or one built-in catch-all took the words (never the owner's own phrasings). */
export function looksAgain(d: Decision): boolean {
  if (d.kind === "correction") return false;
  if (d.kind !== "run") return true;
  return (d.via === "built-in" || d.via === "synonym") && d.steps.length === 1 && CATCH_ALL.has(d.steps[0].action);
}

/** The first plainer wording that runs, with its decision; null when none does. `apps`: the programs on this PC (empty =
 *  unknown): a guess only opens or switches to one that is really there ("go back to sleep" is not an app). */
export function pickPlainer(text: string, d: Decision, decide: (t: string) => Decision, protocols: string[] = [], apps: string[] = []): { phrase: string; d: Decision & { kind: "run" } } | null {
  if (!looksAgain(d)) return null;
  const bare = [unwrap(normalize(text)), unwrap(numberWordsToDigits(normalize(text)))];
  for (const phrase of plainer(text, protocols)) {
    const r = decide(phrase);
    if (r.kind !== "run" || !r.steps.length || r.steps.some((s) => s.missing)) continue;
    // Over a catch-all only another meaning counts. Unwrapped words may only open a short name ("open vs code"),
    // so "I want to open up about my day" stays a conversation.
    if (d.kind === "run" && r.steps[0].action === d.steps[0].action && r.steps[0].action !== "timer") continue;
    if (apps.length && OPENS.has(r.steps[0].action) && !checkAppName(String(r.steps[0].args.name ?? ""), apps).run) continue;
    if (bare.includes(phrase) && OPENS.has(r.steps[0].action) && String(r.steps[0].args.name ?? "").split(" ").length > 3) continue;
    return { phrase, d: r };
  }
  return null;
}
