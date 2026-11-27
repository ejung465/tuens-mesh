/**
 * Low-level 2D geometry primitives. Pure, dependency-free, and unit-tested.
 * Coordinate system: X right, Y down (screen space). Angles in radians use the
 * same convention, so atan2(dy, dx) yields a clockwise-from-+X angle.
 */

import type { Ring, Segment, Vec2 } from "./types";

export const TAU = Math.PI * 2;

export const deg2rad = (d: number): number => (d * Math.PI) / 180;
export const rad2deg = (r: number): number => (r * 180) / Math.PI;

export const vec = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

export function normalize(a: Vec2): Vec2 {
  const l = len(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}

/** Rotate a vector by `rad` radians (clockwise in screen space). */
export function rotate(a: Vec2, rad: number): Vec2 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}

/** Angle of the vector from `origin` to `p`, in radians. */
export function angleTo(origin: Vec2, p: Vec2): number {
  return Math.atan2(p.y - origin.y, p.x - origin.x);
}

/** Wrap an angle into [0, TAU). */
export function wrap2pi(a: number): number {
  let x = a % TAU;
  if (x < 0) x += TAU;
  return x;
}

/**
 * Angular sweep from `from` to `angle`, normalized into [0, TAU).
 * Useful for ordering rays inside an FOV wedge that may straddle ±PI.
 */
export function angleDelta(from: number, angle: number): number {
  return wrap2pi(angle - from);
}

/**
 * Is `angle` within the wedge starting at `from` spanning `span` radians
 * (measured clockwise)? Handles wrap-around.
 */
export function angleWithin(
  angle: number,
  from: number,
  span: number,
): boolean {
  if (span >= TAU) return true;
  return angleDelta(from, angle) <= span + 1e-9;
}

/** Decompose a ring into its edge segments (closing edge included). */
export function ringToSegments(ring: Ring): Segment[] {
  const segs: Segment[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    segs.push({ a: ring[i], b: ring[(i + 1) % n] });
  }
  return segs;
}

/** Signed area via the shoelace formula. CCW (in screen space) is negative. */
export function signedArea(ring: Ring): number {
  let s = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export const polygonArea = (ring: Ring): number => Math.abs(signedArea(ring));

/** Centroid of a simple polygon (area-weighted). Falls back to vertex mean. */
export function centroid(ring: Ring): Vec2 {
  const a = signedArea(ring);
  if (Math.abs(a) < 1e-9) {
    const m = ring.reduce((acc, p) => add(acc, p), vec(0, 0));
    return scale(m, 1 / Math.max(1, ring.length));
  }
  let cx = 0;
  let cy = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    const c = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * c;
    cy += (p.y + q.y) * c;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

/** Point-in-polygon via ray casting. Boundary points are treated as inside. */
export function pointInRing(p: Vec2, ring: Ring): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[i];
    const b = ring[j];
    const intersect =
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Distance `t >= 0` from `origin` along unit-ish `dir` to the first hit on
 * segment `seg`, or null if the ray misses. `dir` need not be normalized; `t`
 * is expressed in multiples of |dir|, so pass a unit vector for true distance.
 */
export function raySegment(
  origin: Vec2,
  dir: Vec2,
  seg: Segment,
): number | null {
  const v1 = sub(origin, seg.a);
  const v2 = sub(seg.b, seg.a);
  const v3 = { x: -dir.y, y: dir.x };

  const denom = dot(v2, v3);
  if (Math.abs(denom) < 1e-12) return null; // parallel

  const t1 = cross(v2, v1) / denom; // distance along the ray
  const t2 = dot(v1, v3) / denom; // parameter along the segment

  if (t1 >= 0 && t2 >= -1e-9 && t2 <= 1 + 1e-9) return t1;
  return null;
}

/** Axis-aligned bounding box of a set of points. */
export function bounds(points: Vec2[]): {
  min: Vec2;
  max: Vec2;
  width: number;
  height: number;
} {
  const min = vec(Infinity, Infinity);
  const max = vec(-Infinity, -Infinity);
  for (const p of points) {
    if (p.x < min.x) min.x = p.x;
    if (p.y < min.y) min.y = p.y;
    if (p.x > max.x) max.x = p.x;
    if (p.y > max.y) max.y = p.y;
  }
  return { min, max, width: max.x - min.x, height: max.y - min.y };
}

/** A clean axis-aligned rectangle ring (clockwise in screen space). */
export function rectRing(x: number, y: number, w: number, h: number): Ring {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}
