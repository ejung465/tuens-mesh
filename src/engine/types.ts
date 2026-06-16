/**
 * Core geometric & domain types for the Tuens Mesh coverage engine.
 * All coordinates are in abstract "world units" (default label: feet).
 * The X axis points right (east); Y points down (screen convention).
 * Angles are in DEGREES, measured clockwise from +X (because Y is down),
 * which matches how the canvas renders them. The engine converts to radians
 * internally where needed.
 */

export interface Vec2 {
  x: number;
  y: number;
}

/** An ordered loop of vertices. The closing edge (last -> first) is implicit. */
export type Ring = Vec2[];

export interface Segment {
  a: Vec2;
  b: Vec2;
}

/** A sight-blocking region inside the room (furniture, pillar, interior wall). */
export interface Obstacle {
  id: string;
  label: string;
  /** Polygon vertices in world units. */
  points: Ring;
}

export interface Camera {
  id: string;
  label: string;
  position: Vec2;
  /** Facing direction in degrees (clockwise from +X). */
  direction: number;
  /** Total horizontal field-of-view angle in degrees (e.g. 90). */
  fov: number;
  /** Maximum effective range in world units. */
  range: number;
  /** Mounting note, e.g. "ceiling", "wall corner" (often filled by AI). */
  mount?: string;
  /** Display tint; falls back to the palette default when omitted. */
  color?: string;
  enabled: boolean;
}

export interface Scene {
  /** Outer room boundary (walls). */
  room: Ring;
  obstacles: Obstacle[];
  cameras: Camera[];
  /** Real-world unit label for display, e.g. "ft" or "m". */
  unit: string;
}

/** A polygon with holes, ready for rendering: ring[0] is the outer boundary. */
export type PolygonWithHoles = Ring[];

export interface CoverageResult {
  /** Visibility polygon per enabled camera, in scene order. */
  perCamera: { cameraId: string; polygon: Ring }[];
  /** Floor area the cameras collectively see (room minus obstacles, clipped). */
  coverage: PolygonWithHoles[];
  /** Uncovered floor regions — the blind spots. */
  blindSpots: PolygonWithHoles[];
  /** Floor covered by 2+ cameras (redundant / overlapping coverage). */
  redundant: PolygonWithHoles[];
  /** Discrete blind-spot regions sorted largest-first, with area + centroid. */
  blindRegions: { area: number; centroid: Vec2 }[];

  roomArea: number;
  obstacleArea: number;
  /** Navigable floor = room minus obstacles. The denominator for coverage %. */
  floorArea: number;
  coveredArea: number;
  blindArea: number;
  redundantArea: number;
  /** coveredArea / floorArea, in [0, 1]. */
  coveragePct: number;
}
