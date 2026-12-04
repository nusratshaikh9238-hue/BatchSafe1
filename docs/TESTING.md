# TESTING

## Framework & Strategy
- Uses Node.js 24 built-in test runner (`node --test`) with TypeScript support (`tsx --test` or Node native type-stripping) and an isolated temporary JSON DB file per test suite so `data/batchsafe-db.json` is never polluted.
- Script: `npm test` (runs unit tests and ephemeral-server API integration tests)

## Priority Test Coverage
1. **Unit / Domain Tests (`tests/unit/`)**:
   - Expiry date boundary rules (`expired`, `expires_today`, `expiring_soon`, `safe`, `incomplete_data`).
   - FEFO ranking determinism (earliest expiry -> receivedDate -> createdAt) and exclusion of expired/recalled/quarantined/zero-stock/archived batches.
   - Wastage valuation (`unitCost` present vs absent).
   - Current coverage: timezone date boundaries, all expiry classifications, invalid date rejection, batch manufacturing/expiry validation, scrypt hash verification, FEFO ordering and exclusion, and tenant-scoped query selection.
   - Expiry worker coverage: no overlapping scans, awaits in-flight work during stop, and honors a disabled interval.
   - Persistence coverage: JSON transactions roll back, hide uncommitted writes, and refuse to overwrite corrupt data; production auto mode requires MongoDB configuration.
2. **API Integration & Security Tests (`tests/integration/`)**:
   - Current coverage: registration/login/logout, unauthenticated access denial, workspace isolation, Manager/Staff/Auditor permission checks and suspension revocation, malformed JSON response, invalid query/report filters, configured HTTP rate limits, sequential and concurrent movement idempotency/version conflicts, negative-stock rejection, recall quarantine/resolve, FEFO eligibility, wastage valuation and filtering, workspace settings, supplier partial update, product duplicate/update/archive rules, batch correction/archive, documented list filters, bounded pagination and blank-parameter validation, notification read state, CSV generation, paged reports with full-result totals, and audit logging.
   - **Authentication**: Register workspace, login success, invalid login generic error, logout invalidates token, suspended user blocked.
   - **Tenant Isolation**: Workspace A user cannot read, update, delete, adjust, recall, or export Workspace B records.
   - **RBAC**: Staff blocked from adjustments, batch date corrections, recall creation/closure, workspace settings, user management, CSV export, audit log; Auditor blocked from all mutations; Manager blocked from workspace settings/user management.
   - **Stock Integrity & Concurrency**: Negative stock rejected (`400`); adjustment without reason rejected (`400`); recalled/expired/incomplete batch issue blocked (`400`); idempotency key deduplicates retries; stale `expectedVersion` rejected with `409 Conflict`.
   - **Recall & Audit**: Recall quarantines batch and excludes from FEFO; closing recall un-quarantines only when no other active recall exists; zero-qty recall history preserved; audit events created for sensitive actions and protected from tampering.
   - **Background Expiry Worker**: Periodic scan creates alerts idempotently without duplicates.
