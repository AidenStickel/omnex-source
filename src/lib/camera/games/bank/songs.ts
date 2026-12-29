// Guess the song, the built-in songs: traditional and public-domain songs, one line each (never the title), for when
// none of the owner's music is known yet. Alternate titles after "/".
export interface BankSong { title: string; line: string }

const RAW: readonly string[] = [
  "Twinkle, Twinkle, Little Star|How I wonder what you are",
  "Mary Had a Little Lamb|Its fleece was white as snow",
  "Row, Row, Row Your Boat|Gently down the stream",
  "Jingle Bells|Dashing through the snow in a one-horse open sleigh",
  "Old MacDonald Had a Farm|With a moo moo here and a moo moo there",
  "Yankee Doodle|Stuck a feather in his cap and called it macaroni",
  "Oh! Susanna/Oh Susanna|I come from Alabama with a banjo on my knee",
  "Amazing Grace|How sweet the sound that saved a wretch like me",
  "Auld Lang Syne|Should old acquaintance be forgot and never brought to mind",
  "London Bridge Is Falling Down/London Bridge|Build it up with iron bars",
  "Home on the Range|Where the deer and the antelope play",
  "My Bonnie Lies over the Ocean/My Bonnie|Oh bring back my Bonnie to me",
  "Camptown Races|Gonna run all night, gonna run all day",
  "When the Saints Go Marching In/The Saints|Oh Lord, I want to be in that number",
  "Swing Low, Sweet Chariot/Swing Low|Coming for to carry me home",
  "She'll Be Coming 'Round the Mountain|She'll be driving six white horses when she comes",
  "Take Me Out to the Ball Game|Buy me some peanuts and Cracker Jack",
  "Daisy Bell/Bicycle Built for Two/Daisy|I'm half crazy all for the love of you",
  "Oh My Darling, Clementine/Clementine|You are lost and gone forever",
  "The Itsy Bitsy Spider/Itsy Bitsy Spider|Down came the rain and washed the spider out",
  "Pop Goes the Weasel|All around the mulberry bush, the monkey chased the weasel",
  "Hickory Dickory Dock|The mouse ran up the clock",
  "Frère Jacques/Frere Jacques/Are You Sleeping|Morning bells are ringing, ding dang dong",
  "Deck the Halls|'Tis the season to be jolly",
  "We Wish You a Merry Christmas|Good tidings we bring to you and your kin",
  "Silent Night|Sleep in heavenly peace",
  "Shenandoah|Away, you rolling river",
  "Greensleeves|Alas, my love, you do me wrong",
  "Scarborough Fair|Parsley, sage, rosemary and thyme",
  "The Star-Spangled Banner/Star Spangled Banner|O say can you see, by the dawn's early light",
  "America the Beautiful|For amber waves of grain",
  "Danny Boy|The pipes, the pipes are calling",
  "Baa, Baa, Black Sheep/Baa Baa Black Sheep|Have you any wool? Yes sir, yes sir, three bags full",
  "The Wheels on the Bus/Wheels on the Bus|Round and round, all through the town",
  "This Old Man|Knick-knack paddywhack, give a dog a bone",
  "Rock-a-bye Baby/Rockabye Baby|When the bough breaks, the cradle will rock",
  "Ring Around the Rosie/Ring a Ring o' Roses|A pocket full of posies",
  "Down by the Riverside|Gonna lay down my sword and shield",
  "Michael, Row the Boat Ashore|Sister, help to trim the sails",
];

export const SONGS: BankSong[] = RAW.map((l) => {
  const [title, line] = l.split("|");
  return { title, line };
});
