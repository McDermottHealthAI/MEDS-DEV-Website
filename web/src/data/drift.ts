/**
 * The landing page's drifting names (components/HeroDrift.tsx): datasets, tasks and models in lanes that
 * float from left to right behind the banner. This file holds the parts that are not drawing: which names
 * go in which lane, and the small bits of motion math.
 */
import { taskLabel } from "./tasks";

export type DriftKind = "dataset" | "task" | "model";
export interface DriftItem {
  kind: DriftKind;
  /** The registry name (unique). */
  name: string;
  /** What is shown. */
  label: string;
}
export interface DriftLane {
  items: DriftItem[];
  /** Vertical position as a share of the banner height, 0 (top) to 1 (bottom). */
  y: number;
  /** 0.35 (far: small, faint, slow) to 1 (near). */
  depth: number;
  /** Pixels per second, to the right. */
  speed: number;
}

/** `displayName` (a model's, see modelNames.ts) is shown instead of the name. */
type Named = { name: string; results?: number; displayName?: string };

/** A small seeded random generator (mulberry32), so the layout is the same on every visit. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const MAX_LABEL = 34;
const short = (s: string) => (s.length > MAX_LABEL ? `${s.slice(0, MAX_LABEL - 1)}…` : s);

/**
 * Deals datasets, every model and up to `maxTasks` tasks (those with results first) into `lanes` lanes, each
 * kind spread round-robin so every lane mixes kinds.
 */
export function buildLanes(
  src: { datasets: Named[]; tasks: Named[]; models: Named[] },
  { lanes = 6, maxTasks = 24, seed = 1 }: { lanes?: number; maxTasks?: number; seed?: number } = {},
): DriftLane[] {
  const rand = rng(seed);
  const withResults = (t: Named) => (t.results ?? 0) > 0;
  const tasks = [...shuffle(src.tasks.filter(withResults), rand), ...shuffle(src.tasks.filter((t) => !withResults(t)), rand)].slice(0, maxTasks);
  const kinds: [DriftKind, Named[], (x: Named) => string][] = [
    ["dataset", shuffle(src.datasets, rand), (x) => x.name],
    ["task", shuffle(tasks, rand), (x) => taskLabel(x.name)],
    ["model", shuffle(src.models, rand), (x) => x.displayName ?? x.name],
  ];
  const dealt: DriftItem[][] = Array.from({ length: lanes }, () => []);
  kinds.forEach(([kind, xs, label], k) => {
    const start = Math.floor((k * lanes) / kinds.length);
    xs.forEach((x, i) => dealt[(start + i) % lanes].push({ kind, name: x.name, label: short(label(x)) }));
  });
  return dealt.map((items, i) => {
    const depth = 0.35 + 0.65 * rand();
    return { items: shuffle(items, rand), y: (i + 0.5) / lanes, depth, speed: 10 + 30 * depth };
  });
}

/** `x` brought into [0, span): a lane's items leave on the right and come back on the left. */
export function wrap(x: number, span: number): number {
  if (span <= 0) return 0;
  return ((x % span) + span) % span;
}

/**
 * How far to nudge something at offset (dx, dy) from the pointer: away from it, up to `strength` pixels at
 * the pointer and fading to nothing at `radius`.
 */
export function repel(dx: number, dy: number, radius: number, strength: number): [number, number] {
  const d = Math.hypot(dx, dy);
  if (d >= radius) return [0, 0];
  const f = strength * (1 - d / radius) ** 2;
  if (d < 1e-6) return [0, -f]; // right under the pointer: move up
  return [(dx / d) * f, (dy / d) * f];
}
