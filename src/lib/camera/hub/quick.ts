// Gestures hub quick menu: opens the small popup in this window (no page change) from the companion's Gestures
// button, Ctrl+Alt+G or the voice ("open the gesture menu"). Loaded only when first opened; one at a time.
let host: HTMLDivElement | null = null;
let unmount: (() => void) | null = null;

export const quickOpen = () => !!host;

export function closeQuickMenu() {
  unmount?.();
  unmount = null;
  host?.remove();
  host = null;
}

export async function openQuickMenu(): Promise<void> {
  if (host) return void host.querySelector<HTMLInputElement>("input[type=search]")?.focus();
  const el = document.createElement("div");
  el.className = "hub-quick-host";
  host = el;
  document.body.appendChild(el);
  const [{ createRoot }, { createElement }, { QuickMenu }] = await Promise.all([import("react-dom/client"), import("react"), import("../../../components/camera/hub/QuickMenu")]);
  if (host !== el) return;
  const root = createRoot(el);
  root.render(createElement(QuickMenu, { onClose: closeQuickMenu }));
  unmount = () => root.unmount();
}

/** Ctrl+Alt+G opens or closes it (wherever you are in Omnex). */
export function isQuickKey(e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "key">): boolean {
  return e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.key.toLowerCase() === "g";
}
