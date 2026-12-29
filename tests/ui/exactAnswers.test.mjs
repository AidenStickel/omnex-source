// Exact answers without a model (Argus Brain 2, step 1.3): sums, units, dates, times and time zones; what must NOT be
// taken; going on from the last answer; and the calculator keeping the decimal point. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.TZ = "America/Chicago";
const { exactAnswer, exactFirst, plainForm } = await import("../../src/lib/convo/exact.ts");
const { zoneOf, clockOf } = await import("../../src/lib/convo/exactDates.ts");
const { matchCommand } = await import("../../src/lib/voice/commands.ts");
const { calculate } = await import("../../src/lib/voice/everyday.ts");

// Wednesday, May 12, 2027, 9:20 am, Chicago (daylight time).
const now = new Date(2027, 4, 12, 9, 20);
const say = (q, turns) => exactAnswer(q, { now, turns });
const all = (rows) => { for (const [q, a] of rows) assert.equal(say(q), a, q); };

test("sums, percentages, tips and averages", () => all([
  ["What's 12.5% of 240?", "That's 30."], ["Argus, can you tell me what 31 times 14 is", null], ["what is 31 times 14", "That's 434."],
  ["what's an 18 percent tip on $62.40", "That's 11.23 dollars, or 73.63 dollars in all."], ["what's 30 percent off 59.99 dollars", "That's 41.99 dollars."],
  ["200 dollars plus 6.5 percent tax", "That's 213 dollars."], ["90 minus 10 percent", "That's 81."], ["what percentage is 12 of 48", "That's 25 percent."],
  ["what's two thirds of 90", "That's 60."], ["what's a quarter of 50", "That's 12.5."], ["what's the average of 4, 8 and 9", "That's 7."], ["whats the sum of 3, 4 and 10", "That's 17."],
  ["what's twenty five times four", "That's 100."], ["split $90 three ways", "That's 30 dollars each."], ["what's 2.5 times 3.2", "That's 8."], ["what's 1,250 divided by 5", "That's 250."],
  ["what's 7 divided by 0", "You can't divide by zero."], ["6 factorial", "That's 720."], ["what's 0.1 plus 0.2", "That's 0.3."], ["what's 3 plus 4 times 2", "That's 11."], ["triple 15", "That's 45."],
]));

test("units: lengths, weights, kitchen measures, temperatures, speeds, time", () => all([
  ["how many inches are in 3 feet", "3 feet is 36 inches."], ["what's 10 km in miles", "10 kilometers is about 6.21 miles."], ["convert 200 grams to ounces", "200 grams is about 7.05 ounces."],
  ["how many ounces are in a cup", "1 cup is 8 fluid ounces."], ["how many milliliters in a tablespoon", "1 tablespoon is about 14.79 milliliters."], ["what's -40 celsius in fahrenheit", "-40 degrees celsius is -40 degrees fahrenheit."],
  ["350 degrees fahrenheit in celsius", "350 degrees fahrenheit is about 176.7 degrees celsius."], ["how many seconds in an hour", "1 hour is 3600 seconds."], ["how tall is 5 foot 10 in cm", "5 foot 10 is 177.8 centimeters."], ["how many pints in a gallon", "1 gallon is 8 pints."],
]));

test("dates and holidays", () => all([
  ["what year is it", "It's 2027."], ["how many days until halloween", "172 days until Halloween."], ["how many days until my birthday", null], ["when is thanksgiving", "Thanksgiving is Thursday, November 25."], ["when is easter 2028", "Easter is Sunday, April 16, 2028."],
  ["when is mother's day", "Mother's Day is Sunday, May 14, 2028."], ["what day was march 3rd 1999", "March 3, 1999 was a Wednesday."], ["what's the date tomorrow", "Tomorrow is Thursday, May 13."], ["what's the date next monday", "This Monday is May 17, and the one after is May 24."],
  ["how many days are in february", "February has 28 days. That's for 2027."], ["is 2100 a leap year", "No, 2100 isn't a leap year."], ["how many days are left in the month", "19 days after today."], ["what's the date in 30 days", "That's Friday, June 11."], ["how long until february 30th", null],
]));

