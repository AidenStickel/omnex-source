// N205: write requests from programs that use Omnex as a tool (mcp_server.rs). Nothing changes until
// you press Allow. Loaded lazily by the Inbox; shows nothing when no request waits.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { timeAgo } from "../lib/notify";
import { requestLine, type ToolRequest } from "../lib/mcpServer";

export default function ToolRequestsCard() {
  const [list, setList] = useState<ToolRequest[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const load = () => void invoke<ToolRequest[]>("mcp_server_requests").then(setList).catch(() => {});
    load();
    const un = listen("omnex://tool-requests", load);
    const t = window.setInterval(load, 10_000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  if (!list.length && !msg) return null;
  const decide = async (r: ToolRequest, allow: boolean) => {
    setMsg(null);
    try {
      await invoke("mcp_server_request_decide", { id: r.id, allow });
      setList((l) => l.filter((x) => x.id !== r.id));
      if (allow) setMsg(`Done: ${r.summary}`);
    } catch (e) { setMsg(errorText(e)); }
  };
  return (
    <div className="card inbox-perms">
      <h3>Programs asking to change Omnex{list.length ? ` (${list.length})` : ""}</h3>
      {list.map((r) => (
        <div key={r.id} className="inbox-item urgent">
          <span className="grow"><b>{requestLine(r)}</b><small className="muted">{timeAgo(r.at)} · waits up to 30 minutes</small></span>
          <button className="btn btn-sm" onClick={() => void decide(r, false)}>Deny</button>
          <button className="btn btn-primary btn-sm" onClick={() => void decide(r, true)}>Allow</button>
        </div>
      ))}
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
