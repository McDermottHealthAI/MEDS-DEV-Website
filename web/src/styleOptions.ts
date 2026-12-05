/**
 * Live style options, set from the "Aa" panel (components/StylePanel.tsx) and kept in localStorage.
 * Each option is a `data-*` attribute on <html> that styles.css reads. To remove the panel, set
 * STYLE_PANEL_ENABLED to false: the site then always uses DEFAULT_STYLE.
 */
export const STYLE_PANEL_ENABLED = true;

export const STYLE_OPTIONS = [
  {
    key: "font",
    label: "Font",
    choices: [
      { value: "system", label: "System (as the MEDS site)" },
      { value: "serif", label: "Serif headings" },
      { value: "plex", label: "IBM Plex" },
    ],
  },
  {
    key: "pills",
    label: "Model labels",
    choices: [
      { value: "tint", label: "Tinted" },
      { value: "dot", label: "Dot and name" },
      { value: "solid", label: "Solid" },
    ],
  },
  {
    key: "stats",
    label: "Headline numbers",
    choices: [
      { value: "compact", label: "Compact" },
      { value: "large", label: "Large" },
    ],
  },
  {
    key: "askmeds",
    label: "Ask-MEDS placeholders",
    choices: [
      { value: "hide", label: "Hide" },
      { value: "show", label: "Show as coming soon" },
    ],
  },
] as const;

export type StyleKey = (typeof STYLE_OPTIONS)[number]["key"];
export type StyleSettings = Record<StyleKey, string>;

export const DEFAULT_STYLE: StyleSettings = { font: "system", pills: "tint", stats: "compact", askmeds: "hide" };
export const STYLE_STORAGE_KEY = "meds-dev-style";

/** Stored settings (JSON), keeping only known keys with known values. */
export function parseStyle(stored: string | null): StyleSettings {
  let raw: unknown = {};
  try {
    raw = stored ? JSON.parse(stored) : {};
  } catch {
    raw = {};
  }
  const out = { ...DEFAULT_STYLE };
  if (raw && typeof raw === "object")
    for (const o of STYLE_OPTIONS) {
      const v = (raw as Record<string, unknown>)[o.key];
      if (o.choices.some((c) => c.value === v)) out[o.key] = v as string;
    }
  return out;
}

/** Sets the `data-*` attributes styles.css reads. */
export function applyStyle(s: StyleSettings, root: HTMLElement = document.documentElement) {
  for (const o of STYLE_OPTIONS) root.dataset[o.key] = s[o.key];
}

export function loadStyle(): StyleSettings {
  if (!STYLE_PANEL_ENABLED) return DEFAULT_STYLE;
  try {
    return parseStyle(localStorage.getItem(STYLE_STORAGE_KEY));
  } catch {
    return DEFAULT_STYLE;
  }
}

export function saveStyle(s: StyleSettings) {
  try {
    localStorage.setItem(STYLE_STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Private mode or storage full: the setting lasts until reload.
  }
}