test("clock times and time zones, with daylight time", () => all([
  ["what time is it in new york", "It's 10:20 AM in New York."], ["what's the time in tokyo", "It's 11:20 PM in Tokyo."], ["what time is it in auckland", "It's 2:20 AM on Thursday in Auckland."], ["what time is it in mumbai", "It's 7:50 PM in Mumbai."],
  ["what time is it in atlantis", null], ["how long until 5 pm", "7 hours and 40 minutes."], ["how long until noon", "2 hours and 40 minutes."], ["how many minutes until 10 am", "40 minutes."], ["what time will it be in 45 minutes", "It'll be 10:05 AM."], ["what time was it 2 hours ago", "It was 7:20 AM."],
  ["what's 40 minutes before 1:15 pm", "That's 12:35 PM."], ["what's the time difference between london and tokyo", "Tokyo is 8 hours ahead of London."], ["when it's 11 pm in denver what time is it in paris", "7:00 AM the next day in Paris."],
]));

test("not taken: commands, conversation, and questions that only look like sums or dates", () => {
  for (const q of ["set a timer for 5 minutes", "remind me in 2 hours to call sam", "volume 40 percent", "turn it up 10 percent", "open notepad", "how long is the river nile", "how many people live in ohio", "what is 5g", "what time does the store open", "when is the next train", "call 555-1234",
    "what's the date of the moon landing", "how long until my meeting", "in 5 minutes", "in a cup", "i have 3 dogs and 2 cats", "what is may", "who is april", "what is the second world war", "a pound of feathers", "how far is it to denver", "monday", "today", "5", "", "   "])
    assert.equal(say(q), null, q);
});

test("going on from the last exact answer, and only from that", () => {
  const T = [{ who: "owner", text: "what's 8 times 9" }, { who: "me", text: "That's 72." }];
  assert.equal(say("and divided by 8", T), "That's 9.");
  assert.equal(say("now add 28", T), "That's 100.");
  assert.equal(say("divide that by 0", T), "You can't divide by zero.");
  assert.equal(say("times 2", [{ who: "me", text: "There are 72 of them, sir." }]), null);
  assert.equal(say("times 2"), null);
});

test("goes before the calculator command but never before another command or a correction", () => {
  assert.equal(exactFirst({ kind: "none" }), true);
  assert.equal(exactFirst({ kind: "run", steps: [{ action: "calc" }] }), true);
  assert.equal(exactFirst({ kind: "run", steps: [{ action: "timer" }] }), false);
  assert.equal(exactFirst({ kind: "correction" }), false);
});

test("the calculator command keeps the decimal point (it said 600 for 7.5 times 8)", () => {
  const st = matchCommand("what's 7.5 times 8");
  assert.equal(st.action, "calc");
  assert.equal(calculate(st.args.expr), 60);
});

test("plain form, places and clock words", () => {
  assert.equal(plainForm("Hey Argus, could you tell me what's 5% of $1,200 please?"), "what is 5 percent of 1200 dollars");
  assert.equal(zoneOf("denver"), "America/Denver");
  assert.equal(zoneOf("reykjavik"), "Atlantic/Reykjavik");
  assert.equal(clockOf("5"), null);
  assert.equal(clockOf("12 am"), 0);
  assert.equal(clockOf("25:00"), null);
});

test("number words, slashes and past dates (review, 2026-12-28)", () => all([
  ["what is three point one four times 2", "That's 6.28."], ["twenty twenty six minus nineteen ninety", "That's 36."], ["what is five fifty plus 1", "That's 551."], ["what is one hundred and five plus two", "That's 107."], ["two thousand three hundred plus one", "That's 2301."],
  ["what's 9/11", null], ["what is 24/7", null], ["what's 10/2", "That's 5."], ["how many days until january 1 2026", "January 1, 2026 was 496 days ago."], ["how many days until yesterday", null],
  ["what day is today", "It's Wednesday, May 12."], ["what is the date today", "It's Wednesday, May 12."], ["what is the time difference between here and tokyo", "Tokyo is 14 hours ahead of here."],
  ["what time was it 40 hours ago", "It was 5:20 PM on Monday."], ["what time will it be in 50 hours", "It'll be 11:20 AM on Friday."],
]));

test("the nights the clocks change (Chicago)", () => {
  const at = (q, y, m, d, h, min) => exactAnswer(q, { now: new Date(y, m, d, h, min) });
  assert.equal(at("what time will it be in 3 hours", 2027, 2, 13, 23, 30), "It'll be 3:30 AM tomorrow.");
  assert.equal(at("what time will it be in 3 hours", 2027, 10, 6, 23, 30), "It'll be 1:30 AM tomorrow.");
  assert.equal(at("how long until 9 am", 2027, 2, 13, 23, 30), "8 hours and 30 minutes.");
  assert.equal(at("how long until 9 am", 2027, 10, 6, 23, 30), "10 hours and 30 minutes.");
});
