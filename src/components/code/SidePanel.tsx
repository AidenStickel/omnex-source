// 5.10 (N156): the left panel shared by Chat and Code. Same look on both pages; the recents differ
// (Chat: pinned and recent chats; Code: environments and their sessions). One big Menu button holds
// every page. The look and the menu come from Settings → Appearance (default: look 7, menu 10).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLook } from "../../lib/looks";
import { MENUS } from "../../lib/looks";
import { GlassRing } from "../GlassRing";
import { RefreshButton } from "../RefreshButton";
import { FloatingMenu, goPage, MenuBody, MenuButton } from "./MainMenu";
import { Ico } from "./Ico";
import type { Page } from "../Sidebar";

export function SidePanel(props: { page: "chat" | "code"; actions: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  const look = useLook();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement | null>(null);
  const railBtn = useRef<HTMLButtonElement | null>(null);
  const design = MENUS.find((m) => m.id === look.menu) ?? MENUS[9];
  // Inline menus fold open under the button; with the rail or bottom tabs there is no room, so they float.
  const floating = !!design.floating || look.switch === "rail" || (look.switch === "bottom" && !design.sheet);
  const go = (p: Page) => {
    setOpen(false);
    goPage(p);
  };
  // Ctrl+M opens and closes the menu; Escape closes it.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "m") {
        const host = btn.current ?? railBtn.current;
        if (!host || host.offsetParent === null) return; // only the visible page's panel
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const sw = (id: "chat" | "code", label: string, icon: string) => (
    <button className={"cx-sw" + (props.page === id ? " cx-on" : "")} onClick={() => goPage(id)} title={label} aria-pressed={props.page === id}>
      <Ico n={icon} />
      <span>{label}</span>
    </button>
  );
  const body = <MenuBody design={look.menu} page={props.page} onGo={go} onClose={() => setOpen(false)} />;
  const header = () => {
    switch (look.switch) {
      case "icons":
        return (
          <div className="cx-topicons">
            <GlassRing size={24} />
            <b className="cx-brandname">Omnex</b>
            <span className="cx-sp" />
            <RefreshButton className="cx-ib cx-refresh" />
            <div className="cx-icsw">{sw("chat", "Chat", "chat")}{sw("code", "Code", "code")}</div>
          </div>
        );
      case "segmented":
        return (
          <>
            <div className="cx-brand"><GlassRing size={24} /><b>Omnex</b><span className="cx-sp" /><RefreshButton className="cx-ib cx-refresh" /></div>
            <div className="cx-seg">{sw("chat", "Chat", "chat")}{sw("code", "Code", "code")}</div>
          </>
        );
      case "pills":
        return (
          <div className="cx-brand"><GlassRing size={24} /><b>Omnex</b><span className="cx-sp" /><RefreshButton className="cx-ib cx-refresh" /><div className="cx-pills">{sw("chat", "Chat", "chat")}{sw("code", "Code", "code")}</div></div>
        );
      default:
        return <div className="cx-brand"><b className="cx-ttl">{props.page === "code" ? "Code" : "Chat"}</b><span className="cx-sp" /><RefreshButton className="cx-ib cx-refresh" /></div>;
    }
  };
  const showBtn = look.switch !== "rail" && look.switch !== "bottom";
  return (
    <div className={`cx cx-shellside cx-look${look.look} cx-sw-${look.switch}${look.dense ? " cx-dense" : ""}${look.quiet ? " cx-quiet" : ""}${props.className ? " " + props.className : ""}`}>
      {look.switch === "rail" && (
        <nav className="cx-rail" aria-label="Chat, Code and Menu">
          <GlassRing size={30} />
          <button className={"cx-rb" + (props.page === "chat" ? " cx-on" : "")} onClick={() => goPage("chat")} title="Chat"><Ico n="chat" s={19} /><span>Chat</span></button>
          <button className={"cx-rb" + (props.page === "code" ? " cx-on" : "")} onClick={() => goPage("code")} title="Code"><Ico n="code" s={19} /><span>Code</span></button>
          <span className="cx-sp" />
          <button ref={railBtn} className={"cx-rb cx-rb-menu" + (open ? " cx-on" : "")} onClick={() => setOpen((o) => !o)} title="Menu: every page (Ctrl+M)" aria-expanded={open}><Ico n="menu" s={24} /><span>Menu</span></button>
        </nav>
      )}
      <aside className="cx-side" aria-label={props.page === "code" ? "Environments and sessions" : "Chats"}>
        {header()}
        {showBtn && <MenuButton btnRef={btn} open={open} onToggle={() => setOpen((o) => !o)} />}
        {showBtn && open && !floating && !design.sheet && body}
        <div className="cx-acts">{props.actions}</div>
        <div className="cx-list">{props.children}</div>
        {look.switch === "bottom" ? (
          <div className="cx-bottombar">
            <MenuButton btnRef={btn} small open={open} onToggle={() => setOpen((o) => !o)} />
            <div className="cx-btabs">
              <button className={props.page === "chat" ? "cx-on" : ""} onClick={() => goPage("chat")}><Ico n="chat" /><span>Chat</span></button>
              <button className={props.page === "code" ? "cx-on" : ""} onClick={() => goPage("code")}><Ico n="code" /><span>Code</span></button>
            </div>
          </div>
        ) : (
          props.footer
        )}
        {open && design.sheet && look.switch !== "rail" && (
          <>
            <div className="cx-sheet-scrim" onClick={() => setOpen(false)} />
            {body}
          </>
        )}
      </aside>
      {open && (floating || (design.sheet && look.switch === "rail")) && (
        <FloatingMenu anchor={look.switch === "rail" ? railBtn.current : btn.current} onClose={() => setOpen(false)}>
          {body}
        </FloatingMenu>
      )}
    </div>
  );
}
