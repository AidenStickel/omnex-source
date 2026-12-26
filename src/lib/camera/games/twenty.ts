// Companion games Part 5: 20 questions both ways, from a built-in table of things and yes/no traits (works offline).
// He thinks of something: your questions are matched to a trait ("can you keep it as a pet?") and answered from the
// table; "is it a dog?" is a guess. You think of something: he asks the question that splits the things still
// possible best, forgives an answer that doesn't fit (it narrows by fewest misfits), guesses, and when he loses he
// learns what you were thinking of from your answers. Pure: tests/ui/games2Words.test.mjs.
import { matches, norm } from "./fuzzy.ts";

export interface Thing { name: string; yes: string[] }
export type YesNo = "yes" | "no" | "maybe";

/** Traits: what he asks, and the words that mean it in your questions (specific ones first). */
export const ATTRS: { id: string; ask: string; hear: RegExp }[] = [
  { id: "water", ask: "Does it live in or go on water?", hear: /\b(water|swim|swims|sea|ocean|lake|river)\b/ },
  { id: "flies", ask: "Can it fly?", hear: /\b(fly|flies|flying|float)\b/ },
  { id: "legs4", ask: "Does it have four legs?", hear: /\bfour legs\b/ },
  { id: "fur", ask: "Does it have fur?", hear: /\b(fur|furry|hair|hairy|fluffy)\b/ },
  { id: "meat", ask: "Does it eat meat?", hear: /\b(meat|hunt|hunts|carnivore|predator)\b/ },
  { id: "climb", ask: "Can it climb trees?", hear: /\bclimb/ },
  { id: "night", ask: "Is it out mostly at night?", hear: /\b(night|nocturnal|dark)\b/ },
  { id: "hurt", ask: "Can it hurt you?", hear: /\b(hurt|dangerous|sting|bite|sharp|harm)\b/ },
  { id: "pet", ask: "Can you keep it as a pet?", hear: /\bpets?\b/ },
  { id: "farm", ask: "Does it live on a farm?", hear: /\bfarm\b/ },
  { id: "wild", ask: "Does it live in the wild?", hear: /\b(wild|jungle|forest|savanna)\b/ },
  { id: "mammal", ask: "Is it a mammal?", hear: /\bmammal\b/ },
  { id: "bird", ask: "Is it a bird?", hear: /\b(bird|feathers)\b/ },
  { id: "fish", ask: "Is it a fish?", hear: /\bfish\b/ },
  { id: "insect", ask: "Is it an insect or a bug?", hear: /\b(insect|bug)\b/ },
  { id: "reptile", ask: "Is it a reptile?", hear: /\b(reptile|scales|scaly)\b/ },
  { id: "flower", ask: "Is it a flower?", hear: /\bflower/ },
  { id: "tree", ask: "Is it a tree?", hear: /\btree\b/ },
  { id: "fruit", ask: "Is it a fruit?", hear: /\bfruit/ },
  { id: "vegetable", ask: "Is it a vegetable?", hear: /\bvegetable/ },
  { id: "sweet", ask: "Does it taste sweet?", hear: /\bsweet\b/ },
  { id: "food", ask: "Can you eat it?", hear: /\b(eat|food|edible|eaten|taste)\b/ },
  { id: "screen", ask: "Does it have a screen?", hear: /\bscreens?\b/ },
  { id: "type", ask: "Do you type on it?", hear: /\b(type|typing|keyboard)\b/ },
  { id: "road", ask: "Does it go on roads?", hear: /\broads?\b/ },
  { id: "wheels", ask: "Does it have wheels?", hear: /\bwheels?\b/ },
  { id: "vehicle", ask: "Can you ride in it or on it?", hear: /\b(vehicle|ride|drive|transport|travel in)\b/ },
  { id: "electric", ask: "Does it use electricity?", hear: /\b(electric|electricity|battery|batteries|plug|plugged)\b/ },
  { id: "machine", ask: "Is it a machine?", hear: /\b(machine|device|gadget|engine)\b/ },
  { id: "kitchen", ask: "Would you find it in a kitchen?", hear: /\bkitchen\b/ },
  { id: "sit", ask: "Can you sit on it?", hear: /\bsit\b/ },
  { id: "head", ask: "Does it go on your head?", hear: /\bhead\b/ },
  { id: "wear", ask: "Can you wear it?", hear: /\b(wear|clothing|clothes)\b/ },
  { id: "furniture", ask: "Is it furniture?", hear: /\bfurniture\b/ },
  { id: "tool", ask: "Is it a tool?", hear: /\b(tool|tools|utensil)\b/ },
  { id: "toy", ask: "Is it a toy?", hear: /\b(toy|toys|play with)\b/ },
  { id: "sport", ask: "Is it used in a sport?", hear: /\b(sport|sports)\b/ },
  { id: "music", ask: "Does it make music?", hear: /\b(music|musical|instrument)\b/ },
  { id: "space", ask: "Is it in space?", hear: /\b(space|planet|universe)\b/ },
  { id: "place", ask: "Is it a place?", hear: /\b(place|location|building|go there|visit)\b/ },
  { id: "red", ask: "Is it red?", hear: /\bred\b/ },
  { id: "yellow", ask: "Is it yellow?", hear: /\byellow\b/ },
  { id: "orange", ask: "Is it orange?", hear: /\borange\b/ },
  { id: "green", ask: "Is it green?", hear: /\bgreen\b/ },
  { id: "hot", ask: "Is it hot?", hear: /\b(hot|warm|heat)\b/ },
  { id: "cold", ask: "Is it cold?", hear: /\b(cold|ice|icy|frozen|snow)\b/ },
  { id: "round", ask: "Is it round?", hear: /\b(round|circle|sphere|ball shaped)\b/ },
  { id: "soft", ask: "Is it soft?", hear: /\bsoft\b/ },
  { id: "metal", ask: "Is it made of metal?", hear: /\bmetal\b/ },
  { id: "wood", ask: "Is it made of wood?", hear: /\bwood(en)?\b/ },
  { id: "house", ask: "Would you find it in a house?", hear: /\b(house|home|indoors|inside)\b/ },
  { id: "big", ask: "Is it bigger than a person?", hear: /\b(big|bigger|large|huge|giant|tall)\b/ },
  { id: "small", ask: "Does it fit in your hand?", hear: /\b(small|tiny|little|fit in|pocket|hold it)\b/ },
  { id: "nature", ask: "Is it part of nature?", hear: /\b(nature|natural|outside|outdoors)\b/ },
  { id: "plant", ask: "Is it a plant?", hear: /\bplants?\b/ },
  { id: "animal", ask: "Is it an animal?", hear: /\b(animal|creature)\b/ },
  { id: "alive", ask: "Is it alive?", hear: /\b(alive|living|live|breathe)\b/ },
];

