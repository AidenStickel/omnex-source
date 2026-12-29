// Argus Mind inbox (answer 10): email parsing (MIME parts, quoted-printable, base64, encoded words) and summaries,
// which email "reply to Sam" means, Discord / Phone Link notifications as messages, the calendar feed (with repeats),
// "tomorrow at 3 pm", the spoken agenda and reminders. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeWords, headers, inboxLine, parseFrom, parseMail, pickMail, plainBody, presetFor, replySubject, MAIL_PRESETS } from "../../src/lib/argus/mind/mail.ts";
import { appOf, messages, messagesLine, openTarget, pickMsg } from "../../src/lib/argus/mind/toasts.ts";
import { agendaLine, dueReminders, icsTime, keepLocal, parseIcs, parseWhen, reminderLine } from "../../src/lib/argus/mind/calendar.ts";

const NOW = new Date(2026, 11, 26, 15, 0, 0).getTime(); // Saturday 3 pm
const DAY = 86_400_000;

test("encoded words, headers and senders", () => {
  assert.equal(decodeWords("=?UTF-8?B?Q2Fmw6k=?= plans"), "Café plans");
  assert.equal(decodeWords("=?utf-8?Q?Caf=C3=A9_time?="), "Café time");
  assert.equal(decodeWords("=?UTF-8?B?SGk=?= =?UTF-8?B?IHRoZXJl?="), "Hi there", "adjacent words join");
  assert.deepEqual(headers("Subject: Long\r\n subject\r\nFrom: a@b.c"), { subject: "Long subject", from: "a@b.c" });
  assert.deepEqual(parseFrom('"Sam Lee" <sam@x.com>'), { name: "Sam Lee", addr: "sam@x.com" });
  assert.deepEqual(parseFrom("sam@x.com"), { name: "sam@x.com", addr: "sam@x.com" });
});

test("bodies: plain, quoted-printable, base64, multipart, html", () => {
  assert.equal(plainBody("text/plain", "quoted-printable", "Caf=C3=A9 at 5=\r\npm"), "Café at 5pm");
  assert.equal(plainBody("text/plain", "base64", "SGVsbG8gdGhlcmU="), "Hello there");
  const mp = '--b1\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSee you Friday\r\n> old quote\r\n--b1\r\nContent-Type: text/html\r\n\r\n<p>See you Friday</p>\r\n--b1--';
  assert.equal(plainBody('multipart/alternative; boundary="b1"', "", mp), "See you Friday");
  assert.equal(plainBody("text/html", "", "<style>x{}</style><p>Hi&nbsp;there</p><br>Bye"), "Hi there\n\nBye");
  const nested = '--o\r\nContent-Type: multipart/alternative; boundary="i"\r\n\r\n--i\r\nContent-Type: text/plain\r\n\r\nInner text\r\n--i--\r\n--o--';
  assert.equal(plainBody('multipart/mixed; boundary="o"', "", nested), "Inner text");
});

test("mails, inbox line, which one to reply to", () => {
  const raw = (uid, seen, from, subject) => ({ seq: uid, uid, seen, header: `From: ${from}\r\nSubject: ${subject}\r\nMessage-ID: <m${uid}@x>\r\nContent-Type: text/plain\r\n`, text: `Body ${uid}` });
  const mails = [raw(3, false, '"Sam Lee" <sam@x.com>', "Friday plans"), raw(2, false, "Pat <pat@y.com>", "Invoice"), raw(1, true, "news@z.com", "Weekly")].map(parseMail);
  assert.equal(mails[0].from, "Sam Lee");
  assert.equal(mails[0].messageId, "<m3@x>");
  assert.equal(mails[0].body, "Body 3");
  assert.equal(inboxLine(mails), "You have 2 new emails: Sam Lee about Friday plans; Pat about Invoice.");
  assert.equal(inboxLine([mails[2]]), "No new email. The newest is from news@z.com about Weekly.");
  assert.equal(inboxLine([]), "Your inbox is empty.");
  assert.equal(pickMail(mails, "sam")?.uid, 3);
  assert.equal(pickMail(mails, "the invoice email")?.uid, 2);
  assert.equal(pickMail(mails, "last")?.uid, 3);
  assert.equal(pickMail(mails, "nobody"), null);
  assert.equal(replySubject("Friday plans"), "Re: Friday plans");
  assert.equal(replySubject("RE: x"), "RE: x");
  assert.equal(presetFor("me@gmail.com"), "gmail");
  assert.match(MAIL_PRESETS.outlook.note, /OAuth/);
});

