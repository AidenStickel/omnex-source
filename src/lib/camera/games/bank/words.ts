// Words for hangman and word chain (common, clean, plain lowercase). Short ones make easy hangman words, long ones
// hard; word chain uses them all as his vocabulary and as the "known words" list.
const RAW = `
acorn actor adventure airplane alarm album alligator almond alphabet amber anchor angel ankle answer ant apple apricot
apron arch arrow artist astronaut atlas attic autumn avocado award axe
baby backpack badge bagel bakery balloon bamboo banana band banjo barn basket battery beach beacon bean bear beard bee
bell berry bicycle bird biscuit blanket blossom boat bone book boot bottle bowl box bracelet branch bread breeze brick
bridge broom bubble bucket butter butterfly button
cabin cactus cake camel camera candle canoe canyon captain carpet carrot castle cat cello chair cheese cherry chess
chicken chimney chocolate circle city cloud clover coconut comet compass cookie copper corn cotton crayon crown cup
daisy dance desert desk diamond dinosaur doctor dog dolphin donkey door dragon dream drum duck dune
eagle earth echo eclipse egg elbow elephant elevator emerald engine envelope eraser evening eye
fabric falcon farm feather fence fern festival fiddle field fig finger fire fish flag flame flute fog forest fork fossil
fountain fox frog fruit
galaxy garden garlic gate gem ghost giant giraffe glacier glass globe glove goat gold grape grass guitar
hammer hamster harbor harp hat hawk heart hedgehog helmet hill hippo honey horizon horse hospital hotel house
ice igloo iguana island ivory ivy
jacket jaguar jam jar jasmine jelly jewel journey juice jungle
kangaroo kayak kettle key kingdom kite kitten kiwi knight koala
ladder lagoon lake lamp lantern lemon leopard letter lettuce library lighthouse lily lion lizard llama lobster
magnet mango maple marble market meadow melon mermaid meteor mirror monkey moon mountain mouse muffin museum mushroom
napkin needle nest night noodle north notebook nutmeg
oak oasis ocean octopus olive onion orange orchard orchestra ostrich otter owl oyster
paddle paint palace panda paper parrot peach peacock pear pencil penguin pepper piano picnic pillow pilot pineapple
planet plum pocket pony popcorn potato puddle pumpkin puppy puzzle pyramid
quail queen quill quilt quiver
rabbit raccoon radio rain rainbow raven ribbon river robot rocket rose ruby
saddle sailor salad sandwich satellite scarf school seashell shadow shark sheep ship shoe silver skate sky snail snake
snow sock spider spoon squirrel star statue strawberry submarine sugar summer sun sunflower swan
table tablet teacher teapot telescope tent theater thunder tiger toast tomato tornado tortoise tower tractor train
treasure tree trumpet tulip turtle
umbrella unicorn universe
valley vanilla vase velvet violin volcano voyage
wagon walnut walrus wand water whale wheel whistle window winter wizard wolf
yacht yak yarn yogurt
zebra zipper zoo
`;

export const WORDS: string[] = RAW.split(/\s+/).filter((w) => /^[a-z]{3,}$/.test(w));