const RAW = `dog|alive animal mammal pet legs4 fur meat house soft
cat|alive animal mammal pet legs4 fur meat house soft climb
horse|alive animal mammal farm legs4 fur big vehicle sit
cow|alive animal mammal farm legs4 big
pig|alive animal mammal farm legs4
sheep|alive animal mammal farm legs4 fur soft
chicken|alive animal bird farm
lion|alive animal mammal wild legs4 fur big meat hurt yellow
elephant|alive animal mammal wild legs4 big
giraffe|alive animal mammal wild legs4 fur big yellow
monkey|alive animal mammal wild fur climb
mouse|alive animal mammal fur small house
rabbit|alive animal mammal pet legs4 fur soft
bear|alive animal mammal wild legs4 fur big meat climb hurt
wolf|alive animal mammal wild legs4 fur meat hurt night
whale|alive animal mammal water wild big
dolphin|alive animal mammal water wild
shark|alive animal fish water wild big meat hurt
goldfish|alive animal fish water pet small orange
eagle|alive animal bird wild flies meat
owl|alive animal bird wild flies meat night
penguin|alive animal bird wild water cold
parrot|alive animal bird pet flies green
duck|alive animal bird farm water flies
butterfly|alive animal insect flies small nature
bee|alive animal insect flies small hurt yellow
ant|alive animal insect small
spider|alive animal small meat house
snake|alive animal reptile wild meat hurt
turtle|alive animal reptile water pet green
frog|alive animal water small wild green
bat|alive animal mammal flies night wild
tree|alive plant tree nature big wood green
rose|alive plant flower nature red hurt
sunflower|alive plant flower nature big yellow
cactus|alive plant nature hurt hot green
grass|alive plant nature green
apple|food fruit sweet round small kitchen red
banana|food fruit sweet small kitchen yellow
orange|food fruit sweet round small kitchen orange
lemon|food fruit small round kitchen yellow
strawberry|food fruit sweet small red
watermelon|food fruit sweet round green
carrot|food vegetable small kitchen orange
potato|food vegetable small kitchen
pumpkin|food vegetable round orange
pizza|food hot round kitchen
ice cream|food sweet cold
bread|food kitchen
chocolate|food sweet small
cheese|food kitchen yellow
egg|food kitchen small
car|machine vehicle wheels metal big road
bicycle|vehicle wheels metal road sit sport
airplane|machine vehicle flies wheels metal big
boat|vehicle water big
train|machine vehicle wheels metal big electric
rocket|machine vehicle flies space metal big hot
computer|machine electric screen house type
television|machine electric screen house
phone|machine electric screen small type
lamp|electric house hot
refrigerator|machine electric kitchen big cold house
microwave|machine electric kitchen hot house
clock|machine house round
hammer|tool metal wood hurt
scissors|tool metal small hurt house
knife|tool metal kitchen hurt small
spoon|tool metal kitchen small
pencil|tool wood small
chair|furniture house wood sit
table|furniture house wood
bed|furniture house soft big
hat|wear small head
shoe|wear small
sock|wear soft small
jacket|wear soft
ball|toy round sport
teddy bear|toy soft house
kite|toy flies
balloon|toy round flies
doll|toy house small
guitar|music wood
piano|music wood big house
drum|music round
house|place big
school|place big
beach|place nature water hot
mountain|place nature big cold
moon|space nature round night big
sun|space nature round hot big yellow
star|space nature night
cloud|nature water soft
rain|nature water
fire|hot hurt red
book|house small
key|metal small
coin|metal small round`;

