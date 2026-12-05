/** Number formats and scales for the dataset pages' summary statistics. */

/** log10(1 + x): a log scale that also places 0, since per-subject spans and follow-ups can be 0 days. */
export const symlog = (x: number) => Math.log10(1 + Math.max(0, x));

/** Axis ticks for `symlog`: 0 (when the data reaches it) and the powers of ten that cover [min, max]. */
export function logTicks(min: number, max: number): number[] {
  const ticks = min < 1 ? [0] : [];
  for (let p = 1; ; p *= 10) {
    ticks.push(p);
    if (p >= max) return ticks;
  }
}

const whole = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact" });
const sig3 = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });

/** 364,627 / 884M / 1.2B / 4.73: whole numbers below a million in full, larger ones short, others to 3 digits. */
export function formatCompact(n: number): string {
  if (Math.abs(n) >= 1e6) return compact.format(n);
  return Number.isInteger(n) ? whole.format(n) : sig3.format(n);
}

/** A fraction as a percentage: 50%, 99.8%, 3.5%, <0.1%. */
export function formatShare(v: number | null | undefined): string {
  if (v === null || v === undefined) return "–";
  if (v >= 1) return "100%";
  const pct = v * 100;
  if (pct > 0 && pct < 0.1) return "<0.1%";
  const s = pct < 10 || pct > 99 ? pct.toFixed(1).replace(/\.0$/, "") : String(Math.round(pct));
  return `${s}%`;
}
