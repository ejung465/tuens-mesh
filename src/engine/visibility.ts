/**
 * FOV-limited, range-limited visibility polygon for a single camera.
 *
 * Approach (hybrid ray-casting):
 *   1. Sample the FOV wedge at a fixed angular resolution so open areas render
 *      as a smooth range arc and wall cuts are captured cleanly.
 *   2. Add rays aimed just to either side of every obstacle/wall corner inside
 *      the wedge, so the polygon wraps crisply around occluders.
 *   3. For each ray, march to the nearest blocking segment (or the range arc).
 *   4. Sort hits by angle across the wedge and emit the polygon (apex-anchored
 *      at the camera for a partial FOV; a closed loop for a full 360°).
 *
 * This is O(rays x segments). For the handful of cameras and walls in a typical
 * floor plan it is comfortably real-time.
 */

import {
  angleDelta,
  angleWithin,
  deg2rad,
  raySegment,
} from "./geometry";
import type { Camera, Ring, Segment, Vec2 } from "./types";

const CORNER_EPS = 1e-4;

export function computeVisibilityPolygon(
  camera: Camera,
  segments: Segment[],
): Ring {
  const origin = camera.position;
  const range = Math.max(0.0001, camera.range);
  const fovRad = deg2rad(Math.min(360, Math.max(0, camera.fov)));
  const full = fovRad >= Math.PI * 2 - 1e-6;
  const facing = deg2rad(camera.direction);
  const from = full ? 0 : facing - fovRad / 2; // wedge start angle

  // Angular resolution: dense enough for smooth arcs, capped for performance.
  const span = full ? Math.PI * 2 : fovRad;
  const steps = Math.max(48, Math.ceil((span / (Math.PI * 2)) * 240));

  const angles: number[] = [];

  // 1) Uniform samples across the wedge.
  for (let i = 0; i <= steps; i++) {
    angles.push(from + (span * i) / steps);
  }

  // 2) Corner-targeted rays (and their epsilon neighbours) within the wedge.
  for (const s of segments) {
    for (const p of [s.a, s.b]) {
      const ang = Math.atan2(p.y - origin.y, p.x - origin.x);
      if (full || angleWithin(ang, from, span)) {
        angles.push(ang - CORNER_EPS, ang, ang + CORNER_EPS);
      }
    }
  }

  // 3) March each ray to the nearest hit (or clamp to the range arc).
  const hits: { ang: number; point: Vec2 }[] = [];
  for (const theta of angles) {
    const dir = { x: Math.cos(theta), y: Math.sin(theta) };
    let best = range;
    for (const seg of segments) {
      const t = raySegment(origin, dir, seg);
      if (t !== null && t > 1e-9 && t < best) best = t;
    }
    hits.push({
      ang: theta,
      point: { x: origin.x + dir.x * best, y: origin.y + dir.y * best },
    });
  }

  // 4) Order hits around the wedge and assemble the polygon.
  hits.sort((u, v) => angleDelta(from, u.ang) - angleDelta(from, v.ang));

  const ring: Ring = hits.map((h) => h.point);
  if (!full) ring.unshift({ x: origin.x, y: origin.y }); // apex at the camera
  return ring;
}
