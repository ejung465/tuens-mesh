# Tuens Mesh

**Map your security camera coverage — and find the blind spots — in minutes.**

Setting up security cameras is easy. Knowing what they _can't_ see is hard. Tuens Mesh lets you lay out a room, drop in your cameras, and instantly see the **field of view of each camera**, the **combined coverage mesh**, and — the whole point — the **blind spots** no camera covers. Upload a still from a real camera feed and AI estimates that camera's type, FOV, range, and mounting to pre-fill it for you.

---

## What it does

- 🗺️ **Floor-plan editor** — draw a room, place cameras, add obstacles (walls, furniture, pillars) that block sight.
- 📷 **Per-camera field of view** — set direction, FOV angle, and range; see exactly what each camera sees, occluded by walls in real time.
- 🟢 **Coverage mesh** — the union of every camera's view across the whole floor.
- 🔴 **Blind-spot detection** — uncovered floor is highlighted and itemized, largest-first, with area and location. This is the headline feature.
- 🔁 **Redundancy** — see where 2+ cameras overlap, so you know which areas are resilient to a single camera failing.
- ✨ **AI feed analysis** — upload a camera-feed still + a location; Claude vision estimates camera type, FOV, range, and mounting to pre-fill a new camera.
- 💾 **Local-first** — your layout saves to the browser automatically; export/import as JSON.

## How the engine works

The coverage analysis is exact 2D geometry, not a guess:

1. **Visibility polygon** — for each camera, rays are cast within its FOV wedge and clipped by every wall and obstacle edge (and by its range), producing the precise region it can see.
2. **Coverage** — the visibility polygons are unioned (via `polygon-clipping`) and clipped to the room interior (room minus obstacles).
3. **Blind spots** — `interior − coverage`. Each region is reported with its area and centroid.
4. **Redundancy** — the union of pairwise camera intersections gives the floor seen by 2+ cameras.

Conservation always holds: `covered + blind = navigable floor`. The math is covered by unit tests in [`src/engine/engine.test.ts`](src/engine/engine.test.ts).

---

## Quick start

```bash
npm install
npm run dev          # web app at http://localhost:5173
```

The app is fully usable with no backend. To enable the **AI feed analysis** feature, run the proxy too:

```bash
cp .env.example .env        # then set ANTHROPIC_API_KEY
npm run dev:all             # web app + AI proxy together
```

| Script              | What it does                                          |
| ------------------- | ----------------------------------------------------- |
| `npm run dev`       | Vite dev server (web app only)                        |
| `npm run server`    | Express AI proxy on :8787 (needs `ANTHROPIC_API_KEY`) |
| `npm run dev:all`   | Both, concurrently                                    |
| `npm run build`     | Type-check + production build to `dist/`              |
| `npm start`         | Run the production server (serves `dist/` + `/api`)   |
| `npm test`          | Run the engine unit tests (Vitest)                    |
| `npm run lint`      | ESLint                                                |
| `npm run format`    | Prettier (write)                                      |
| `npm run typecheck` | Type-check without emitting                           |

### AI feature & your API key

The Anthropic key stays **server-side** in the Express proxy ([`server/index.ts`](server/index.ts)) — it is never shipped to the browser. The proxy uses Claude vision with a forced tool call to return structured `{ fov, range, mount, ... }`. Default model is `claude-opus-4-8`; override with `TUENS_MODEL` in `.env`. Without a key, the feature degrades gracefully and you add cameras manually.

---

## Tech stack

- **React 18 + Vite + TypeScript**
- **Tailwind CSS + shadcn/ui** (dark "OLED" design system; slate base + green coverage accent)
- **Zustand** for state (with `localStorage` persistence)
- **polygon-clipping** for robust polygon boolean ops
- **SVG** for the interactive, pan/zoom floor-plan canvas
- **Express + @anthropic-ai/sdk** for the AI proxy

## Project layout

```
src/
  engine/        # the coverage IP — geometry, visibility, coverage (+ tests)
  store/         # Zustand scene store
  components/    # FloorPlanCanvas, Inspector, CoverageReport, CameraFeedAnalyzer, ...
  components/ui/ # shadcn/ui primitives
  hooks/         # useCoverage, useKeyboard
  lib/           # cn(), svg path helpers, formatting, API client
server/          # Express server (AI proxy + static hosting) + shared analyze.ts
api/             # Vercel serverless function (shares server/analyze.ts)
docs/            # ARCHITECTURE.md
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together.

## Keyboard shortcuts

`V` select · `C` add camera · `O` draw obstacle · `Del` remove selected · `Esc` deselect.

## Deploy

Three options — see [DEPLOY.md](DEPLOY.md) for details:

- **Docker** — `docker compose up --build` → single container serving the SPA + `/api` on :8787.
- **Vercel** — import the repo (Vite preset auto-detected); the AI runs as a serverless function. Add `ANTHROPIC_API_KEY` in project settings.
- **Static** — host `dist/` anywhere (AI disabled, everything else works).

## Install as an app (PWA)

The production build ships a service worker + web manifest, so Tuens Mesh is
installable and works offline after first load.

---

## Roadmap

- **AR capture** — scan a room with WebXR / native ARKit to auto-generate the floor plan and camera positions, feeding the same engine. (v1 uses a drawn floor plan; the geometry engine is capture-agnostic.)
- **Numeric direction from AI** — infer camera bearing, not just FOV/range.
- **3D coverage** — vertical FOV and mounting height for multi-floor / ceiling analysis.
- **Polygonal rooms** — non-rectangular boundaries with draggable vertices.

## Status

**1.0** — distribution-ready. The coverage engine, floor-plan editor, AI
analysis, responsive/PWA shell, and CI/deploy pipeline are all in place. Live AR
capture is the next major milestone (see Roadmap).

## License

[MIT](LICENSE) © 2026 ejung465. _(Permissive default — swap to a proprietary
license before commercial release if you'd rather not allow reuse.)_
