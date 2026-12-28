// Pill Tabs phase 2: page buttons on the hub title row (HubActions) must leave with their page.
import { useEffect, useState, type RefObject } from "react";

/** True while the element's page is on screen. Kept pages (Code, Developer) hide with the `hidden` attribute
 *  instead of unmounting, so their title-row buttons must leave with them. */
export function useShown(ref: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setShown(!el.closest("[hidden]"));
    check();
    const host = el.closest(".code-host, .keep-host");
    if (!host) return;
    const mo = new MutationObserver(check);
    mo.observe(host, { attributes: true, attributeFilter: ["hidden"] });
    return () => mo.disconnect();
  }, [ref]);
  return shown;
}
