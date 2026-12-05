import { useEffect, useState } from "react";
import { DEFAULT_STYLE, STYLE_OPTIONS, STYLE_PANEL_ENABLED, applyStyle, loadStyle, saveStyle, type StyleSettings } from "../styleOptions";

/** A small "Aa" button (bottom right) that opens the live style options. Off with STYLE_PANEL_ENABLED. */
export function StylePanel() {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<StyleSettings>(loadStyle);
  useEffect(() => {
    applyStyle(style);
    saveStyle(style);
  }, [style]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!STYLE_PANEL_ENABLED) return null;
  const changed = STYLE_OPTIONS.some((o) => style[o.key] !== DEFAULT_STYLE[o.key]);
  return (
    <div className="style-panel">
      {open && (
        <div className="style-panel__body" role="dialog" aria-label="Style options">
          <div className="style-panel__head">
            <strong>Style</strong>
            <button className="link-button" onClick={() => setOpen(false)} aria-label="Close">
              Close
            </button>
          </div>
          {STYLE_OPTIONS.map((o) => (
            <label key={o.key} className="field">
              <span className="field__label">{o.label}</span>
              <select value={style[o.key]} onChange={(e) => setStyle({ ...style, [o.key]: e.target.value })}>
                {o.choices.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button className="link-button style-panel__reset" disabled={!changed} onClick={() => setStyle(DEFAULT_STYLE)}>
            Reset to defaults
          </button>
        </div>
      )}
      <button className="style-panel__toggle" aria-expanded={open} title="Style options" onClick={() => setOpen(!open)}>
        Aa
      </button>
    </div>
  );
}
