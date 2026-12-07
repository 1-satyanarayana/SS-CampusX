# SS Campus LMS Platform

Multi-tenant Learning Management System with a React/Vite/TypeScript frontend, a Node.js/Express/TypeScript API, Supabase, optional Redis/BullMQ workers, and Razorpay payments.

## Project layout

- `frontend/` — React 18, Vite 6, TypeScript, and Tailwind CSS.
- `backend/` — Express 4 API and BullMQ worker. The API source entry point is `backend/src/server.ts`; the build emits `backend/dist/server.js`.
- `database/` — ordered PostgreSQL migrations, functions, indexes, and policies.
- `infrastructure/` — Docker, Nginx, and deployment documentation.
- `tests/` — backend and frontend unit/integration tests and a k6 load test.

## Local development

Use Node.js 20 or 22. Install each app's dependencies from the repository root:

```bash
npm install --prefix backend
npm install --prefix frontend
```

Copy `.env.example` to `.env` and `frontend/.env.example` to `frontend/.env`, then fill in the values for your environment. Never put backend secrets in `frontend/.env`.

Run the API, worker, and frontend in separate terminals:

```bash
npm run dev:backend
npm run dev:worker
npm run dev:frontend
```

The API uses `PORT` when set and otherwise listens on `0.0.0.0:5000`. The Vite development server proxies `/api` requests to that local API. The API health check is `/health`; `/ready` reports dependency/readiness status.

To build both applications and start the compiled API:

```bash
npm run build
npm start
```

Apply database migrations after configuring `DATABASE_URL`:

```bash
npm run migrate
```

Run the backend test suite with `npm run test:backend`. No separate frontend test suite is currently configured.

## Render deployment

Deploy the backend, background worker, Redis-compatible Key Value instance, and frontend from this repository. The root `render.yaml` defines all four resources; select it when creating a Render Blueprint. The worker and managed Key Value instance use paid Render plans (the frontend static site may use the free plan).

### Backend — Web Service

- **Root Directory:** `backend`
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/health`
- **Node version:** 20 or 22 (declared by `backend/package.json`)

The start script runs `node dist/server.js`, compiled from `src/server.ts`. Render supplies `PORT`; do not set a fixed port in the Render dashboard. The server binds to `0.0.0.0`.

Set these in the backend service's Environment:

- `NODE_ENV=production`
- `FRONTEND_ORIGIN` — the deployed frontend's full origin, for example `https://your-site.onrender.com`.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
- `REDIS_URL` — a reachable Redis service URL for caching and background queues.
- `SUPER_HOST_EMAIL` and `SUPER_HOST_BOOTSTRAP_TOKEN` — set the intended administrator and a strong, unique bootstrap token.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `RAZORPAY_MODE` if payments are enabled.
- `SENTRY_DSN` if error monitoring is enabled.
- `DATABASE_URL` only in the environment where you run migrations; the API service connects through Supabase and does not need this variable at runtime.

Do not set the Supabase service-role key, Razorpay secrets, or bootstrap token on the frontend. Run database migrations separately with `npm run migrate` from the repository root after setting `DATABASE_URL` to your Supabase PostgreSQL connection string.

### Worker — Background Worker

The worker uses the same backend root directory and build command, and starts with `npm run worker:start`. Set `NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `REDIS_URL`. Set `SENTRY_DSN` if monitoring is enabled. Use the same Supabase and Redis values as the API service.

### Redis — Key Value

The Blueprint creates a private Render Key Value instance with persistence enabled and external connections disabled. After provisioning, copy its **internal connection URL** into `REDIS_URL` on both the backend and worker services. Keep the Key Value instance and services in the same Render region. This is a paid resource; do not expose it publicly.

### Frontend — Static Site

- **Root Directory:** `frontend`
- **Build Command:** `npm ci && npm run build`
- **Publish Directory:** `dist`
- **Node version:** 20 or 22 (declared by `frontend/package.json`)

Set these build-time Environment variables on the Static Site:

- `VITE_API_BASE_URL` — the backend's full HTTPS URL ending in `/api`, for example `https://your-api.onrender.com/api`.
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` — the public anon key only; never use the service-role key here.

Redeploy the Static Site after changing a `VITE_` variable because Vite embeds these values at build time.

## Security and GitHub

Commit the application manifests and lockfiles. `.gitignore` excludes dependency/build output, local environment files, deployment state, and generated files, while allowing the `.env.example` templates. Before pushing, verify that real credentials are only in local ignored `.env` files or deployment secret settings—never in source files or committed environment files.

## Database and bootstrap

1. Create a Supabase project and configure the backend and frontend variables above.
2. Set `DATABASE_URL` and run `npm run migrate`.
3. Configure `SUPER_HOST_EMAIL` and `SUPER_HOST_BOOTSTRAP_TOKEN`, then run `npm run bootstrap:superhost` to generate the one-time setup link. Do not commit the generated link or token.
4. Configure Razorpay webhooks to call `https://your-api.onrender.com/api/payments/webhook` if payments are enabled.

## Docker deployment

The existing Docker Compose configuration runs the API, worker, Redis, frontend, and Nginx load balancer:

```bash
docker compose -f infrastructure/docker/docker-compose.yml up -d --build
```

Configure the root `.env` file before starting the services.
