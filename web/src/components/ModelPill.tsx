import { createContext, useContext, type CSSProperties } from "react";
import { viewHref } from "../queryState";

/** Relative luminance (WCAG) of a #rrggbb color. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Dark or white text, whichever contrasts more with `bg`. */
export function inkOn(bg: string): string {
  const l = luminance(bg);
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? "#1c1e21" : "#ffffff";
}

/** Opens a model's own page; provided once by the app, so every model label on the site links there. */
export const ModelLinkContext = createContext<((name: string) => void) | null>(null);

/**
 * A model name with its color, fixed per model. styles.css draws it as a tinted pill, a dot and name, or
 * a solid pill (the style panel's "Model labels"), from `--model` and the text color `--model-ink`.
 * Inside a `ModelLinkContext` it links to the model's page (`?view=model&model=<name>`), unless `link`
 * is false; a click does not also reach a clickable row around it.
 */
export function ModelPill({ name, color = "#8a8a8a", link = true }: { name: string; color?: string; link?: boolean }) {
  const open = useContext(ModelLinkContext);
  const style = { "--model": color, "--model-ink": inkOn(color) } as CSSProperties;
  if (!open || !link)
    return (
      <span className="model-pill" style={style}>
        {name}
      </span>
    );
  return (
    <a
      className="model-pill model-pill--link"
      style={style}
      href={viewHref({ view: "model", model: name })}
      title={`${name}: open the model's page`}
      onClick={(e) => {
        e.stopPropagation();
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        open(name);
      }}
    >
      {name}
    </a>
  );
}
