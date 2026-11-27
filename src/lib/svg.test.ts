import { describe, expect, it } from "vitest";
import {
  multiPolygonToPath,
  polar,
  polygonWithHolesToPath,
  ringToPoints,
  round,
} from "./svg";

describe("svg helpers", () => {
  it("ringToPoints formats coordinate pairs", () => {
    expect(
      ringToPoints([
        { x: 0, y: 0 },
        { x: 1, y: 2 },
      ]),
    ).toBe("0,0 1,2");
  });

  it("round trims to 3 decimals", () => {
    expect(round(1.23456)).toBe(1.235);
    expect(round(2)).toBe(2);
  });

  it("polar places a point at the given angle and distance", () => {
    const east = polar({ x: 0, y: 0 }, 0, 10);
    expect(east.x).toBeCloseTo(10);
    expect(east.y).toBeCloseTo(0);
    const south = polar({ x: 0, y: 0 }, 90, 10); // Y is down
    expect(south.x).toBeCloseTo(0);
    expect(south.y).toBeCloseTo(10);
  });

  it("polygonWithHolesToPath emits a closed subpath per ring", () => {
    const outer = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const hole = [
      { x: 3, y: 3 },
      { x: 6, y: 3 },
      { x: 6, y: 6 },
    ];
    const d = polygonWithHolesToPath([outer, hole]);
    expect(d.startsWith("M0,0")).toBe(true);
    expect((d.match(/Z/g) ?? []).length).toBe(2);
  });

  it("multiPolygonToPath joins polygons and skips degenerate rings", () => {
    const tri = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ];
    const degenerate = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]; // fewer than 3 points
    const d = multiPolygonToPath([[tri], [degenerate]]);
    expect((d.match(/Z/g) ?? []).length).toBe(1);
  });
});
