// Pill Tabs phase 2 (Argus and Camera hubs): like HubActions (components/pills/PillShell.tsx), but it also tells
// the page whether its buttons went up to the hub's title row (Clean Slate) or stay in the page (classic looks,
// screen tests). The Camera page uses that to draw its own section tabs on the title row.
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The title row's button slot (#px-acts), once the page has drawn; null outside Clean Slate. */
export function useTitleSlot(): { slot: HTMLElement | null; checked: boolean } {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    setSlot(document.getElementById("px-acts"));
    setChecked(true);
  }, []);
  return { slot, checked };
}

/** Draws `children` on the title row when there is one, else in place (`fallback` wraps them there). */
export function TitleSlot(props: { children: ReactNode; fallback?: (c: ReactNode) => ReactNode }) {
  const { slot, checked } = useTitleSlot();
  if (!checked) return null;
  if (slot) return createPortal(props.children, slot);
  return <>{props.fallback ? props.fallback(props.children) : props.children}</>;
}

/** Advanced mode (Simple / Advanced in the header), read from <html data-mode> so pages work without the
 *  settings context (screen tests) and follow a switch at once. */
export function useAdvanced(): boolean {
  const read = () => typeof document !== "undefined" && document.documentElement.dataset.mode === "advanced";
  const [adv, setAdv] = useState(read);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const ob = new MutationObserver(() => setAdv(read()));
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
    setAdv(read());
    return () => ob.disconnect();
  }, []);
  return adv;
}
