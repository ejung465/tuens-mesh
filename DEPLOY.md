# Deploying Tuens Mesh

The app is client-side; a server is only needed for the optional AI feature.
Three supported paths, in rough order of simplicity.

## Environment variables

| Variable            | Required | Default           | Purpose                                     |
| ------------------- | -------- | ----------------- | ------------------------------------------- |
| `ANTHROPIC_API_KEY` | No       | —                 | Enables AI camera-feed analysis             |
| `TUENS_MODEL`       | No       | `claude-opus-4-8` | Vision model for analysis                   |
| `PORT`              | No       | `8787`            | Port for the Node server (Docker/self-host) |

Without `ANTHROPIC_API_KEY`, the app runs fully — only AI feed analysis is
disabled (it falls back to manual camera entry).

---

## 1. Docker (single container, self-hosted)

Express serves the built SPA **and** `/api` from one process.

```bash
# with docker compose (reads ANTHROPIC_API_KEY from your shell or a .env file)
docker compose up --build

# or plain docker
docker build -t tuens-mesh .
docker run -p 8787:8787 -e ANTHROPIC_API_KEY=sk-ant-... tuens-mesh
```

Open http://localhost:8787.

## 2. Vercel (static SPA + serverless AI)

`api/analyze-camera.ts` is a Vercel function sharing logic with the Express
proxy, so no server to manage.

1. Import the repo in Vercel (it auto-detects the Vite framework preset).
2. Add `ANTHROPIC_API_KEY` (and optionally `TUENS_MODEL`) in Project →
   Settings → Environment Variables.
3. Deploy. `vercel.json` already sets the build command and output dir.

Netlify/Render/Railway work the same way: build with `npm run build`, serve
`dist/`, and expose `api/` (or run the Node server from §1 for the API).

## 3. Static-only (no AI)

Any static host (GitHub Pages, S3, Cloudflare Pages) can serve `dist/`:

```bash
npm run build
# upload the dist/ folder
```

The AI feed-analysis button will report "not configured"; everything else —
the coverage engine, editor, export/import, offline PWA — works.

> **GitHub Pages note:** Pages serves under `/<repo>/`. Set Vite's `base` to
> `/tuens-mesh/` for that path, or use a custom domain at the root.

---

## PWA / offline

The production build ships a service worker (via `vite-plugin-pwa`) and a web
manifest, so the app is installable and works offline after first load. API
calls always go to the network (never cached).

## CI

`.github/workflows/ci.yml` runs lint, format check, type check, tests, and a
production build on every push and PR.
