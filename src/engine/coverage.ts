/**
 * Scene-level coverage analysis.
 *
 * Pipeline:
 *   interior   = room  -  obstacles                  (the navigable floor)
 *   perCamera  = visibility polygon for each camera
 *   coverage   = union(perCamera)  ∩  interior
 *   blindSpots = interior  -  coverage               (← the headline output)
 *   redundant  = union(pairwise camera intersections) ∩ interior
 *
 * Boolean ops are delegated to `polygon-clipping` (robust Martinez impl);
 * everything else is local shoelace/centroid math.
 */

import polygonClipping from "polygon-clipping";
import type {
  MultiPolygon as PCMulti,
  Polygon as PCPolygon,
  Ring as PCRing,
} from "polygon-clipping";

/** `Geom` is not exported by the package, so reconstruct it locally. */
type PCGeom = PCPolygon | PCMulti;

import { centroid, polygonArea, ringToSegments, signedArea } from "./geometry";
import { computeVisibilityPolygon } from "./visibility";
import type {
  CoverageResult,
  PolygonWithHoles,
  Ring,
  Scene,
  Segment,
  Vec2,
} from "./types";

/* ---------- conversions between engine rings and polygon-clipping ---------- */

function toPCRing(ring: Ring): PCRing {
  const out: PCRing = ring.map((p) => [p.x, p.y] as [number, number]);
  if (out.length > 0) {
    const f = out[0];
    const l = out[out.length - 1];
    if (f[0] !== l[0] || f[1] !== l[1]) out.push([f[0], f[1]]);
  }
  return out;
}

const toPCPolygon = (ring: Ring): PCPolygon => [toPCRing(ring)];

function fromPCPolygon(poly: PCPolygon): PolygonWithHoles {
  return poly.map((r) => {
    const pts: Vec2[] = r.map(([x, y]) => ({ x, y }));
    // Drop the closing duplicate vertex for clean rendering/area math.
    if (pts.length > 1) {
      const f = pts[0];
      const l = pts[pts.length - 1];
      if (f.x === l.x && f.y === l.y) pts.pop();
    }
    return pts;
  });
}

const fromPCMulti = (mp: PCMulti): PolygonWithHoles[] => mp.map(fromPCPolygon);

/* ---------------------------------- areas ---------------------------------- */

/** Area of one polygon-with-holes: |outer| minus each hole. */
function polygonWithHolesArea(poly: PolygonWithHoles): number {
  if (poly.length === 0) return 0;
  let area = polygonArea(poly[0]);
  for (let i = 1; i < poly.length; i++) area -= polygonArea(poly[i]);
  return Math.max(0, area);
}

const multiArea = (polys: PolygonWithHoles[]): number =>
  polys.reduce((sum, p) => sum + polygonWithHolesArea(p), 0);

/* --------------------------------- helpers --------------------------------- */

/*
 * polygon-clipping can throw on degenerate / self-intersecting input (e.g. a
 * camera dragged on top of a wall). These wrappers degrade gracefully instead
 * of crashing the render — coverage analysis is best-effort, never fatal.
 */
function safeUnion(geoms: PCGeom[]): PCMulti {
  if (geoms.length === 0) return [];
  const [first, ...rest] = geoms;
  try {
    return polygonClipping.union(first, ...rest);
  } catch {
    return [];
  }
}

function safeIntersection(a: PCGeom, b: PCGeom): PCMulti {
  try {
    return polygonClipping.intersection(a, b);
  } catch {
    return [];
  }
}

function safeDifference(
  subject: PCMulti,
  clip: PCMulti,
  fallback: PCMulti,
): PCMulti {
  if (!subject.length) return [];
  if (!clip.length) return subject;
  try {
    return polygonClipping.difference(subject, clip);
  } catch {
    return fallback;
  }
}

/** Collect every sight-blocking segment: room walls + obstacle edges. */
export function sceneSegments(scene: Scene): Segment[] {
  const segs: Segment[] = ringToSegments(scene.room);
  for (const o of scene.obstacles) segs.push(...ringToSegments(o.points));
  return segs;
}

/* --------------------------------- compute --------------------------------- */

export function computeCoverage(scene: Scene): CoverageResult {
  const roomPoly = toPCPolygon(scene.room);
  const obstaclePolys = scene.obstacles
    .filter((o) => o.points.length >= 3)
    .map((o) => toPCPolygon(o.points));

  // Navigable floor = room minus obstacles.
  let interiorMP: PCMulti = [roomPoly];
  if (obstaclePolys.length) {
    try {
      interiorMP = polygonClipping.difference(roomPoly, ...obstaclePolys);
    } catch {
      interiorMP = [roomPoly]; // ignore obstacles if the boolean op fails
    }
  }

  const segments = sceneSegments(scene);
  const activeCameras = scene.cameras.filter((c) => c.enabled);

  const perCamera = activeCameras.map((cam) => ({
    cameraId: cam.id,
    polygon: computeVisibilityPolygon(cam, segments),
  }));

  const camPolys: PCPolygon[] = perCamera
    .filter((c) => c.polygon.length >= 3)
    .map((c) => toPCPolygon(c.polygon));

  // Coverage = union of camera views, clipped to the interior floor.
  const coverageRaw = safeUnion(camPolys);
  const coverageMP: PCMulti =
    coverageRaw.length && interiorMP.length
      ? safeIntersection(coverageRaw, interiorMP)
      : [];

  // Blind spots = interior minus coverage.
  const blindMP: PCMulti = safeDifference(interiorMP, coverageMP, interiorMP);

  // Redundancy = floor seen by 2+ cameras (union of pairwise intersections).
  const pairwise: PCMulti[] = [];
  for (let i = 0; i < camPolys.length; i++) {
    for (let j = i + 1; j < camPolys.length; j++) {
      const inter = safeIntersection(camPolys[i], camPolys[j]);
      if (inter.length) pairwise.push(inter);
    }
  }
  const redundantRaw = safeUnion(pairwise as PCGeom[]);
  const redundantMP: PCMulti =
    redundantRaw.length && interiorMP.length
      ? safeIntersection(redundantRaw, interiorMP)
      : [];

  const coverage = fromPCMulti(coverageMP);
  const blindSpots = fromPCMulti(blindMP);
  const redundant = fromPCMulti(redundantMP);

  const blindRegions = blindSpots
    .map((poly) => ({
      area: polygonWithHolesArea(poly),
      centroid: centroid(poly[0]),
    }))
    .filter((r) => r.area > 1e-6)
    .sort((a, b) => b.area - a.area);

  const roomArea = Math.abs(signedArea(scene.room));
  const obstacleArea = scene.obstacles.reduce(
    (s, o) => s + polygonArea(o.points),
    0,
  );
  const floorArea = multiArea(fromPCMulti(interiorMP));
  const coveredArea = multiArea(coverage);
  const blindArea = multiArea(blindSpots);
  const redundantArea = multiArea(redundant);

  return {
    perCamera,
    coverage,
    blindSpots,
    redundant,
    blindRegions,
    roomArea,
    obstacleArea,
    floorArea,
    coveredArea,
    blindArea,
    redundantArea,
    coveragePct: floorArea > 0 ? Math.min(1, coveredArea / floorArea) : 0,
  };
}
