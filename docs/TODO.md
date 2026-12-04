# TODO

## Backend
- [x] Password hashing, signed revocable sessions, workspace membership checks and role guards in the running API.
- [x] Product, supplier, batch, movement, recall, wastage, notifications, audit and CSV operations used by the SPA.
- [x] JSON persistence with atomic file replacement for local operation.
- [x] Type-check the existing server and frontend.
- [x] Apply shared security headers, request logging, central error responses, JSON API 404 responses, and configurable write limits to the active server.
- [x] Validate caller-provided request IDs before reflecting them in response headers or logs.
- [x] Use validated `SESSION_SECRET`, support configurable trusted proxy hops and select JSON persistence using `BATCHSAFE_DB_FILE`.
- [x] Route `/api/v1/*` requests through the compatible `/api/*` handlers.
- [x] Issue and clear `HttpOnly`, `SameSite=Lax` session cookies while preserving Bearer-token SPA support; authenticate/revoke cookie sessions.
- [x] Honor `RATE_LIMIT_AUTH_MAX` for login requests.
- [x] Add tenant-scoped read APIs for dashboard, products, suppliers, batches, expiry/FEFO, movements, recalls, wastage, notifications, audit, and reports.
- [x] Add readiness endpoint, batch detail/archive operations, and reject invalid report/filter enum values.
- [x] Export an Express app factory and add API integration coverage for authentication, tenant isolation, RBAC, malformed JSON, stock idempotency, recall/FEFO, and wastage valuation.
- [x] Add baseline unit tests for date rules, validation and password hashing.
- [x] Add an overlap-safe configurable expiry worker with graceful shutdown and startup scan retained.
- [x] Test worker overlap prevention, stop behavior, and disabled mode.
- [x] Migrate auth, writes, reads, reports, and the expiry worker to the repository-backed `DataStore` as one coherent runtime cutover.
- [x] Cover workspace settings, supplier create/partial update, inventory reports/CSV export, audit logging, Auditor read-only permissions, and Auditor export in API integration tests.
- [x] Cover Staff allowed/denied actions, suspension session revocation, product duplicate and partial update behavior, batch date correction, depletion/archive, and history-preserving product delete protection.
- [x] Verify concurrent issue requests cannot overdraw stock and concurrent idempotent retries apply a movement once.
- [x] Add bounded optional pagination to inventory, expiry, movement, recall, wastage, notification, audit, and report API responses while preserving the default frontend shape.
- [x] Use atomic shared MongoDB rate-limit counters with TTL cleanup; retain per-process counters for local JSON mode.
- [x] Exercise configured authentication and write rate limits through the HTTP middleware.
- [x] Add transactional handling for compound inventory, recall, workspace/user, catalog, and expiry-notification mutations in JSON and Mongo adapters.
- [x] Prevent corrupt JSON database files from being silently replaced with seed data; production auto mode fails closed instead of silently switching to JSON.
- [x] Await active HTTP requests and the expiry worker before closing persistence on graceful shutdown.
- [x] Cover critical API read/write flows for Admin, Manager, Staff, and Auditor; documented list filters, pagination, validation, authorization, and high-risk failure cases have integration coverage.
- [x] Push filters, pagination, and full-result summaries for every list and report endpoint into DataStore queries/aggregates.
- [ ] Verify MongoDB persistence and transactions against a live replica set; the Node.js driver is installed but no MongoDB URI/server is available in this workspace.
- [x] Add a protected Prometheus metrics endpoint for per-instance HTTP request counts/durations, process uptime/memory, and DataStore availability.

## Known external dependencies
- [!] Production MongoDB operation requires `MONGODB_URI`; none is configured in this workspace. Mongo adapter and transaction behavior have not been validated against a live instance. Multi-document transactions require a replica set or sharded deployment.
- [!] The JSON adapter commits transactions by atomic file replacement but remains process-local and does not support multi-instance concurrency.
- [!] JSON-mode rate limiting is per process; MongoDB mode shares counters across instances. Scrape each instance separately and restrict metrics access to a private monitoring network.
