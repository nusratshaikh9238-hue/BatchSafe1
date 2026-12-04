# BatchSafe

BatchSafe helps grocery retailers and pharmacies track stock by batch, manage expiry and recall risk, record wastage, and follow explainable FEFO recommendations.

## Stack

- React 19, TypeScript, Vite
- Node.js, Express
- Atomic JSON persistence for local use; MongoDB persistence for deployment

## Run locally

Requires Node.js and npm.

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set any needed values.
3. Run `npm run dev` to start Express and the Vite development server.

The app uses `data/batchsafe-db.json` by default in development. Keep this file persistent and backed up if using JSON storage. The MongoDB Node.js driver is included; set `MONGODB_URI` and use `PERSISTENCE_MODE=auto` or `mongodb`. Production `auto` mode requires a successful MongoDB connection and will not silently fall back to JSON. Multi-document transactions require a replica set or sharded MongoDB deployment.

## Checks

- `npm run lint` — TypeScript check
- `npm test` — unit and API integration tests
- `npm run build` — production frontend build

## Backend notes

The application is created by `createApp` in `backend/app.ts` and bootstrapped by `server.ts`. Backend requirements, API notes, security, and deployment details are in [`docs/`](docs/CONTEXT.md).

For production, set `NODE_ENV=production` and a unique `SESSION_SECRET` of at least 16 characters. Configure MongoDB persistence and an allowed `CORS_ORIGIN` when serving the API cross-origin. Never commit `.env`.

Optional Prometheus metrics are available at `GET /api/metrics` when `METRICS_TOKEN` is configured. Use a unique token of at least 32 characters and restrict the endpoint to your monitoring network.
