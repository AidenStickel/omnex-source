// Builds docs/Omnex_Login_Ideas.pdf: 20 ideas for the Omnex sign in / sign up page.
// Deterministic, no network, no AI: Node writes the HTML below, then Microsoft Edge
// (headless) prints it to PDF. Read-only on every project source file.
//
//   node docs/build-login-ideas-pdf.mjs            -> writes the PDF
//   node docs/build-login-ideas-pdf.mjs --html X   -> also copies the HTML to X

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "Omnex_Login_Ideas.pdf");
const logoPath = join(here, "..", "src", "assets", "omnex-logo.png");
const logo = `data:image/png;base64,${readFileSync(logoPath).toString("base64")}`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const md = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\[A\]/g, '<span class="tag">assumption</span>');

// ---------- the 20 ideas ----------
// [name, description, value, effort, privacy/security note or ""]
const sections = [
  ["Account security", "Protect the account that unlocks every synced chat, project and memory.", [
    ["Two-factor sign-in (authenticator app)", "After the password, ask for a 6-digit code from an authenticator app such as Microsoft Authenticator or 1Password. Supabase Auth supports TOTP factors natively [1].", "A stolen password alone no longer opens the account.", "M", "Codes are generated on the user's phone. Omnex stores only the factor ID, never the shared secret."],
    ["Passkeys (Windows Hello, Touch ID)", "Offer “Sign in with a passkey” so the user signs in with a fingerprint, face or PIN instead of a password. Uses WebAuthn inside the Tauri webview [2].", "Fastest sign-in, and passkeys cannot be phished.", "L", "Private keys never leave the device's secure hardware. WebAuthn support differs between WebView2 (Windows) and WKWebView (Mac) [A]."],
    ["Account recovery codes", "When 2FA is turned on, show ten one-time recovery codes with Copy, Save as file and Print buttons.", "The user can still get in after losing the phone.", "M", "Store only hashes of the codes on the server. Each code works once."],
    ["Trusted device for 30 days", "A “Trust this PC” checkbox on the 2FA step skips the code on this device for 30 days.", "Less friction on the user's own Windows or Mac machine.", "S", "Trust is per device and can be revoked from the device list (idea 18)."],
    ["Auto-lock and quick unlock", "Lock Omnex after a chosen idle time (15 min, 1 h, never). Unlock with Windows Hello or Touch ID instead of a full sign-in.", "Shared or unattended PCs stay private without constant re-login.", "M", "The session token stays in the OS keychain. The lock screen hides all chat content [A]."],
    ["New-device sign-in alert", "Email the user when the account signs in from a new device, with a “This wasn't me” link that signs out all sessions.", "Early warning of account takeover.", "M", "Sent through a Supabase Auth hook or Edge Function [1]. The email contains device name and approximate time only."],
    ["Leaked password check", "Block passwords that appear in known breach lists during sign-up and password change. Supabase offers leaked password protection built in [1].", "Stops weak, reused passwords at the door.", "S", "Supabase checks with a k-anonymity range query. The full password never leaves the request [1]."],
  ]],
  ["Sync passphrase", "API keys and secrets are encrypted with a passphrase before upload. These ideas keep that passphrase strong and recoverable.", [
    ["Passphrase strength meter", "Live meter under the passphrase field with plain-language hints (“add a fourth word”). Runs fully on the device.", "Users pick a passphrase that actually protects their keys.", "S", "The meter runs locally. Nothing about the passphrase is sent anywhere."],
    ["Passphrase recovery kit", "After the passphrase is set, offer a one-page kit to print or save: account email, passphrase blank to fill by hand, and a QR code with a recovery key.", "Without it, a forgotten passphrase means re-entering every API key.", "S", "The server cannot recover the passphrase by design. The kit is generated on the device and never uploaded."],
    ["“Two secrets” explainer", "A short card on the passphrase step: “Your password signs you in. Your passphrase unlocks your API keys. We never see the passphrase.”", "Fewer support questions and fewer people reusing their password as the passphrase.", "S", "Optionally warn when the passphrase equals the account password, checked locally."],
  ]],
  ["Convenience", "Make signing in faster on a desktop app.", [
    ["Email one-time code", "“Email me a code” as an alternative to a password. The user types the 6-digit code into Omnex. Supabase supports email OTP [1].", "No password to remember. Avoids the browser-to-app hand-off that magic links need on desktop.", "S", "Codes expire after a short window and are single use."],
    ["More sign-in providers", "Add “Continue with Microsoft”, “Continue with Apple” and “Continue with GitHub” next to Google. All are Supabase OAuth providers [1].", "Users sign in with the account they already use for work or coding.", "M", "Apple sign-in may hide the real email address by default."],
    ["Account switcher", "Remember signed-in accounts on this PC and show them as avatars, so a user can switch between personal and work accounts.", "One install serves more than one account.", "M", "Each account's local data stays in its own encrypted folder [A]."],
    ["Show password and Caps Lock warning", "An eye icon to reveal the password and a small “Caps Lock is on” notice.", "Fewer failed sign-ins and lockouts.", "S", ""],
  ]],
  ["Onboarding and personalization", "Help a new user understand the choices on day one.", [
    ["Offline mode explainer", "Clicking “Use offline on this PC” opens a short panel: what works offline, what does not sync, and that the user can sign in later and upload everything.", "The offline choice feels safe instead of like a dead end.", "S", "Make clear that offline data lives only on this PC and has no cloud backup."],
    ["Live theme preview", "During sign-up, four small cards preview Omnex Dark, Aurora Glass, Bento Board and Synthwave Command. Clicking one re-skins the login page live.", "The app feels personal before the first chat.", "S", "The choice syncs as a normal setting."],
    ["Bring local data into the account", "On first sign-in, detect existing local chats and projects and offer “Upload my existing data” with a count of items and an estimated size.", "Existing offline users keep everything when they create an account.", "L", "API keys found locally are encrypted with the passphrase before upload. Show a merge summary before anything leaves the PC."],
  ]],
  ["Sync status", "Show the state of the account and its devices at a glance.", [
    ["Signed-in device list", "After sign-in, a “Your devices” section lists each Windows and Mac device with last-seen time and a Sign out button.", "The user sees where the account is active and can cut off a lost laptop.", "M", "Signing out a device revokes its refresh token. Local data on that device is not wiped remotely [A]."],
    ["Last-sync summary", "A welcome-back line: “Last synced 2 min ago from MacBook Air · 3 new chats.” Shows a warning badge when there are sync conflicts.", "Confidence that the latest work is on this device.", "M", ""],
    ["Connection status pill", "A small pill on the login page: Online, Offline or Service degraded, based on reaching the Supabase project.", "Explains failed sign-ins and steers users to offline mode when the service is down.", "S", "The check calls only the Omnex Supabase health endpoint [A]."],
  ]],
];

