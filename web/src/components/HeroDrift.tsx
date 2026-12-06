import { useEffect, useRef, type CSSProperties } from "react";
import { repel, wrap, type DriftLane } from "../data/drift";

const GAP = 56; // px between names in a lane
const PUSH_RADIUS = 160; // px around the pointer that names move away from
const PUSH = 26; // px, the most a near name moves
const PARALLAX = { x: 36, y: 20 }; // px, how far the nearest lane follows the pointer

/**
 * Dataset, task and model names drifting left to right behind the landing banner, in lanes at different
 * depths: nearer lanes are larger, brighter and faster, follow the pointer a little more (parallax), and names
 * near the pointer move out of its way. Names fade behind the title so it stays readable. Decorative
 * (aria-hidden, no pointer events); still when the system asks for reduced motion, and paused off screen.
 */
export function HeroDrift({ lanes, colors }: { lanes: DriftLane[]; colors: Map<string, string> }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    const hero = el?.parentElement;
    if (!el || !hero) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    type Item = { el: HTMLElement; w: number; h: number; base: number; nx: number; ny: number };
    type Lane = { items: Item[]; span: number; lead: number; offset: number; depth: number; speed: number; y: number; px: number; py: number };
    let W = 0;
    let H = 0;
    let state: Lane[] = [];
    const measure = () => {
      W = hero.clientWidth;
      H = hero.clientHeight;
      state = [...el.querySelectorAll<HTMLElement>(".drift__lane")].map((laneEl, li) => {
        const lane = lanes[li];
        const els = [...laneEl.querySelectorAll<HTMLElement>(".drift__item")];
        const k = 0.7 + 0.3 * lane.depth; // the lane's scale (transform-origin: top left)
        const sizes = els.map((e) => ({ w: e.offsetWidth * k, h: e.offsetHeight * k }));
        const total = sizes.reduce((s, x) => s + x.w + GAP, 0);
        const widest = Math.max(0, ...sizes.map((x) => x.w));
        // Wide enough that a name leaves on the right before it comes back on the left.
        const span = Math.max(total, W + widest + GAP);
        let cum = 0;
        const items = els.map((e, i) => {
          const base = (cum / total) * span;
          cum += sizes[i].w + GAP;
          return { el: e, ...sizes[i], base, nx: 0, ny: 0 };
        });
        const prev = state[li];
        return { items, span, lead: widest, offset: prev?.offset ?? lane.y * 997, depth: lane.depth, speed: lane.speed, y: lane.y, px: 0, py: 0 };
      });
    };

    let pointer: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      const r = hero.getBoundingClientRect();
      pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onLeave = () => (pointer = null);

    const draw = (dt: number) => {
      const ease = Math.min(1, dt * 4);
      for (const lane of state) {
        lane.offset += lane.speed * dt;
        const tx = pointer ? (pointer.x / W - 0.5) * PARALLAX.x * lane.depth : 0;
        const ty = pointer ? (pointer.y / H - 0.5) * PARALLAX.y * lane.depth : 0;
        lane.px += (tx - lane.px) * ease;
        lane.py += (ty - lane.py) * ease;
        const scale = 0.7 + 0.3 * lane.depth;
        for (const it of lane.items) {
          // Left edges keep their spacing; every name starts a lane's widest name off the left edge.
          const x = wrap(it.base + lane.offset, lane.span) - lane.lead + lane.px;
          const y = lane.y * H + lane.py;
          const cx = x + it.w / 2;
          let near = 0;
          let [rx, ry] = [0, 0];
          if (pointer) {
            [rx, ry] = repel(cx - pointer.x, y - pointer.y, PUSH_RADIUS, PUSH * lane.depth);
            near = Math.max(0, 1 - Math.hypot(cx - pointer.x, y - pointer.y) / PUSH_RADIUS);
          }
          it.nx += (rx - it.nx) * ease;
          it.ny += (ry - it.ny) * ease;
          // Fade inside an ellipse around the title and buttons.
          const e = ((cx - W / 2) / (W * 0.3)) ** 2 + ((y - H / 2) / (H * 0.45)) ** 2;
          const fade = e >= 1 ? 1 : 0.12 + 0.88 * e;
          const opacity = Math.min(1, (0.16 + 0.34 * lane.depth) * fade + 0.35 * near);
          it.el.style.transform = `translate3d(${(x + it.nx).toFixed(1)}px, ${(y + it.ny - it.h / 2).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
          it.el.style.opacity = opacity.toFixed(3);
        }
      }
    };

    measure();
    draw(0);
    el.classList.add("drift--ready");
    const ro = new ResizeObserver(() => {
      measure();
      draw(0);
    });
    ro.observe(hero);
    if (still) return () => ro.disconnect();

    let raf = 0;
    let last = 0;
    let visible = true;
    const frame = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      draw(dt);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (!raf && visible) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(hero);
    hero.addEventListener("pointermove", onMove);
    hero.addEventListener("pointerleave", onLeave);
    start();
    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      hero.removeEventListener("pointermove", onMove);
      hero.removeEventListener("pointerleave", onLeave);
    };
  }, [lanes]);

  return (
    <div className="drift" ref={root} aria-hidden="true">
      {lanes.map((lane, i) => (
        <div key={i} className="drift__lane">
          {lane.items.map((it) => (
            <span
              key={`${it.kind}:${it.name}`}
              className={`drift__item drift__item--${it.kind}`}
              style={it.kind === "model" ? ({ "--model": colors.get(it.name) ?? "#8a8a8a" } as CSSProperties) : undefined}
            >
              {it.label}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
