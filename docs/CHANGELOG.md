# CHANGELOG

## [2026-12-04]
### Added
- Created `/docs` persistent AI context system (`CONTEXT.md`, `REQUIREMENTS.md`, `ARCHITECTURE.md`, `API_CONTRACT.md`, `DATABASE.md`, `DECISIONS.md`, `BUSINESS_RULES.md`, `SECURITY.md`, `ERROR_HANDLING.md`, `VALIDATION.md`, `TESTING.md`, `DEPLOYMENT.md`, `TODO.md`, `MEMORY.md`).
- Planned modular monolith refactor from single-file `server.ts` into `backend/` layers.

### Fixed
- Updated `package.json` `esbuild` version constraint (`^0.28.0`) to resolve Vite 8 peer dependency conflict.
- Updated `server.ts` `PORT` binding to respect `process.env.PORT`.
# [2026-12-04]

Added:
- Complete local environment template and concise developer setup notes.
- Baseline Node test runner and unit coverage for date rules, validation and password hashing.

Changed:
- Corrected backend status and TODOs to distinguish the running API from modular files not yet wired into it.
- Applied shared security, request logging, API error/404 handling and configurable write rate limiting to the running server.
- Made active session signing use validated configuration and aligned legacy JSON persistence with `BATCHSAFE_DB_FILE`.
- Enabled `/api/v1/*` as a compatibility alias for the live `/api/*` handlers.
- Made `RATE_LIMIT_AUTH_MAX` effective and clarified the current unit-test coverage in the README.
- Added authenticated, tenant-scoped read routes for dashboard, inventory, FEFO, reports, notifications, and audit; added database readiness and batch archival checks.
- Added an app factory and integration tests against an ephemeral HTTP server with isolated JSON persistence.
- Validated inbound request IDs before returning them in response headers.
- Corrected the MongoDB idempotency index to omit records without idempotency keys, preserving ordinary stock movements.
- Added cookie-based session authentication/logout with Bearer-token compatibility and integration coverage.
- Prevented unknown startup, database-fallback, and request errors from logging raw messages that could contain connection details.
- Added the MongoDB Node.js driver, DataStore transactions for compound mutations, normalized unique keys and migration, and production fail-closed persistence selection.
- Made JSON transactions isolated and rollback-safe, refuse to replace corrupt database files, and added a graceful shutdown barrier for active requests and worker scans.
- Expanded integration and persistence coverage to 17 passing tests; added supplier partial updates and role/suspension checks.
- Verified concurrent stock retries and stale-version conflicts; API/unit suite now has 19 passing tests.
- Added bounded optional pagination for list and report APIs with unchanged default response shapes; expanded the passing suite to 20 tests.
- Added MongoDB-backed shared rate limiting with automatic TTL cleanup; JSON-mode rate limiting remains process-local. Type-check and all 22 tests pass.
- Made shared MongoDB rate-limit counters recover from concurrent first-request upsert races; type-check, all 22 tests, and production build pass.
- Added integration coverage for documented list filters, invalid query values, wastage/audit filters, and notification read-state; all 23 tests pass.
- Moved product and supplier filter/count/page execution into DataStore repositories and added workspace/status pagination indexes.
- Extended repository filtering and pagination to stock movements and recalls.
- Added repository-side filtering and pagination for audit and notifications while preserving full-result unread counts.
- Tightened pagination validation for explicitly empty values and added Manager permission coverage.
- Moved wastage filtering and pagination into DataStore repositories while retaining full-filter totals and partial-cost flags.
- Moved batch and expiry filters, counts, sorting, and page retrieval into DataStore repositories while preserving FEFO rank across sibling lots.
- Added an optional Bearer-token protected Prometheus metrics endpoint for per-instance request, process, and DataStore health signals.
- Moved recall, wastage, and movement report pages and totals into repository queries.
- Added Mongo report aggregation for inventory/expiry unit and FEFO-eligibility totals while returning only the requested page.
- Completed documented critical role/filter/report integration coverage and aligned requirement statuses with the tests.

Fixed:
- Exported the existing `WastageReason` type through the model module so TypeScript checks pass.

Breaking changes:
- None.
