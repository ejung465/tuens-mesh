# Contributing

Thanks for your interest in Tuens Mesh!

## Setup

```bash
npm install
npm run dev        # web app at http://localhost:5173
npm run dev:all    # web app + AI proxy (needs .env)
```

## Scripts

| Script              | Purpose                       |
| ------------------- | ----------------------------- |
| `npm run dev`       | Vite dev server               |
| `npm run dev:all`   | Dev server + AI proxy         |
| `npm run build`     | Type-check + production build |
| `npm test`          | Run unit tests (Vitest)       |
| `npm run lint`      | ESLint                        |
| `npm run format`    | Prettier (write)              |
| `npm run typecheck` | `tsc` without emit            |

## Before opening a PR

Run the same checks CI runs:

```bash
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
```

## Conventions

- **TypeScript, strict.** No `any` without a clear reason.
- **The engine stays pure.** Code in `src/engine/` must not import React, the
  store, or the DOM — it's plain geometry and is unit-tested. New engine
  behavior needs a test in `src/engine/engine.test.ts`.
- **UI uses the design tokens.** Style with the Tailwind theme tokens
  (`bg-card`, `text-muted-foreground`, `border-border`, …), not raw hex, so
  the dark theme stays consistent. shadcn/ui primitives live in
  `src/components/ui/`.
- **Accessibility:** icon-only buttons need `aria-label`; interactive elements
  get `cursor-pointer` and a visible focus ring.
- Keep `server/analyze.ts` the single source of truth for AI logic (both the
  Express proxy and the Vercel function call it).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit.