let n = 0;
const effortLabel = { S: "Small", M: "Medium", L: "Large" };
const ideaCard = ([name, desc, value, effort, note]) => {
  n += 1;
  return `<div class="idea">
    <div class="num">${n}</div>
    <div class="body">
      <div class="ihead"><h3>${esc(name)}</h3><span class="eff eff-${effort}">Effort ${effort} · ${effortLabel[effort]}</span></div>
      <p>${md(desc)}</p>
      <p class="val"><b>Value:</b> ${md(value)}</p>
      ${note ? `<p class="note"><b>Privacy / security:</b> ${md(note)}</p>` : ""}
    </div>
  </div>`;
};
const sectionHtml = sections
  .map(([title, blurb, ideas], i) => `<div class="sect${i ? " brk" : ""}"><div class="label">SECTION ${i + 1}</div><h2>${esc(title)}</h2><p class="blurb">${esc(blurb)}</p>${ideas.map(ideaCard).join("")}</div>`)
  .join("");
if (n !== 20) throw new Error(`Expected 20 ideas, got ${n}`);

// summary table
let k = 0;
const summaryRows = sections
  .map(([title, , ideas]) => ideas.map(([name, , , eff]) => `<tr><td class="c">${++k}</td><td>${esc(name)}</td><td>${esc(title)}</td><td class="c">${eff}</td></tr>`).join(""))
  .join("");

