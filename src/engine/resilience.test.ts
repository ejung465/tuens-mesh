import { describe, expect, it } from "vitest";
import { computeCoverage } from "./coverage";
import { rectRing } from "./geometry";
import type { Camera, Scene } from "./types";

const room = rectRing(0, 0, 20, 20);
const cam = (over: Partial<Camera>): Camera => ({
  id: "c",
  label: "c",
  position: { x: 10, y: 10 },
  direction: 0,
  fov: 360,
  range: 40,
  enabled: true,
  ...over,
});

describe("coverage resilience", () => {
  it("zero cameras → everything is blind", () => {
    const r = computeCoverage({ room, obstacles: [], cameras: [], unit: "ft" });
    expect(r.coveredArea).toBe(0);
    expect(r.coveragePct).toBe(0);
    expect(r.blindArea).toBeCloseTo(r.floorArea, 0);
  });

  it("a camera outside the room yields finite, bounded output", () => {
    const scene: Scene = {
      room,
      obstacles: [],
      unit: "ft",
      cameras: [cam({ position: { x: -50, y: -50 }, fov: 90 })],
    };
    const r = computeCoverage(scene);
    expect(Number.isFinite(r.coveredArea)).toBe(true);
    expect(Number.isFinite(r.blindArea)).toBe(true);
    expect(r.coveragePct).toBeGreaterThanOrEqual(0);
    expect(r.coveragePct).toBeLessThanOrEqual(1);
  });

  it("an obstacle straddling a wall does not throw", () => {
    const scene: Scene = {
      room,
      obstacles: [{ id: "o", label: "o", points: rectRing(-2, -2, 6, 6) }],
      unit: "ft",
      cameras: [cam({})],
    };
    expect(() => computeCoverage(scene)).not.toThrow();
    expect(Number.isFinite(computeCoverage(scene).floorArea)).toBe(true);
  });

  it("disabled cameras contribute no coverage", () => {
    const scene: Scene = {
      room,
      obstacles: [],
      unit: "ft",
      cameras: [cam({ enabled: false })],
    };
    expect(computeCoverage(scene).coveredArea).toBe(0);
  });
});
