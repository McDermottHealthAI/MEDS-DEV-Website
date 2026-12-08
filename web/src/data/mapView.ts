/**
 * The world map's view: the MEDS website's map projection (src/lib/worldMap/map.ts there), equirectangular, x the
 * longitude and y minus the latitude, showing the world without Antarctica.
 */
export const WORLD = { x: -180, y: -84, width: 360, height: 142 };
export const MAX_ZOOM = 16;

export interface View {
  x: number;
  y: number;
  zoom: number;
}
export const WHOLE: View = { x: WORLD.x, y: WORLD.y, zoom: 1 };

/**
 * A view zoomed between 1 and MAX_ZOOM and centred on (cx, cy). East and west wrap round (the map is drawn
 * repeated side by side), so its left edge is kept within one world width; north and south stop at the world's edge.
 */
export function centred(cx: number, cy: number, zoom: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const [w, h] = [WORLD.width / z, WORLD.height / z];
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const x = WORLD.x + ((((cx - w / 2 - WORLD.x) % WORLD.width) + WORLD.width) % WORLD.width);
  return { x, y: clamp(cy - h / 2, WORLD.y, WORLD.y + WORLD.height - h), zoom: z };
}

/**
 * Map units per screen pixel for a view `w` x `h` units drawn in a box `boxW` x `boxH` pixels. The drawing keeps its
 * aspect ratio (letterboxed when the box's shape differs), so the axis that limits it sets the scale.
 */
export const unitsPerPixel = (w: number, h: number, boxW: number, boxH: number) => Math.max(w / (boxW || 1), h / (boxH || 1));
