/**
 * Mean, sample standard deviation and a 95% confidence interval for the mean, for leaderboard cells
 * that average several results (one task over several datasets, or all tasks of one dataset).
 */

export interface Spread {
  /** How many values were averaged. */
  n: number;
  mean: number;
  /** Sample standard deviation (n - 1 in the denominator); from two values on. */
  sd?: number;
  /** 95% confidence interval for the mean, Student's t with n - 1 degrees of freedom; from two values on. */
  ci?: [number, number];
}

/** Two-sided 95% critical values of Student's t, for 1 to 30 degrees of freedom. */
const T975 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11,
  2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

/** The 97.5th percentile of Student's t with `df` degrees of freedom. */
export function tQuantile975(df: number): number {
  if (df <= T975.length) return T975[Math.max(1, Math.round(df)) - 1];
  // Cornish-Fisher expansion around the normal quantile; within 0.001 of the exact value past 30 df.
  const z = 1.959964;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2);
}

export function summarize(values: number[]): Spread | undefined {
  const n = values.length;
  if (n === 0) return undefined;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  if (n === 1) return { n, mean };
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  const half = (tQuantile975(n - 1) * sd) / Math.sqrt(n);
  return { n, mean, sd, ci: [mean - half, mean + half] };
}