const firstFive = [
  ["8", "Passphrase strength meter", "Small, local, and protects the one secret Omnex can never reset."],
  ["9", "Passphrase recovery kit", "End-to-end encryption means a lost passphrase loses the keys. This prevents that."],
  ["14", "Show password and Caps Lock warning", "Cheapest fix for the most common failed sign-in."],
  ["15", "Offline mode explainer", "Makes the already-decided offline link understandable."],
  ["1", "Two-factor sign-in (authenticator app)", "Native in Supabase, and the biggest jump in account safety for medium effort."],
];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex Login Ideas</title>
<style>
@page { size: Letter; margin: 0.65in 0.7in 0.75in; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 10.2pt; line-height: 1.42; margin: 0; }
.page { break-after: page; }
.cover { height: 9.4in; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
  background: radial-gradient(circle at 50% 38%, #f1e8ff 0, #ffffff 60%); border-radius: 18px; }
.cover img { width: 2.6in; }
.cover h1 { font-size: 30pt; margin: 18px 0 4px; letter-spacing: -0.5px; }
.cover .sub { font-size: 13pt; color: #5b5378; margin: 0; }
.cover .tagline { margin-top: 26px; font-size: 11pt; color: #8b3df0; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase; }
.cover .meta { margin-top: 40px; font-size: 9pt; color: #7a7396; }
.label { font-size: 8pt; font-weight: 700; letter-spacing: 1.6px; color: #8b3df0; }
h1 { font-size: 21pt; margin: 2px 0 10px; }
h2 { font-size: 16pt; margin: 2px 0 4px; color: #15112a; }
h3 { font-size: 11.5pt; margin: 0; }
.blurb { color: #5b5378; margin: 0 0 12px; }
.brk { break-before: page; }
.idea { display: flex; gap: 12px; border: 1px solid #e3dcf3; border-left: 4px solid #8b3df0; border-radius: 8px; padding: 10px 12px; margin: 0 0 10px; break-inside: avoid; }
.num { flex: 0 0 34px; height: 34px; border-radius: 9px; background: #8b3df0; color: #fff; font-weight: 800; font-size: 13pt; display: flex; align-items: center; justify-content: center; }
.body { flex: 1; }
.body p { margin: 4px 0 0; }
.ihead { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.eff { font-size: 8pt; font-weight: 700; padding: 2px 8px; border-radius: 10px; white-space: nowrap; }
.eff-S { background: #e3f7ec; color: #1d7a4a; } .eff-M { background: #fff3dc; color: #9a6200; } .eff-L { background: #fde6e6; color: #a8322f; }
.val { color: #2d2648; }
.note { font-size: 9pt; color: #4a4366; background: #f6f2fd; padding: 4px 8px; border-radius: 5px; }
.tag { font-size: 7.5pt; font-weight: 700; color: #9a6200; background: #fff3dc; padding: 0 5px; border-radius: 3px; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
th, td { border-bottom: 1px solid #e8e2f5; padding: 5px 6px; text-align: left; vertical-align: top; }
th { background: #f3eefc; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.6px; color: #4a4366; }
td.c, th.c { text-align: center; }
.callout { background: #15112a; color: #ece9f6; border-radius: 10px; padding: 12px 16px; margin: 12px 0; }
.callout b { color: #b384f8; }
.five { counter-reset: f; padding: 0; list-style: none; }
.five li { display: flex; gap: 12px; padding: 9px 0; border-bottom: 1px solid #e8e2f5; }
.five .rk { flex: 0 0 30px; height: 30px; border-radius: 50%; background: #8b3df0; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.foot { font-size: 8.8pt; color: #4a4366; }
ul.tight li { margin: 2px 0; }
</style></head><body>

<section class="page"><div class="cover">
  <img src="${logo}" alt="Omnex logo">
  <h1>Sign In &amp; Sign Up Page</h1>
  <p class="sub">20 ideas for what else the login page could offer</p>
  <div class="tagline">Every AI. One destination.</div>
  <div class="meta">Omnex product ideas · November 2026 · Draft for owner review</div>
</div></section>

<section class="page">
  <div class="label">INTRODUCTION</div>
  <h1>What this document is</h1>
  <p>Omnex will show a sign in / sign up page right after the animated logo intro. These decisions are already made and are <b>not</b> repeated in the list below:</p>
  <ul class="tight">
    <li>Accounts run on Supabase Auth [1].</li>
    <li>Sign-in with email + password, and with Google.</li>
    <li>Sign-in is required. A small “Use offline on this PC” link skips it.</li>
    <li>API keys and secrets are end-to-end encrypted with a sync passphrase before upload.</li>
    <li>Chats, projects, memories, settings, tasks and templates sync across Windows and Mac.</li>
  </ul>
  <p>The 20 ideas are grouped into five sections. Each card gives a short description, the value to the user, a rough effort size and, where it matters, a privacy or security note.</p>
  <h2>How to read effort</h2>
  <table><thead><tr><th>Size</th><th>Meaning</th></tr></thead><tbody>
    <tr><td><span class="eff eff-S">S</span></td><td>UI-only or a single Supabase setting. About 1 to 2 days.</td></tr>
    <tr><td><span class="eff eff-M">M</span></td><td>New UI plus backend work (Supabase table, hook or Rust command). About 3 to 7 days.</td></tr>
    <tr><td><span class="eff eff-L">L</span></td><td>Cross-platform or data-migration work with real edge cases. One to three weeks.</td></tr>
  </tbody></table>
  <div class="callout"><b>Inferences and assumptions.</b> Effort sizes are estimates for one developer familiar with the codebase. Supabase feature availability reflects its public documentation and plan tiers as understood at writing time [1]. Items marked <span class="tag">assumption</span> are design choices the author inferred.</div>
  <h2>All 20 at a glance</h2>
  <table><thead><tr><th class="c">#</th><th>Idea</th><th>Section</th><th class="c">Effort</th></tr></thead><tbody>${summaryRows}</tbody></table>
</section>

<section class="page">${sectionHtml}</section>

<section class="page">
  <div class="label">CLOSING</div>
  <h1>How to pick</h1>
  <p>Score each idea on three questions. Build the ones that score high on the first two and low on the third.</p>
  <ol class="tight">
    <li><b>Does it prevent data loss or account takeover?</b> Security and recovery come first in an end-to-end encrypted app.</li>
    <li><b>Does it remove friction from every sign-in?</b> Small, frequent wins beat rare, large ones.</li>
    <li><b>Does it need new backend or cross-platform work?</b> Prefer Supabase settings and local UI first.</li>
  </ol>
  <h2>Recommended first five</h2>
  <ul class="five">${firstFive.map(([id, name, why], i) => `<li><div class="rk">${i + 1}</div><div><b>Idea ${id}: ${esc(name)}</b><br>${esc(why)}</div></li>`).join("")}</ul>
  <p>Together these are four Small items and one Medium item, roughly <b>1.5 to 2 weeks</b> of work <span class="tag">assumption</span>. Passkeys (idea 2) and data import (idea 17) are the best follow-ups once the basics ship.</p>
  <h2>References</h2>
  <p class="foot">
  [1] Supabase, “Auth,” Supabase Docs. [Online]. Available: https://supabase.com/docs/guides/auth (not accessed while writing; cited from prior knowledge).<br>
  [2] W3C, “Web Authentication: An API for accessing Public Key Credentials, Level 2,” W3C Recommendation, Apr. 2021.<br>
  [3] IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>, IEEE, 2021.</p>
  <p class="foot">Generated by <code>docs/build-login-ideas-pdf.mjs</code>. Rerun with <code>node docs/build-login-ideas-pdf.mjs</code>.</p>
</section>
</body></html>`;

const work = mkdtempSync(join(tmpdir(), "omnex-login-ideas-"));
const htmlPath = join(work, "ideas.html");
writeFileSync(htmlPath, html, "utf8");
const htmlArg = process.argv.indexOf("--html");
if (htmlArg > 0 && process.argv[htmlArg + 1]) copyFileSync(htmlPath, process.argv[htmlArg + 1]);

const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");

execFileSync(edge, [
  "--headless",
  "--disable-gpu",
  "--no-pdf-header-footer",
  `--user-data-dir=${join(work, "profile")}`,
  `--print-to-pdf=${out}`,
  pathToFileURL(htmlPath).href,
]);
console.log(`Wrote ${out}`);
