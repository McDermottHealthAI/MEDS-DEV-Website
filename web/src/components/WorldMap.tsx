import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { countryName, type PlacePin } from "../data/datasetPlaces";

// The MEDS website's map projection (src/lib/worldMap/map.ts there): equirectangular, x the longitude and y minus
// the latitude, showing the world without Antarctica. Its land outline is drawn in these units.
const WORLD = { x: -180, y: -84, width: 360, height: 142 };
const MAX_ZOOM = 16;
/** A pin's radius and the label size, in pixels at the map's usual width; they keep their size as the map zooms. */
const PIN_R = 2.3;

interface View {
  x: number;
  y: number;
  zoom: number;
}
const WHOLE: View = { x: WORLD.x, y: WORLD.y, zoom: 1 };

/** A view zoomed between 1 and MAX_ZOOM, centred on (cx, cy) as far as the world allows. */
function centred(cx: number, cy: number, zoom: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const [w, h] = [WORLD.width / z, WORLD.height / z];
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return { x: clamp(cx - w / 2, WORLD.x, WORLD.x + WORLD.width - w), y: clamp(cy - h / 2, WORLD.y, WORLD.y + WORLD.height - h), zoom: z };
}

/**
 * A world map with a pin per place that datasets come from (the MEDS website's dataset_locations.yaml), on the land
 * outline of the MEDS website's own map. Pins of `highlight`ed datasets are drawn in color and the others grey;
 * without a highlight, all are in color. Hover over a pin for its institutions and datasets; zoom with the buttons
 * or a double-click, and drag to move.
 */
export function WorldMap({
  outline,
  pins,
  highlight,
  describe,
  label,
  compact = false,
}: {
  outline: string | null;
  pins: PlacePin[];
  highlight?: (datasetLabel: string) => boolean;
  /** How a dataset is named in the tooltip (e.g. with its MEDS-DEV name). */
  describe?: (datasetLabel: string) => ReactNode;
  label: string;
  /** Smaller, for a dataset page. */
  compact?: boolean;
}) {
  const [view, setView] = useState<View>(WHOLE);
  const [tip, setTip] = useState<{ x: number; y: number; pin: PlacePin } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ px: number; py: number; view: View; moved: boolean } | null>(null);
  const [w, h] = [WORLD.width / view.zoom, WORLD.height / view.zoom];
  const r = PIN_R / Math.sqrt(view.zoom);
  const lit = (p: PlacePin) => !highlight || p.institutions.some((i) => i.datasets.some(highlight));
  // Highlighted pins are drawn last, on top.
  const ordered = [...pins].sort((a, b) => Number(lit(a)) - Number(lit(b)));

  /** Map units per screen pixel. */
  const unitsPerPx = () => w / (svg.current?.getBoundingClientRect().width || 1);
  const zoomBy = (factor: number, cx = view.x + w / 2, cy = view.y + h / 2) => setView(centred(cx, cy, view.zoom * factor));
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    drag.current = { px: e.clientX, py: e.clientY, view, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [(e.clientX - d.px) * unitsPerPx(), (e.clientY - d.py) * unitsPerPx()];
    if (Math.abs(e.clientX - d.px) + Math.abs(e.clientY - d.py) > 3) d.moved = true;
    if (d.moved) setView(centred(d.view.x + w / 2 - dx, d.view.y + h / 2 - dy, d.view.zoom));
  };
  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    zoomBy(2, view.x + ((e.clientX - box.left) / box.width) * w, view.y + ((e.clientY - box.top) / box.height) * h);
  };

  return (
    <div className={`world-map${compact ? " world-map--compact" : ""}`}>
      <div className="world-map__controls">
        <button className="button button--sm button--outline button--secondary" onClick={() => zoomBy(2)} disabled={view.zoom >= MAX_ZOOM} aria-label="Zoom in">
          +
        </button>
        <button className="button button--sm button--outline button--secondary" onClick={() => zoomBy(0.5)} disabled={view.zoom <= 1} aria-label="Zoom out">
          −
        </button>
        <button className="button button--sm button--outline button--secondary" onClick={() => setView(WHOLE)} disabled={view.zoom === 1}>
          Whole world
        </button>
      </div>
      <svg
        ref={svg}
        className="world-map__svg"
        viewBox={`${view.x} ${view.y} ${w} ${h}`}
        role="img"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={onDoubleClick}
      >
        <rect x={WORLD.x} y={WORLD.y} width={WORLD.width} height={WORLD.height} className="world-map__sea" />
        {outline && <path d={outline} className="world-map__land" style={{ strokeWidth: 0.25 / view.zoom }} />}
        {ordered.map((p) => {
          const on = lit(p);
          const n = p.institutions.reduce((a, i) => a + i.datasets.length, 0);
          return (
            <g
              key={p.key}
              className={`world-map__pin${on ? " world-map__pin--on" : ""}`}
              onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, pin: p })}
              onMouseLeave={() => setTip(null)}
            >
              <circle cx={p.longitude} cy={-p.latitude} r={r * (n > 1 ? 1.25 : 1)} style={{ strokeWidth: r * 0.35 }} />
              {n > 1 && (
                <text x={p.longitude} y={-p.latitude} dy="0.35em" textAnchor="middle" className="world-map__count" style={{ fontSize: r * 1.3 }}>
                  {n}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {tip && (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
          {tip.pin.institutions.map((i) => (
            <div key={i.institution} className="world-map__tip">
              <div className="tt-title">{i.institution}</div>
              <div className="muted">
                {i.city}, {countryName(i.country)}
              </div>
              <div>
                {i.datasets.map((d, k) => (
                  <span key={d}>
                    {k > 0 && ", "}
                    {describe ? describe(d) : d}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
