# PROJECT MEMORY

## Current State
- **Backend status**: Active Express runtime is modular and DataStore-backed for auth, reads, writes, reports, audit, and expiry scanning.
- **Current module**: Production hardening and persistence verification.
- **Current phase**: Runtime cutover and transaction implementation are complete; live MongoDB verification remains.

## Completed
- Inspected PRD (`public/assets/aistudio/BatchSafe_Original_PRD_MERN_Stack_d5e398fb.pdf`), Architecture PDF (`public/assets/aistudio/BatchSafe_Production_Grade_SaaS_Architecture_5d2f5ed0.pdf`), frontend (`frontend/lib/api.ts`, `frontend/context/BatchSafeContext.tsx`, pages), and existing backend.
- Added env template, developer README, and corrected TODO/status to describe the actual runtime.
- Wired security headers, request logging, centralized error handling, JSON API 404s, configurable write limiting and explicit proxy trust into the running server.
- Active session signing now uses validated environment configuration; `BATCHSAFE_DB_FILE` selects the JSON store path.
- `/api/v1/*` is rewritten to existing `/api/*` handlers; both prefixes retain SPA-compatible response shapes.
- Added authenticated, workspace-scoped query endpoints through `backend/routes/query.routes.ts` and `backend/controllers/query.controller.ts`; added readiness and batch archive handlers.
- Exported `createApp({serveFrontend?})`; API tests now run against an ephemeral HTTP server and isolated JSON database.
- Added unit/API tests covering timezone and expiry, validation, password hashing, FEFO ranking/exclusions, tenant isolation, auth/RBAC, malformed JSON, idempotency, recalls, and wastage valuation.
- Health/readiness and not-found responses are covered by integration tests; unknown runtime errors no longer log raw error messages that could include connection secrets.
- Added a configurable non-overlapping periodic expiry scanner to direct server startup, with graceful SIGINT/SIGTERM shutdown.
- Worker shutdown waits for any active scan; unit coverage verifies no overlap and disabled intervals.
- Added DataStore transactions for compound writes, Mongo session propagation, JSON rollback coverage, corrupt-file fail-closed behavior, and production persistence fail-closed behavior.
- Hardened MongoDB shared rate-limit counters against concurrent first-request upsert races; type-check, all 22 tests, and production build pass.
- Expanded API integration coverage for documented list filters, query validation, wastage/audit filters, and notification read-state; all 23 tests pass.
- Moved product, supplier, movement, recall, audit, and notification pagination into DataStore repositories, added Mongo compound indexes, and kept JSON behavior aligned; type-check and 23 tests pass.
- Added Manager role checks and rejected explicitly empty pagination parameters to match the API contract.
- Verified Admin/Manager/Staff/Auditor critical flows, role changes, filters, report totals, and high-risk failures; updated requirement statuses.
- Moved wastage filters, paging, totals, and partial-cost reporting into DataStore repositories, including Mongo aggregation for full-filter totals; type-check and 23 tests pass.
- Moved batch and expiry filtering/counting/pagination into repositories; expiry pages enrich selected lots and sibling lots to preserve accurate FEFO ranks.
- Added token-protected Prometheus metrics for per-instance requests, process uptime/memory, and DataStore availability; endpoint tests included.
- Moved recall, wastage, and movement report paging and full-result totals into repository queries; inventory/expiry report aggregation remains.
- Moved inventory/expiry report pages and full-set unit/eligibility totals into DataStore queries and Mongo aggregates; MongoDB 5.0+ is required.

## In Progress
- Verify MongoDB startup, indexes, and multi-record transactions against a live replica set when a URI/server is available.
- Local critical API coverage is complete; current verification passes type-check, 23 tests, and production build.
- All list and report filters/page retrieval now run through DataStore repository queries; Mongo report summaries are aggregated over the full filtered result.

## Important Decisions
- DEC-001: Modular monolith inside `backend/` keeping `server.ts` entry point.
- DEC-002: Repository pattern supporting installed MongoDB driver (`MONGODB_URI` set) and atomic JSON fallback (`data/batchsafe-db.json`) for local use; production auto mode fails closed.
- DEC-006: Compound business mutations use store transactions; MongoDB deployments must support transactions (replica set or sharded cluster).
- DEC-003: Keep `/api/*` routes + `{ error }` compatibility alongside `/api/v1/*` alias and `{ success, message, code, errors }`.
- DEC-004: Support both `Authorization: Bearer` and `HttpOnly` cookie session tokens.
- DEC-005: Require explicit `SESSION_SECRET` in production; safe random fallback only in dev/test.

## Important Constraints
- MongoDB Node.js driver is installed and locked in the package manifest. No MongoDB URI/server is available in this workspace.
- Node v24.18.0 available; `tsx` available for running TS and tests.

## Known Issues
- JSON file persistence is process-local and not safe for multiple server instances; production requires verified MongoDB/transaction strategy.
- MongoDB adapter and transaction behavior still need verification against a live replica set.
- JSON-mode rate limiting is per process; MongoDB mode uses shared atomic counters. Metrics are per instance; the monitoring system must scrape each instance.

## Next Actions
1. Expand route integration coverage for all roles, mutations, filters, and failure cases.
2. Verify MongoDB indexes, persistence, transactions, and startup against a live replica set.
3. Verify metrics scraping and alert thresholds in the deployment monitoring system.

## Important Files
- `docs/API_CONTRACT.md` — Frontend-compatible API endpoints & payloads
- `docs/DATABASE.md` — Collections, fields, indexes
- `docs/BUSINESS_RULES.md` — Server-enforced domain rules
- `frontend/lib/api.ts` — Frontend HTTP client (source of truth for SPA expectations)
- `frontend/types/batchsafe.ts` — Shared TypeScript domain contracts
