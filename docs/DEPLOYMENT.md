# DEPLOYMENT

## Environment Variables
Defined in `.env.example` (never commit `.env`):
- `VITE_API_URL` (Vercel build variable; Render backend origin such as `https://batchsafe1.onrender.com`, no trailing slash; leave empty for same-origin local development)
- `PORT` (default `3000`)
- `NODE_ENV` (`development` | `production` | `test`)
- `PERSISTENCE_MODE` (`auto` | `json` | `mongodb`; default `auto`)
- `MONGODB_URI` (optional; required when `PERSISTENCE_MODE=mongodb`)
- `MONGODB_DB_NAME` (default `batchsafe`)
- MongoDB server version 5.0+ on a replica set or sharded cluster (transactions and paginated report summaries)
- `SESSION_SECRET` (required in production, min 16 chars)
- `BATCHSAFE_WORKSPACE_PASSCODE` (optional override for seeded `ws_freshbasket` workspace)
- `CORS_ORIGIN` (optional comma-separated allowed origins)
- `TRUST_PROXY_HOPS` (default `0`; set to the exact number of trusted reverse-proxy hops)
- `EXPIRY_WORKER_INTERVAL_MS` (default `900000` = 15 minutes; `0` disables periodic scan)
- `RATE_LIMIT_AUTH_MAX` (default `25` per minute)
- `RATE_LIMIT_WRITE_MAX` (default `120` per minute)
- `METRICS_TOKEN` (optional; enables `GET /api/metrics` with Bearer authentication, minimum 32 characters)
- `GEMINI_API_KEY`, `APP_URL` (AI Studio host metadata)

## Commands
- Install: `npm install`
- Development (Express + Vite HMR + expiry notification scan): `npm run dev`
- Type check: `npm run lint`
- Build frontend: `npm run build`
- Run tests: `npm test`
- Production start: `NODE_ENV=production node server.ts` (or `npm start`)

## Health & Operations
- Liveness: `GET /api/health`
- Readiness: `GET /api/health/ready`
- Metrics: `GET /api/metrics` (Prometheus text format; hidden unless `METRICS_TOKEN` is configured)
- Logs: Structured JSON logs in production, readable logs in dev; sensitive fields redacted.
- Metrics are maintained per process and report request counts/durations by route template, Node.js uptime/memory, and a live DataStore ping. Scrape every application instance separately; keep the endpoint on a private monitoring network and rotate its token.
- MongoDB mode shares atomic rate-limit counters between instances; JSON mode is process-local. Use MongoDB persistence for horizontally scaled deployment.
- Production `PERSISTENCE_MODE=auto` requires `MONGODB_URI` and a successful connection; startup fails rather than falling back to JSON. Explicit `PERSISTENCE_MODE=json` remains available when intentionally selected.
- MongoDB must run as a replica set or sharded cluster for compound write transactions.

## Vercel Frontend + Render Backend
- Set Vercel's `VITE_API_URL` to `https://batchsafe1.onrender.com` (no trailing slash) for Production, then redeploy the frontend.
- Set Render's `CORS_ORIGIN` to `https://batch-safe1.vercel.app`. If you also use the Git deployment domain or preview deployments, add their exact origins as comma-separated values (the production Git alias visible in Vercel is `https://batch-safe1-git-main-nusrat14.vercel.app`).
- Set Render's production variables, including `NODE_ENV=production`, a unique `SESSION_SECRET`, and MongoDB settings. `PERSISTENCE_MODE=auto` requires `MONGODB_URI` in production.
- Confirm the Render service responds at `/api/health/ready`, then sign in through the Vercel site.
