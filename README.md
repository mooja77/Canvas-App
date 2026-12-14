# QualCanvas (`Canvas-App`)

Qualitative research and coding workspace. Live at https://qualcanvas.com (API at https://api.qualcanvas.com).

## Monorepo structure

- `apps/backend` — Express + Prisma API
- `apps/frontend` — React + Vite SPA and prerendered marketing pages
- `shared` — Shared TypeScript package

## Run locally

Prerequisites: Node.js 22, npm, and PostgreSQL.

```bash
npm ci
npm run db:migrate
npm run db:seed              # optional
npm run dev                  # builds shared and starts backend + frontend
```

Run services individually:

```bash
npm run dev:backend
npm run dev:frontend
```

## Test and check

```bash
npm run typecheck
npm run lint
npm run format:check
npm test                     # builds shared, runs backend + frontend Vitest and script tests
npm run build
npm run build:budget
npm run test:e2e             # Playwright Chromium suite
```

## Deploy

- **Backend API (`https://api.qualcanvas.com`)**: Pushing or merging to `main` auto-deploys Railway service `Canvas-App` using the root `Dockerfile` and `railway.json`. Verify with `GET https://api.qualcanvas.com/health`.
- **Frontend (`https://qualcanvas.com`)**: Pushing or merging to `main` triggers `.github/workflows/deploy-frontend.yml`, which builds `shared` and `apps/frontend` and publishes `apps/frontend/dist` to Cloudflare Pages `qualcanvas`.
