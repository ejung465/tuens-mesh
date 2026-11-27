import { useMemo } from "react";
import { computeCoverage } from "@/engine/coverage";
import { polygonArea } from "@/engine/geometry";
import type { CoverageResult, Scene } from "@/engine/types";
import { useStore } from "@/store/useStore";

/** Last-resort degraded result if analysis ever throws (it shouldn't). */
function fallback(scene: Scene): CoverageResult {
  const roomArea = polygonArea(scene.room);
  return {
    perCamera: [],
    coverage: [],
    blindSpots: [],
    redundant: [],
    blindRegions: [],
    roomArea,
    obstacleArea: 0,
    floorArea: roomArea,
    coveredArea: 0,
    blindArea: roomArea,
    redundantArea: 0,
    coveragePct: 0,
  };
}

/** Memoized scene-wide coverage analysis. Recomputes only when the scene changes. */
export function useCoverage(): CoverageResult {
  const scene = useStore((s) => s.scene);
  return useMemo(() => {
    try {
      return computeCoverage(scene);
    } catch {
      return fallback(scene);
    }
  }, [scene]);
}