export const THINGS: Thing[] = RAW.split("\n").map((l) => {
  const [name, yes] = l.split("|");
  return { name: name.trim(), yes: yes.trim().split(/\s+/) };
});

/** "yes it is" → yes, "nope" → no, "sometimes" or "I don't know" → maybe; null when it isn't an answer. */
export function parseYesNo(said: string): YesNo | null {
  const n = norm(said);
  if (/\b(maybe|sometimes|sort of|kind of|partly|depends|dont know|not sure|unsure|probably|possibly|no idea)\b/.test(n)) return "maybe";
  if (/\b(no|nope|nah|not|isnt|doesnt|cant|never|negative|wrong)\b/.test(n)) return "no";
  if (/\b(yes|yeah|yep|yup|sure|correct|right|it is|it does|it can|definitely|absolutely|of course|true)\b/.test(n)) return "yes";
  return null;
}

const GUESS = /^(?:is it|its|it is|are you thinking of|is the answer|my guess is|i guess|i think its|could it be|youre thinking of)\s+(?:an?\s+|the\s+|some\s+)?(.+)$/;

/** "a teddy bear" names the thing "teddy bear" (same number of words, typos allowed); "bigger than a car" doesn't. */
const isName = (rest: string, name: string) => norm(rest).replace(/^(?:an?|the|some) /, "").split(" ").length === name.split(" ").length && matches(rest, name);

export type ThinkStep = { kind: "answer"; answer: "yes" | "no" } | { kind: "unknown" } | { kind: "wrong" } | { kind: "right" } | { kind: "over"; answer: string };

