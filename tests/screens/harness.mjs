// N201: renders real Omnex screens (the .tsx files in src/) in a fake browser page (happy-dom) so the
// screen tests in tests/ui can click buttons and read what the page shows. Tauri's own mock IPC stands in
// for the Rust side: each test answers the commands a screen asks for and sees every command it sends.
// Vite loads the .tsx files the same way the app build does. No window, network or Rust build is needed.
import { Window } from "happy-dom";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const page = new Window({ url: "http://localhost:1420/", width: 1280, height: 800 });
// Every browser name the screens use (window, document, HTMLElement, Event, localStorage...) points at the fake page.
for (const key of Object.getOwnPropertyNames(page)) {
  if (key in globalThis && !["window", "document", "navigator", "localStorage", "sessionStorage", "location", "history", "self", "top", "parent"].includes(key)) continue;
  try {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: page[key] });
  } catch {
    // A few Node globals cannot be replaced; the screens never need them from the page.
  }
}
globalThis.window = page;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
page.confirm = () => true;
page.alert = () => {};

const { mockIPC, clearMocks } = await import("@tauri-apps/api/mocks");
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { createServer } = await import("vite");

let server = null;
/** Screens still drawn; close() removes them so a failed test never leaves timers running. */
const mounted = new Set();
/** Loads a screen module from src/ (for example "src/pages/ImprovePage.tsx"). */
export async function load(path) {
  server ??= await createServer({
    root,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    oxc: { jsx: { runtime: "automatic" } },
  });
  return server.ssrLoadModule(resolve(root, path));
}

/** Removes every screen, stops the page's timers and the module loader. Call once after the last test. */
export async function close() {
  for (const unmount of [...mounted]) await unmount().catch(() => {});
  clearMocks();
  await server?.close();
  server = null;
  await page.happyDOM.abort();
  await page.happyDOM.close();
}

/**
 * Draws a screen. `answers` maps a Rust command name to its reply (a value or a function of the arguments).
 * A command with no answer fails like a missing command would. Returns helpers to read and click the page.
 */
export async function render(element, answers = {}) {
  const calls = [];
  clearMocks();
  mockIPC(
    async (cmd, args) => {
      calls.push({ cmd, args });
      if (!(cmd in answers)) throw `No answer for ${cmd} in this test.`;
      const a = answers[cmd];
      return typeof a === "function" ? a(args) : a;
    },
    { shouldMockEvents: true },
  );
  const host = page.document.createElement("div");
  page.document.body.appendChild(host);
  const rootNode = createRoot(host);
  await React.act(async () => rootNode.render(element));
  await settle();
  const text = () => host.textContent.replace(/\s+/g, " ").trim();
  const buttons = () => [...host.querySelectorAll("button")];
  const button = (label) => {
    const b = buttons().find((x) => x.textContent.replace(/\s+/g, " ").trim() === label) ?? buttons().find((x) => x.textContent.includes(label));
    if (!b) throw new Error(`No "${label}" button. Buttons: ${buttons().map((x) => x.textContent.trim()).join(" | ")}`);
    return b;
  };
  const click = async (label, how = "click") => {
    const b = typeof label === "string" ? button(label) : label;
    await React.act(async () => {
      if (how === "mousedown") b.dispatchEvent(new page.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      else b.click();
    });
    await settle();
  };
  const sent = (cmd) => calls.filter((c) => c.cmd === cmd);
  const unmount = async () => {
    if (!mounted.delete(unmount)) return;
    await React.act(async () => rootNode.unmount());
    host.remove();
  };
  mounted.add(unmount);
  return { host, text, button, buttons, click, calls, sent, unmount, settle };
}

/** Lets pending replies and state updates finish (`ms` also lets short timers run). */
export async function settle(ms = 0) {
  for (let i = 0; i < 3; i++) {
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  }
}

/** Settles until `ok()` is true (or `ms` passes), for steps whose time depends on how busy the PC is: a fixed
 *  settle(10) failed now and then while a Rust build ran next to the tests. */
export async function settleUntil(ok, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await settle(10);
}

export { React };
