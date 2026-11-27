# Architecture

Tuens Mesh is a single-page React app with a thin server used only for the
optional AI feature. The valuable, novel part — computing camera coverage and
**blind spots** — is pure client-side geometry.

## Data flow

```
                       ┌─────────────────────────────────────────────┐
                       │ Zustand store (scene: room, obstacles,       │
                       │ cameras, view options) — persisted to        │
                       │ localStorage                                 │
                       └───────────────┬─────────────────────────────┘
                                       │ scene
                          useCoverage() │  (memoized)
                                       ▼
                       ┌─────────────────────────────────────────────┐
                       │ engine/  (pure, dependency-light, tested)    │
                       │  geometry → visibility → coverage            │
                       │  → CoverageResult                            │
                       └───────────────┬─────────────────────────────┘
                                       │ CoverageResult
                 ┌─────────────────────┼─────────────────────┐
                 ▼                     ▼                     ▼
           FloorPlanCanvas       CoverageReport         Header / CameraList
           (SVG render +         (stats, blind          (summary, list)
            interaction)          zone list)

   CameraFeedAnalyzer ──POST /api/analyze-camera──▶ server/analyze.ts
                                                    (Express or Vercel fn)
                                                    Claude vision → params
```

## The engine (`src/engine/`)

The engine is the product IP. It is pure TypeScript with one dependency
(`polygon-clipping`) and is exercised by `engine.test.ts`.

| Module          | Responsibility                                                                       |
| --------------- | ------------------------------------------------------------------------------------ |
| `types.ts`      | `Vec2`, `Ring`, `Segment`, `Camera`, `Obstacle`, `Scene`, `CoverageResult`           |
| `geometry.ts`   | Vector math, shoelace area, centroid, point-in-polygon, **ray–segment** intersection |
| `visibility.ts` | Per-camera **FOV visibility polygon** via hybrid ray casting                         |
| `coverage.ts`   | Scene-level union / difference → coverage, blind spots, redundancy                   |

### Visibility (per camera)

For a camera, rays are cast within its FOV wedge:

1. Uniform angular samples across the wedge (smooth range arcs).
2. Extra rays just to either side of every wall/obstacle corner inside the
   wedge (crisp occlusion edges).
3. Each ray marches to the nearest blocking segment, or clamps to `range`.
4. Hits are sorted by angle and emitted as an apex-anchored polygon.

`O(rays × segments)` — trivially real-time for typical floor plans.

### Coverage (scene)

```
interior   = room  −  obstacles                  (navigable floor)
coverage   = union(per-camera visibility)  ∩  interior
blindSpots = interior  −  coverage               ← headline output
redundant  = union(pairwise camera intersections) ∩ interior
```

Boolean ops go through `polygon-clipping` (robust Martinez implementation),
each wrapped so a degenerate/self-intersecting input degrades gracefully
instead of throwing. Areas use the shoelace formula; conservation
(`covered + blind = floor`) is asserted in tests.

## State (`src/store/useStore.ts`)

A single Zustand store holds the `scene`, the active `tool`, selection, a
pending AI draft, and view-layer toggles. Scene + view are persisted to
`localStorage` (`partialize`); transient UI state is not. Coverage is **not**
stored — it is derived via `useCoverage()` and memoized on the scene.

## Rendering (`src/components/FloorPlanCanvas.tsx`)

A single SVG with a `translate/scale` world→screen transform. Floor, grid,
coverage, blind spots, obstacles, and per-camera footprints render in world
units (clipped to the room); camera markers and labels render in screen space
for crisp, constant-size hit targets. Pan, wheel-zoom, and pointer-driven
place/drag/rotate are handled with a small drag state machine.

## Server (`server/`, `api/`)

The AI feature is the only thing needing a backend, and it exists solely to
keep `ANTHROPIC_API_KEY` server-side.

- `server/analyze.ts` — shared logic: Claude vision + a forced `report_camera`
  tool call returning structured `{ fov, range, mount, ... }`.
- `server/index.ts` — Express: serves `/api/*` and, in production, the built
  SPA from `dist/` (single-process deploy).
- `api/analyze-camera.ts` — Vercel serverless function wrapping the same logic.

Without a key, the endpoint returns `{ ok:false, configured:false }` and the UI
falls back to manual entry — the rest of the app is unaffected.

## Why a web app (and where AR fits)

The original concept imagined AR room scanning. True LiDAR scanning is
native-only and research-grade, but the _valuable_ part — FOV and blind-spot
geometry — is exact 2D math that runs anywhere. v1 uses a drawn floor plan; the
engine is capture-agnostic, so a future WebXR/ARKit capture step can populate
the same `Scene` and feed the same engine unchanged.
