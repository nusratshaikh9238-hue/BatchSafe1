# ARCHITECTURE & IMPLEMENTATION DECISIONS

## DEC-001
- **Decision**: Modular monolith inside `backend/` + `server.ts` entry point (`config`, `models`, `repositories`, `services`, `controllers`, `routes`, `middlewares`, `validators`, `jobs`, `utils`).
- **Why**: Matches Architecture PDF Section 7 ("Modular Monolith") and preserves existing `package.json` scripts (`tsx server.ts` / `node server.ts`) without breaking Vite dev middleware.
- **Alternatives considered**: Creating a separate `backend/` package with separate `package.json`. Rejected to keep existing single-repo dev/build scripts intact.
- **Impact**: Clean separation of concerns without unnecessary duplication or build-script churn.
- **Date**: 2026-12-04

## DEC-002
- **Decision**: Repository abstraction supports the installed MongoDB driver when `MONGODB_URI` is set and atomic JSON-file persistence (`data/batchsafe-db.json`) for local development. Production automatic mode requires MongoDB and fails closed if it cannot connect.
- **Why**: The PRD and Architecture specify MongoDB, while local development/tests must work without an external database service.
- **Alternatives considered**: Requiring MongoDB for all development (would block local tests) or silently falling back to JSON in production (could route traffic to a different data store).
- **Impact**: Local commands run without MongoDB; production must configure a transaction-capable MongoDB deployment.

### DEC-006 — Transaction boundary for compound writes
- **Decision**: Multi-record business mutations use `DataStore.transaction()`; the Mongo adapter uses driver sessions, and the JSON adapter commits an isolated working copy atomically.
- **Why**: Stock balances, movement history, audit events, recall quarantine, wastage, and notifications must not be partially persisted when one step fails.
- **Impact**: MongoDB must run as a replica set or sharded cluster. Live adapter verification remains pending without a configured database.
- **Date**: 2026-12-04

## DEC-003
- **Decision**: Preserve `/api/*` endpoints and alias `/api/v1/*` to the same API router; return `{ success: false, error, message, code, errors }` on errors.
- **Why**: Existing React frontend (`frontend/lib/api.ts`) calls `/api/*` and parses `body.error`, while API standards ask for `/api/v1/` and structured error payloads `{ success, message, code, errors }`.
- **Alternatives considered**: Breaking `/api/*` and rewriting frontend `api.ts`. Rejected to preserve zero-breakage frontend compatibility.
- **Impact**: Existing SPA works unchanged; API clients using `/api/v1/` or structured error fields also work.
- **Date**: 2026-12-04

## DEC-004
- **Decision**: Support both `Authorization: Bearer <token>` and `HttpOnly`, `SameSite=Lax` cookie (`batchsafe_session`) backed by server-side `sessions` records.
- **Why**: Existing SPA sends in-memory Bearer tokens (`frontend/lib/api.ts`), while Architecture PDF Section 6.2 recommends `HttpOnly` server-managed sessions. Supporting both avoids breaking the SPA while enabling cookie-based browser sessions.
- **Alternatives considered**: Cookie-only (breaks current SPA `Authorization` header flow without frontend edits).
- **Impact**: Sessions are revocable server-side on logout or user suspension in both modes.
- **Date**: 2026-12-04

## DEC-005
- **Decision**: Generate a random in-process `SESSION_SECRET` fallback only in development/test; enforce explicit `SESSION_SECRET` (>=16 chars) in `NODE_ENV=production`.
- **Why**: Prevents silent invalidation of sessions or insecure hardcoded secrets in production.
- **Alternatives considered**: Hardcoding a static dev secret in source code (violates security rules).
- **Impact**: Production startup fails fast if `SESSION_SECRET` is missing; local dev remains friction-free, but development sessions do not survive server restarts unless a secret is configured.
- **Date**: 2026-12-04
