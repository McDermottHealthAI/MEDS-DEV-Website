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

/** A model name as a colored pill (as on the MEDS website's benchmark page); its color is fixed per model. */
export function ModelPill({ name, color = "#8a8a8a" }: { name: string; color?: string }) {
  return (
    <span className="model-pill" style={{ background: color, color: inkOn(color) }}>
      {name}
    </span>
  );
}
