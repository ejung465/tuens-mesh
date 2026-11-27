# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-06-16

First distribution-ready release.

### Added

- **Coverage engine** — 2D FOV visibility ray-caster + `polygon-clipping`
  coverage / blind-spot / redundancy analysis, unit-tested.
- **Interactive floor-plan canvas** — SVG with pan/zoom; place, drag, and aim
  cameras; draw obstacles; live coverage + blind-spot rendering with callouts.
- **Coverage report** — coverage %, area breakdown, ranked blind zones,
  recommendations.
- **AI camera-feed analysis** — upload a feed still; Claude vision estimates
  FOV, range, mounting, and type to pre-fill a camera. Key stays server-side.
- **Responsive layout** — desktop three-column; mobile/tablet drawers.
- **PWA** — installable, offline-capable via service worker + web manifest.
- **Persistence** — scene auto-saves to `localStorage`; JSON export/import.
- **Error boundary** — graceful recovery with a reset-app-data escape hatch.
- **Tooling & deploy** — ESLint + Prettier, Vitest, GitHub Actions CI,
  Dockerfile + docker-compose, and a Vercel serverless function.

### Notes

- Live AR room capture is deferred to a future release; the engine is
  capture-agnostic and will accept AR-derived scenes unchanged.
