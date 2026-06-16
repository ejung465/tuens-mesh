import { useMemo } from "react";
import { computeCoverage } from "@/engine/coverage";
import { useStore } from "@/store/useStore";

/** Memoized scene-wide coverage analysis. Recomputes only when the scene changes. */
export function useCoverage() {
  const scene = useStore((s) => s.scene);
  return useMemo(() => computeCoverage(scene), [scene]);
}