test("Discord and phone texts from Windows notifications; replies are approve-and-paste", () => {
  assert.equal(appOf("com.squirrel.Discord.Discord"), "discord");
  assert.equal(appOf("Microsoft.YourPhone_8wekyb3d8bbwe!App"), "phone");
  assert.equal(appOf("Microsoft.Windows.Explorer"), null);
  const toasts = [
    { id: 1, app: "com.squirrel.Discord.Discord", at: NOW - 1000, texts: ["Alex (#general)", "gg tonight?"] },
    { id: 2, app: "Microsoft.YourPhone_8wekyb3d8bbwe!App", at: NOW - 500, texts: ["Mom", "Call me when you can"] },
    { id: 3, app: "Chrome", at: NOW, texts: ["Download done"] },
    { id: 4, app: "com.squirrel.Discord.Discord", at: NOW - 3 * DAY, texts: ["Old", "old"] },
  ];
  const ms = messages(toasts, NOW - DAY);
  assert.deepEqual(ms.map((m) => [m.app, m.who, m.text]), [["phone", "Mom", "Call me when you can"], ["discord", "Alex (#general)", "gg tonight?"]]);
  assert.equal(messagesLine(ms, "phone"), "1 new text. Mom by text: “Call me when you can”.");
  assert.equal(messagesLine(ms, "discord"), "1 new Discord message. Alex (#general) on Discord: “gg tonight?”.");
  assert.equal(messagesLine([], "all"), "No new messages.");
  assert.equal(pickMsg(ms, "mom")?.id, 2);
  assert.equal(pickMsg(ms, "last")?.id, 2);
  assert.equal(openTarget("discord"), "Discord");
});

test("calendar feed: times, repeats, cancellations", () => {
  assert.equal(icsTime("20261227T150000Z").at, Date.UTC(2026, 11, 27, 15));
  assert.deepEqual(icsTime("20261227"), { at: new Date(2026, 11, 27).getTime(), allDay: true });
  assert.equal(icsTime("nope"), null);
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT", "UID:a", "SUMMARY:Dentist", "DTSTART:20261227T100000", "DTEND:20261227T110000", "LOCATION:Main St\\, Suite 2", "END:VEVENT",
    "BEGIN:VEVENT", "UID:b", "SUMMARY:Standup", "DTSTART:20261201T090000", "DTEND:20261201T091500", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "END:VEVENT",
    "BEGIN:VEVENT", "UID:c", "SUMMARY:Gone", "STATUS:CANCELLED", "DTSTART:20261227T120000", "END:VEVENT",
    "BEGIN:VEVENT", "UID:d", "SUMMARY:Holiday", "DTSTART;VALUE=DATE:20261228", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const from = new Date(2026, 11, 27).getTime();
  const ev = parseIcs(ics, from, from + 4 * DAY);
  assert.deepEqual(ev.map((e) => e.title), ["Dentist", "Holiday", "Standup", "Standup"]);
  assert.equal(ev[0].where, "Main St, Suite 2");
  assert.equal(ev[1].allDay, true);
  assert.equal(new Date(ev[2].start).getDay(), 1, "Monday");
  assert.equal(new Date(ev[3].start).getDay(), 3, "Wednesday");
});

test("tomorrow at 3 pm, agenda and reminders", () => {
  const w = parseWhen("dentist tomorrow at 3 pm", NOW);
  assert.equal(w.at, new Date(2026, 11, 27, 15, 0).getTime());
  assert.equal(w.rest, "dentist");
  assert.equal(parseWhen("lunch with sam on monday at noon", NOW).at, new Date(2026, 11, 28, 12, 0).getTime());
  assert.equal(parseWhen("call at 3", NOW).at, new Date(2026, 11, 26, 15, 0).getTime() + DAY, "3 o'clock has passed today: tomorrow");
  assert.equal(parseWhen("party on january 2", NOW).allDay, true);
  assert.equal(new Date(parseWhen("party on january 2", NOW).at).getFullYear(), 2027);
  assert.equal(parseWhen("just words", NOW), null);
  const e = { id: "x", title: "Dentist", start: NOW + 9 * 60_000, end: NOW + DAY, allDay: false, where: "Main St" };
  assert.match(agendaLine([e], "today"), /^Today you have 1 event: .+, Dentist at Main St\.$/);
  assert.equal(agendaLine([], "tomorrow"), "Nothing on your calendar tomorrow.");
  assert.deepEqual(dueReminders([e], 10, new Set(), NOW).map((x) => x.id), ["x"]);
  assert.deepEqual(dueReminders([e], 5, new Set(), NOW), [], "not yet");
  assert.deepEqual(dueReminders([e], 10, new Set(["x"]), NOW), [], "once");
  assert.deepEqual(dueReminders([e], 0, new Set(), NOW), [], "off");
  assert.equal(reminderLine(e, NOW), "Dentist starts in 9 minutes, at Main St.");
  assert.deepEqual(keepLocal([{ ...e, end: NOW - 1 }, e], NOW).map((x) => x.id), ["x"]);
});
