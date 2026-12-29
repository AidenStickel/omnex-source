// 5.6 Images: describe a picture and generate it. Pick per image: Local
// (Stable Diffusion WebUI / Forge on this computer, free and private) or
// Cloud (OpenAI with your API key).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import { CreativeStudio } from "../components/CreativeStudio";
import { openChatGpt } from "./ChatGptPage";
import { askYes } from "../lib/ask";

interface Generated {
  path: string;
  dataUrl: string;
  engine: string;
}
interface Engines {
  cloudReady: boolean;
  localReady: boolean;
  localUrl: string;
  /** 5.9: the free online engine (no key, no install). */
  freeReady: boolean;
  /** 5.13: ComfyUI answers on this computer, and a workflow is saved. */
  comfyReady: boolean;
  comfyWorkflow: boolean;
}

export function ImagesPage() {
  const [engines, setEngines] = useState<Engines | null>(null);
  const [engine, setEngine] = useState<"comfy" | "local" | "cloud" | "free">("local");
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState("1024x1024");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [recent, setRecent] = useState<Generated[]>([]);

  const load = () => void invoke<Generated[]>("image_recent", { limit: 12 }).then(setRecent).catch(() => {});
  useEffect(() => {
    void invoke<Engines>("image_engines")
      .then((e) => {
        setEngines(e);
        if (e.comfyReady && e.comfyWorkflow) setEngine("comfy");
        else if (!e.localReady && e.cloudReady) setEngine("cloud");
        else if (!e.localReady && !e.cloudReady && e.freeReady) setEngine("free");
      })
      .catch(() => {});
    load();
  }, []);

  const generate = async (allowSensitive = false) => {
    setBusy(true);
    setMsg(engine === "local" || engine === "comfy" ? "Generating on this computer… (can take a minute)" : "Generating in the cloud…");
    try {
      const g = await invoke<Generated>("image_generate", { engine, prompt, size, allowSensitive });
      setRecent((r) => [g, ...r].slice(0, 12));
      setMsg(`Saved ${g.path}`);
    } catch (e) {
      const t = errorText(e);
      if (t.includes("PRIVACY_CONSENT_REQUIRED") && (await askYes("The prompt looks like it contains sensitive data (for example a key, password or personal details). Send it to the cloud anyway?"))) {
        setBusy(false);
        return generate(true);
      }
      setMsg(t.replace("PRIVACY_CONSENT_REQUIRED: ", ""));
    }
    setBusy(false);
  };

  // 5.13: the workflow is checked in Rust (API format, with {{prompt}} in it).
  const pickWorkflow = async (f: File | undefined) => {
    if (!f) return;
    try {
      await invoke("comfy_workflow_set", { workflow: await f.text() });
      setEngines((e) => e && { ...e, comfyWorkflow: true });
      setMsg("Workflow saved.");
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  return (
    <div className="page images-page">
      <h1 className="pg-dup">Images</h1>
      <p className="muted">Describe a picture and Omnex makes it. Choose for each image where it's made.</p>
      <div className="card">
        <div className="seg" role="radiogroup" aria-label="Where to generate">
          <button role="radio" aria-checked={engine === "comfy"} className={engine === "comfy" ? "on" : ""} onClick={() => setEngine("comfy")}>
            ⌂ ComfyUI {engines && (!engines.comfyReady ? "· not running" : engines.comfyWorkflow ? "· ready" : "· add a workflow")}
          </button>
          <button role="radio" aria-checked={engine === "local"} className={engine === "local" ? "on" : ""} onClick={() => setEngine("local")}>
            ⌂ Local {engines && (engines.localReady ? "· ready" : "· not running")}
          </button>
          <button role="radio" aria-checked={engine === "cloud"} className={engine === "cloud" ? "on" : ""} onClick={() => setEngine("cloud")}>
            ☁ Cloud (OpenAI) {engines && (engines.cloudReady ? "· ready" : "· needs a key")}
          </button>
          <button role="radio" aria-checked={engine === "free"} className={engine === "free" ? "on" : ""} onClick={() => setEngine("free")}>
            🌐 Free online {engines && (engines.freeReady ? "· ready" : "· off")}
          </button>
        </div>
        <p className="muted small">
          {engine === "comfy" ? (
            <>
              Free and private: runs your own ComfyUI workflow on this computer. Put <code>{"{{prompt}}"}</code> in its prompt box, choose Workflow → Export (API), then add the file here. Omnex frees the graphics card first and loads
              your chat model again afterwards.{" "}
              <label className="link-btn small">
                {engines?.comfyWorkflow ? "Replace workflow" : "Add workflow"}
                <input type="file" accept=".json,application/json" hidden onChange={(e) => void pickWorkflow(e.target.files?.[0])} />
              </label>
            </>
          ) : engine === "free" ? (
            <>Free, nothing to set up: made by Pollinations, a free online image service (your description goes to it; pictures carry a small mark). Offline mode blocks it; the privacy firewall checks the prompt first.</>
          ) : engine === "local" ? (
            <>
              Free and private: runs Stable Diffusion WebUI or Forge on this computer ({engines?.localUrl ?? "http://127.0.0.1:7860"}), started with the <code>--api</code> option. Needs a
              graphics card with 6 GB+ of memory for good speed.
            </>
          ) : (
            <>
              Uses OpenAI's image model with your API key (a few cents per image). The prompt passes the privacy firewall first; offline mode blocks it.{" "}
              {engines && !engines.cloudReady && (
                <button className="link-btn small" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "connections" }))}>
                  Add an OpenAI key →
                </button>
              )}
            </>
          )}
        </p>
        <textarea className="input" rows={3} placeholder="A cozy reading nook with a purple armchair, soft morning light, watercolor style" value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Describe the image" style={{ width: "100%" }} />
        <div className="row">
          <select className="select" value={size} onChange={(e) => setSize(e.target.value)} aria-label="Size">
            <option value="1024x1024">Square</option>
            <option value="1024x1536">Portrait</option>
            <option value="1536x1024">Landscape</option>
          </select>
          <span className="grow" />
          <button className="btn btn-sm" disabled={!prompt.trim()} onClick={() => openChatGpt({ prompt: prompt.trim(), conversationId: null })} title="Make it in ChatGPT on your own plan, then save it here">ChatGPT (your plan)</button>
          <button className="btn btn-sm btn-ghost" onClick={() => void invoke("image_open_folder")}>
            Open folder
          </button>
          <button className="btn btn-primary" disabled={busy || !prompt.trim()} onClick={() => void generate()}>
            {busy ? "Generating…" : "Generate"}
          </button>
        </div>
        {msg && (
          <p className="small" role="status">
            {msg}
          </p>
        )}
      </div>
      {/* 5.9: edit, upscale, music and video. */}
      <CreativeStudio pictures={recent} onMade={load} />
      {recent.length > 0 && (
        <div className="images-grid">
          {recent.map((g) => (
            <figure key={g.path} className="card">
              <img src={g.dataUrl} alt="" />
              <figcaption className="muted small" title={g.path}>
                {g.path.split(/[\\/]/).pop()}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
