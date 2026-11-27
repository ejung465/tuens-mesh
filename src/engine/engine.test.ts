import { describe, expect, it } from "vitest";
import {
  computeVisibilityPolygon,
  polygonArea,
  pointInRing,
  raySegment,
  rectRing,
  signedArea,
} from "./index";
import { computeCoverage } from "./coverage";
import type { Camera, Scene } from "./types";

const camera = (over: Partial<Camera> = {}): Camera => ({
  id: "c1",
  label: "Cam",
  position: { x: 0, y: 0 },
  direction: 0,
  fov: 90,
  range: 10,
  enabled: true,
  ...over,
});

describe("geometry primitives", () => {
  it("computes polygon area via shoelace", () => {
    expect(polygonArea(rectRing(0, 0, 4, 3))).toBeCloseTo(12);
  });

  it("signed area flips with winding", () => {
    const r = rectRing(0, 0, 2, 2);
    expect(Math.sign(signedArea(r))).toBe(
      -Math.sign(signedArea([...r].reverse())),
    );
  });

  it("point-in-ring detects inside vs outside", () => {
    const r = rectRing(0, 0, 10, 10);
    expect(pointInRing({ x: 5, y: 5 }, r)).toBe(true);
    expect(pointInRing({ x: 15, y: 5 }, r)).toBe(false);
  });

  it("ray hits a segment at the expected distance", () => {
    const t = raySegment(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { a: { x: 5, y: -1 }, b: { x: 5, y: 1 } },
    );
    expect(t).toBeCloseTo(5);
  });

  it("ray misses a segment behind it", () => {
    const t = raySegment(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { a: { x: -5, y: -1 }, b: { x: -5, y: 1 } },
    );
    expect(t).toBeNull();
  });
});

describe("visibility polygon", () => {
  it("a 90° unobstructed view ≈ a quarter circle (πr²/4)", () => {
    const poly = computeVisibilityPolygon(camera({ fov: 90, range: 10 }), []);
    const expected = (Math.PI * 100) / 4;
    // Polygonal sampling under-approximates the arc slightly.
    expect(polygonArea(poly)).toBeGreaterThan(expected * 0.97);
    expect(polygonArea(poly)).toBeLessThanOrEqual(expected * 1.001);
  });

  it("a wall in front clips the range", () => {
    const wall = { a: { x: 4, y: -10 }, b: { x: 4, y: 10 } };
    const blocked = computeVisibilityPolygon(camera({ fov: 90, range: 10 }), [
      wall,
    ]);
    const open = computeVisibilityPolygon(camera({ fov: 90, range: 10 }), []);
    expect(polygonArea(blocked)).toBeLessThan(polygonArea(open));
    // No point should sit appreciably past the wall.
    expect(Math.max(...blocked.map((p) => p.x))).toBeLessThan(4.2);
  });

  it("full 360° view ≈ a full circle", () => {
    const poly = computeVisibilityPolygon(camera({ fov: 360, range: 10 }), []);
    expect(polygonArea(poly)).toBeGreaterThan(Math.PI * 100 * 0.97);
  });
});

describe("coverage analysis", () => {
  const room = rectRing(0, 0, 20, 20);

  it("one camera leaves blind spots; coverage < floor", () => {
    const scene: Scene = {
      room,
      obstacles: [],
      unit: "ft",
      cameras: [
        camera({ position: { x: 1, y: 1 }, direction: 45, fov: 80, range: 12 }),
      ],
    };
    const r = computeCoverage(scene);
    expect(r.floorArea).toBeCloseTo(400, 0);
    expect(r.coveredArea).toBeGreaterThan(0);
    expect(r.coveredArea).toBeLessThan(r.floorArea);
    expect(r.blindArea).toBeGreaterThan(0);
    // Conservation: covered + blind ≈ floor.
    expect(r.coveredArea + r.blindArea).toBeCloseTo(r.floorArea, 0);
  });

  it("a wide central camera covers more than a narrow one", () => {
    const wide = computeCoverage({
      room,
      obstacles: [],
      unit: "ft",
      cameras: [camera({ position: { x: 10, y: 10 }, fov: 360, range: 30 })],
    });
    const narrow = computeCoverage({
      room,
      obstacles: [],
      unit: "ft",
      cameras: [camera({ position: { x: 10, y: 10 }, fov: 40, range: 30 })],
    });
    expect(wide.coveragePct).toBeGreaterThan(narrow.coveragePct);
  });

  it("an obstacle casts a blind shadow", () => {
    const open = computeCoverage({
      room,
      obstacles: [],
      unit: "ft",
      cameras: [camera({ position: { x: 1, y: 10 }, fov: 120, range: 40 })],
    });
    const withPillar = computeCoverage({
      room,
      obstacles: [{ id: "o1", label: "Pillar", points: rectRing(9, 8, 2, 4) }],
      unit: "ft",
      cameras: [camera({ position: { x: 1, y: 10 }, fov: 120, range: 40 })],
    });
    expect(withPillar.coveredArea).toBeLessThan(open.coveredArea);
  });

  it("two overlapping cameras produce redundant coverage", () => {
    const r = computeCoverage({
      room,
      obstacles: [],
      unit: "ft",
      cameras: [
        camera({ id: "a", position: { x: 10, y: 10 }, fov: 360, range: 30 }),
        camera({ id: "b", position: { x: 11, y: 10 }, fov: 360, range: 30 }),
      ],
    });
    expect(r.redundantArea).toBeGreaterThan(0);
    expect(r.redundantArea).toBeLessThanOrEqual(r.coveredArea + 1e-6);
  });
});
