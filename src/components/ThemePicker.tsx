// Settings → Appearance. Pill Tabs (owner's pick, 2026-12-27): Clean Slate (Dark or Light) is the look. In Advanced
// mode, "Classic looks" keeps the earlier ones (Linear Pro, Notion Workspace, Carbon Pro, Light) with their variants
// and menus (M2 sectioned sidebar or M3 top bar + mega-menu).
import { useSettings, type Theme } from "../lib/settings";
import { isLookTheme, LOOK_NAMES, LOOK_VARIANTS, variantOf, type Variant } from "../lib/themes";
import "../themePicker.css";

const LOOKS: { id: Theme; note: string; swatch: [string, string, string, string] }[] = [
  { id: "linear", note: "Dense, calm, keyboard-first", swatch: LOOK_VARIANTS.linear[0].swatch },
  { id: "notion", note: "Soft, roomy, like a document", swatch: LOOK_VARIANTS.notion[0].swatch },
  { id: "carbon", note: "Flat charcoal, the earlier default", swatch: ["#141414", "#111111", "#8b5cf6", "#ededed"] },
  { id: "light", note: "The earlier bright look", swatch: ["#ffffff", "#f6f4fb", "#7a2be0", "#1c1530"] },
];

function Preview(props: { swatch: [string, string, string, string]; menu?: "m2" | "m3" }) {
  const [side, page, acc, text] = props.swatch;
  return (
    <span className={"tp-pv" + (props.menu === "m3" ? " top" : "")} style={{ background: page }} aria-hidden>
      <i className="tp-side" style={{ background: side }} />
      <span className="tp-lines">
        <i style={{ background: acc, width: "38%" }} />
        <i style={{ background: text, opacity: 0.25 }} />
        <i style={{ background: text, opacity: 0.25, width: "70%" }} />
        <i style={{ background: text, opacity: 0.25, width: "55%" }} />
      </span>
    </span>
  );
}

export function ThemePicker() {
  const { settings, set } = useSettings();
  const look = isLookTheme(settings.theme) ? settings.theme : null;
  const current = variantOf(settings.theme, settings.themeVariant);
  const pickVariant = (v: Variant) => void set("themeVariant", v.id);
  const sw = current?.swatch ?? LOOKS.find((l) => l.id === settings.theme)?.swatch ?? LOOKS[0].swatch;
  const slate = settings.theme === "slate";
  const pickSlate = (v: Variant) => void set("themeVariant", v.id).then(() => set("theme", "slate"));
  return (
    <div className="card theme-picker">
      <h3>Look</h3>
      <p className="muted small">Clean Slate: hub pills on top (point at one to see its pages), soft panels and Argus cyan.</p>
      <div className="tp-grid two" role="radiogroup" aria-label="Clean Slate">
        {LOOK_VARIANTS.slate.map((v) => (
          <button key={v.id} role="radio" aria-checked={slate && current?.id === v.id} className={"tp-card" + (slate && current?.id === v.id ? " on" : "")} onClick={() => pickSlate(v)}>
            <Preview swatch={v.swatch} menu="m3" />
            <span className="tp-name"><b>Clean Slate · {v.name}</b><small>{v.note}</small></span>
          </button>
        ))}
      </div>
      {(settings.advancedMode || !slate) && <>
      <h4>Classic looks</h4>
      <p className="muted small">The earlier looks with a sidebar menu. Clean Slate above is the default.</p>
      <div className="tp-grid" role="radiogroup" aria-label="Classic look">
        {LOOKS.map((l) => (
          <button key={l.id} role="radio" aria-checked={settings.theme === l.id} className={"tp-card" + (settings.theme === l.id ? " on" : "")} onClick={() => void set("theme", l.id)}>
            <Preview swatch={l.swatch} />
            <span className="tp-name"><b>{LOOK_NAMES[l.id]}</b><small>{l.note}</small></span>
          </button>
        ))}
      </div>
      </>}
      {look && !slate && (
        <>
          <h4>{LOOK_NAMES[look]} variant</h4>
          <div className="tp-grid three" role="radiogroup" aria-label={`${LOOK_NAMES[look]} variant`}>
            {LOOK_VARIANTS[look].map((v) => (
              <button key={v.id} role="radio" aria-checked={current?.id === v.id} className={"tp-card" + (current?.id === v.id ? " on" : "")} onClick={() => pickVariant(v)}>
                <Preview swatch={v.swatch} />
                <span className="tp-name"><b>{v.name}</b><small>{v.note}</small></span>
              </button>
            ))}
          </div>
          <h4>Menu</h4>
          <div className="tp-grid two" role="radiogroup" aria-label="Menu">
            {(["m2", "m3"] as const).map((m) => (
              <button key={m} role="radio" aria-checked={settings.shellMenu === m} className={"tp-card" + (settings.shellMenu === m ? " on" : "")} onClick={() => void set("shellMenu", m)}>
                <Preview swatch={sw} menu={m} />
                <span className="tp-name">
                  <b>{m === "m2" ? "Sectioned sidebar" : "Top bar + mega-menu"}</b>
                  <small>{m === "m2" ? "Default · pinned pages, the seven places, recent. Drag its edge to resize." : "Place tabs on top, page tabs under them, every page in one big menu."}</small>
                </span>
              </button>
            ))}
          </div>
          <p className="muted small">The same menu shows on every page. Switch menus anytime with Ctrl+Shift+M or the menu button at the bottom of the menu. Ctrl+B folds the sidebar to icons; double-click its edge to reset the width.</p>
        </>
      )}
    </div>
  );
}
