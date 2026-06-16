import type { PolygonWithHoles, Ring, Vec2 } from "@/engine/types";

/** "x,y x,y ..." for an SVG <polygon points>. */
export const ringToPoints = (ring: Ring): string =>
  ring.map((p) => `${round(p.x)},${round(p.y)}`).join(" ");

/**
 * SVG path data for a polygon-with-holes. Outer ring + holes are emitted as
 * separate subpaths; pair with fill-rule="evenodd" to punch the holes out.
 */
export function polygonWithHolesToPath(poly: PolygonWithHoles): string {
  return poly.map(ringToSubpath).filter(Boolean).join(" ");
}

/** SVG path data for many polygons-with-holes (a MultiPolygon). */
export const multiPolygonToPath = (polys: PolygonWithHoles[]): string =>
  polys.map(polygonWithHolesToPath).filter(Boolean).join(" ");

function ringToSubpath(ring: Ring): string {
  if (ring.length < 3) return "";
  const [first, ...rest] = ring;
  const head = `M${round(first.x)},${round(first.y)}`;
  const body = rest.map((p) => `L${round(p.x)},${round(p.y)}`).join("");
  return `${head}${body}Z`;
}

export const round = (n: number): number => Math.round(n * 1000) / 1000;

export const polar = (origin: Vec2, deg: number, dist: number): Vec2 => ({
  x: origin.x + Math.cos((deg * Math.PI) / 180) * dist,
  y: origin.y + Math.sin((deg * Math.PI) / 180) * dist,
});
