import { useSyncExternalStore } from "react";

/**
 * Live style options, set from the "Aa" panel (components/StylePanel.tsx) and kept in localStorage.
 * Each option is a `data-*` attribute on <html> that styles.css reads; the color scheme also sets Infima's
 * `data-theme` (light or dark). To remove the panel, set STYLE_PANEL_ENABLED to false: the site then
 * always uses DEFAULT_STYLE.
 */
export const STYLE_PANEL_ENABLED = true;

export const STYLE_OPTIONS = [
  {
    key: "scheme",
    label: "Color scheme",
    choices: [
      { value: "light", label: "Light (as the MEDS site)" },
      { value: "paper", label: "Warm paper" },
      { value: "dark", label: "Dark" },
      { value: "system", label: "Follow the system" },
    ],
  },
  {
    key: "accent",
    label: "Accent color",
    choices: [
      { value: "meds", label: "MEDS navy" },
      { value: "teal", label: "Teal" },
      { value: "plum", label: "Plum" },
      { value: "forest", label: "Forest" },
      { value: "rose", label: "Rose" },
    ],
  },
  {
    key: "charts",
    label: "Chart color",
    choices: [
      { value: "blue", label: "Blue" },
      { value: "teal", label: "Teal" },
      { value: "violet", label: "Violet" },
    ],
  },
  {
    key: "font",
    label: "Font",
    choices: [
      { value: "system", label: "System (as the MEDS site)" },
      { value: "serif", label: "Serif headings" },
      { value: "serif-all", label: "Serif throughout" },
      { value: "plex", label: "IBM Plex" },
    ],
  },
  {
    key: "size",
    label: "Text size",
    choices: [
      { value: "small", label: "Small" },
      { value: "medium", label: "Standard" },
      { value: "large", label: "Large" },
    ],
  },
  {
    key: "density",
    label: "Spacing",
    choices: [
      { value: "comfortable", label: "Comfortable" },
      { value: "compact", label: "Compact" },
      { value: "airy", label: "Airy" },
    ],
  },
  {
    key: "corners",
    label: "Corners",
    choices: [
      { value: "rounded", label: "Rounded" },
      { value: "square", label: "Square" },
      { value: "soft", label: "Soft" },
    ],
  },
  {
    key: "navbar",
    label: "Top bar",
    choices: [
      { value: "plain", label: "Plain" },
      { value: "accent", label: "Accent color" },
    ],
  },
  {
    key: "motion",
    label: "Landing animation",
    choices: [
      { value: "on", label: "Drifting names" },
      { value: "off", label: "Off" },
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

export const DEFAULT_STYLE: StyleSettings = {
  scheme: "light",
  accent: "meds",
  charts: "blue",
  font: "system",
  size: "medium",
  density: "comfortable",
  corners: "rounded",
  navbar: "plain",
  motion: "on",
  pills: "tint",
  stats: "compact",
  askmeds: "hide",
};
export const STYLE_STORAGE_KEY = "meds-dev-style";

/** Ready-made combinations, shown as buttons above the options. Each changes only the options it names. */
export const STYLE_PRESETS: { label: string; settings: Partial<StyleSettings> }[] = [
  { label: "MEDS", settings: DEFAULT_STYLE },
  {
    label: "Editorial",
    settings: { scheme: "paper", accent: "plum", charts: "violet", font: "serif-all", size: "large", density: "airy", corners: "square", navbar: "plain", pills: "dot", stats: "large" },
  },
  {
    label: "Night",
    settings: { scheme: "dark", accent: "teal", charts: "teal", font: "plex", size: "medium", density: "comfortable", corners: "soft", navbar: "plain", pills: "tint" },
  },
  {
    label: "Dense",
    settings: { scheme: "light", font: "plex", size: "small", density: "compact", corners: "square", motion: "off", pills: "dot", stats: "compact" },
  },
  {
    label: "Bold",
    settings: { scheme: "light", accent: "teal", charts: "teal", font: "system", density: "comfortable", corners: "soft", navbar: "accent", pills: "solid", stats: "large" },
  },
];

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

/** Infima's theme for a color scheme: "dark" for the dark scheme, or for "system" when the system prefers dark. */
export function resolveTheme(scheme: string, prefersDark: boolean): "light" | "dark" {
  return scheme === "dark" || (scheme === "system" && prefersDark) ? "dark" : "light";
}

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

/** Sets the `data-*` attributes styles.css reads, and Infima's `data-theme`. */
export function applyStyle(s: StyleSettings, root: HTMLElement = document.documentElement) {
  for (const o of STYLE_OPTIONS) root.dataset[o.key] = s[o.key];
  const theme = resolveTheme(s.scheme, darkQuery()?.matches ?? false);
  root.dataset.theme = theme;
  root.style.colorScheme = theme; // native form controls and scrollbars follow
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

/* One shared state, so the panel and the pages that draw colors in code (model colors) agree. */
type StyleState = { settings: StyleSettings; dark: boolean };
let state: StyleState | null = null;
const listeners = new Set<() => void>();
const current = (): StyleState => {
  if (!state) {
    const settings = loadStyle();
    state = { settings, dark: resolveTheme(settings.scheme, darkQuery()?.matches ?? false) === "dark" };
  }
  return state;
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  // "Follow the system" changes with the system setting.
  const q = darkQuery();
  const onSystem = () => current().settings.scheme === "system" && setStyle(current().settings);
  q?.addEventListener("change", onSystem);
  return () => {
    listeners.delete(fn);
    q?.removeEventListener("change", onSystem);
  };
};

/** Applies, saves and announces new settings. */
export function setStyle(settings: StyleSettings) {
  applyStyle(settings);
  saveStyle(settings);
  state = { settings, dark: resolveTheme(settings.scheme, darkQuery()?.matches ?? false) === "dark" };
  for (const fn of listeners) fn();
}

/** The current settings, and whether the page is dark; re-renders when either changes. */
export function useStyle(): StyleState {
  return useSyncExternalStore(subscribe, current, current);
}