/** He thinks of `thing`; you ask up to `max` questions (guesses count). */
export class BotThinks {
  asked = 0;
  done = false;
  readonly thing: Thing;
  readonly max: number;
  constructor(thing: Thing, max = 20) {
    this.thing = thing;
    this.max = max;
  }

  private spend(step: ThinkStep): ThinkStep {
    this.asked++;
    if (this.asked >= this.max && step.kind !== "right") {
      this.done = true;
      return { kind: "over", answer: this.thing.name };
    }
    return step;
  }

  ask(text: string): ThinkStep {
    if (this.done) return { kind: "over", answer: this.thing.name };
    const n = norm(text);
    const g = GUESS.exec(n);
    const named = g && (isName(g[1], this.thing.name) || THINGS.some((t) => isName(g[1], t.name)));
    if (g && named) {
      if (isName(g[1], this.thing.name)) {
        this.done = true;
        this.asked++;
        return { kind: "right" };
      }
      return this.spend({ kind: "wrong" });
    }
    const a = ATTRS.find((x) => x.hear.test(n));
    if (a) return this.spend({ kind: "answer", answer: this.thing.yes.includes(a.id) ? "yes" : "no" });
    if (g) return this.spend({ kind: "wrong" });
    return { kind: "unknown" };
  }
}

export type AskStep = { kind: "ask"; attr: string; text: string } | { kind: "guess"; name: string } | { kind: "lost" };

/** You think of something; he asks. Answer with `answer`, tell him a guess was wrong with `wrongGuess`. */
export class BotAsks {
  asked = 0;
  answers: Record<string, YesNo> = {};
  private miss: Map<Thing, number>;
  private tried = new Set<string>();
  private cur: AskStep | null = null;
  readonly things: readonly Thing[];
  readonly max: number;
  constructor(things: readonly Thing[], max = 20) {
    this.things = things;
    this.max = max;
    this.miss = new Map(things.map((t) => [t, 0]));
  }

  /** The things that fit the answers best and haven't been guessed. */
  private pool(): Thing[] {
    const left = this.things.filter((t) => !this.tried.has(t.name));
    if (!left.length) return [];
    const least = Math.min(...left.map((t) => this.miss.get(t) ?? 0));
    return left.filter((t) => (this.miss.get(t) ?? 0) === least);
  }

  next(): AskStep {
    const pool = this.pool();
    if (this.asked >= this.max || !pool.length) return (this.cur = { kind: "lost" });
    const left = this.max - this.asked;
    let best: { attr: string; split: number } | null = null;
    if (pool.length > 1 && left > Math.min(pool.length, 2))
      for (const a of ATTRS) {
        if (a.id in this.answers) continue;
        const yes = pool.filter((t) => t.yes.includes(a.id)).length;
        if (!yes || yes === pool.length) continue;
        const split = Math.abs(yes - pool.length / 2);
        if (!best || split < best.split) best = { attr: a.id, split };
      }
    if (!best) return (this.cur = { kind: "guess", name: pool[0].name });
    const a = ATTRS.find((x) => x.id === best.attr)!;
    return (this.cur = { kind: "ask", attr: a.id, text: a.ask });
  }

  answer(a: YesNo): AskStep {
    const c = this.cur;
    if (c?.kind !== "ask") return this.next();
    this.asked++;
    this.answers[c.attr] = a;
    if (a !== "maybe") for (const t of this.things) if (t.yes.includes(c.attr) !== (a === "yes")) this.miss.set(t, (this.miss.get(t) ?? 0) + 1);
    return this.next();
  }

  /** His guess was wrong (it costs a question). */
  wrongGuess(): AskStep {
    if (this.cur?.kind === "guess") this.tried.add(this.cur.name);
    this.asked++;
    return this.next();
  }

  /** What you were thinking of, from your yes answers, to remember for next time. */
  learn(name: string): Thing {
    return { name: norm(name), yes: Object.entries(this.answers).filter(([, v]) => v === "yes").map(([k]) => k) };
  }
}
