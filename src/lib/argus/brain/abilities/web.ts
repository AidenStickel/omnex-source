// Argus brain part 2, Task 4: websites in the owner's signed-in Chrome, and the accounts he named (Gmail, Google
// Calendar, Discord, Steam). Run by the driver (brain/web.ts via brain/part2.ts). Reading and preparing run; anything
// that sends, posts or buys asks for a spoken yes (the "send" abilities by their names; page buttons by their labels).
// Reached by name through the note (likelyNote), so the fixed tool list stays the same. Pure. Tests: brainWeb.test.mjs.
import { ext, NONE, num, schema, str, type Ability, type Args } from "../abilities.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const BOOL = (description: string) => ({ type: "boolean" as const, description });
const made = (a: Ability, label: (x: Args) => string): Ability => ({ ...a, covers: [], label, long: true });

export const WEB_ABILITIES: Ability[] = [
  made(ext("browser_open", "Open a website in the owner's own Chrome (signed in to their accounts), then read it. For doing things on a site.", schema([["url", str("the address, like amazon.com")]]), "undoable",
    ["in chrome", "on the website", "log in to", "my account on", "go to the site"]), (a) => `Open ${s(a, "url")} in Chrome`),
  made(ext("browser_read", "Read the page open in Chrome (the one Argus opened, else the one in front): its text and what can be clicked.", NONE, "safe",
    ["this page", "the page", "whats on this site", "read the website", "summarize this page"]), () => "Read the page"),
  made(ext("browser_click", "Click a link or button on the Chrome page by its label. Sends, posts and buys ask first.", schema([["target", str("the label, like Reply or Add to cart")]]), "undoable",
    ["click on the page", "press the link"]), (a) => `Click “${s(a, "target")}” on the page`),
  made(ext("browser_type", "Type into a box on the Chrome page, found by its label.", schema([["target", str("the box's label, like Search")], ["text", str("what to type")], ["enter", BOOL("press Enter after (asks if it sends)"), false]]), "undoable",
    ["type on the page", "fill in the website", "search the site for"]), (a) => `Type into ${s(a, "target")} on the page`),
  made(ext("browser_key", "Press a key on the Chrome page, like Enter or Escape. Enter asks first when it would send.", schema([["key", str("the key, like Enter")]]), "undoable", []), (a) => `Press ${s(a, "key")} on the page`),
  made(ext("gmail_check", "Open the owner's Gmail (inbox, or a search like from:dad or is:unread) and read it.", schema([["search", str("a Gmail search, or empty for the inbox"), false]]), "safe",
    ["email", "emails", "gmail", "inbox", "any mail", "unread", "my mail"]), () => "Check Gmail"),
  made(ext("gmail_draft", "Write a new Gmail email and leave it ready, not sent.", schema([["to", str("who to, an address or a name")], ["subject", str("the subject")], ["body", str("the message")]]), "undoable",
    ["write an email", "draft an email", "email to", "reply to"]), (a) => `Draft an email to ${s(a, "to")}`),
  made(ext("gmail_send", "Send the email that's ready in Gmail (only after the owner said to send it).", NONE, "ask", ["send the email", "send it", "send that email"]), () => "Send the email"),
  made(ext("google_calendar_day", "Open Google Calendar on a day and read the events.", schema([["day", str("today, tomorrow, friday or 2026-12-30")]]), "safe",
    ["google calendar", "my schedule", "whats on my calendar", "am i free"]), (a) => `Check Google Calendar for ${s(a, "day") || "today"}`),
  made(ext("google_calendar_add", "Add an event to the owner's Google Calendar.", schema([["title", str("what it is")], ["when", str("day and time, like tomorrow 3pm")], ["minutes", num("how long", 5, 1440), false], ["details", str("notes"), false]]), "undoable",
    ["add to my calendar", "put on my calendar", "schedule", "book a time", "calendar event"]), (a) => `Add “${s(a, "title")}” to Google Calendar`),
  made(ext("discord_read", "Open Discord in Chrome and read the messages there.", NONE, "safe", ["discord", "any messages on discord", "whats new on discord"]), () => "Read Discord"),
  made(ext("discord_draft", "Write a message in the open Discord chat's box, not sent.", schema([["text", str("the message")]]), "undoable", ["message on discord", "write on discord", "tell them on discord"]), () => "Write the Discord message"),
  made(ext("discord_send", "Send the message written in the Discord box (only after the owner said to send it).", NONE, "ask", ["send it on discord", "send the message"]), () => "Send the Discord message"),
  made(ext("steam_open", "Open Steam: the library, friends, downloads and updates, or the store (searching a game).", schema([["what", str("which page", ["library", "friends", "downloads", "updates", "store"])], ["name", str("a game to look up in the store"), false]]), "undoable",
    ["steam", "my steam friends", "steam updates", "steam store", "steam library"]), (a) => `Open Steam ${s(a, "what")}`),
];
