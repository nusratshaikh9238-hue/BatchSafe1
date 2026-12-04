# REQUIREMENTS

Derived from `public/assets/aistudio/BatchSafe_Original_PRD_MERN_Stack_d5e398fb.pdf` (v1.0).

## Functional Requirements

| ID | Description | Source | Priority | Backend Impact | Status |
| --- | --- | --- | --- | --- | --- |
| REQ-001 | Register workspace + admin user or provision workspace user with unique login identity | FR-AUTH-01 | P0 | `POST /api/auth/register`, `POST /api/workspace/users`, User & Membership models | Implemented (hardening) |
| REQ-002 | Authenticate with valid credentials without leaking account existence on failure | FR-AUTH-02 | P0 | `POST /api/auth/login`, scrypt verification, rate limit | Implemented (hardening) |
| REQ-003 | Logout and invalidate active session | FR-AUTH-03 | P0 | `POST /api/auth/logout`, Session revocation | Implemented (hardening) |
| REQ-004 | Enforce strict workspace-level data isolation across all queries/mutations | FR-AUTH-04, NFR-PRIV-02 | P0 | Auth middleware + tenant-scoped repository queries | Implemented (hardening) |
| REQ-005 | Enforce role assignment & permissions (Admin, Manager, Staff, Auditor) | FR-AUTH-05 | P0 | RBAC middleware & role validation | Implemented (hardening) |
| REQ-006 | Support user activation/suspension with session revocation | FR-AUTH-06 | P1 | `PATCH /api/workspace/users/:id/status` | Implemented (hardening) |
| REQ-007 | Store and update business workspace profile & configurable expiry alert window (1-180d) | FR-ORG-01, FR-ORG-02 | P0 | `PATCH /api/workspace/settings`, Workspace model | Implemented (hardening) |
| REQ-008 | Expose workspace timezone for date-only expiry operations | FR-ORG-03 | P1 | Workspace `timezone` + `getBusinessDate` | Implemented |
| REQ-009 | Create, view, update, search/filter products; block deletion if batches exist (support archive) | FR-PROD-01..04 | P0 | `/api/products` CRUD + search/filter + archive | Implemented; create/list, duplicate handling, status-preserving partial update, archive, and linked-batch deletion guard covered |
| REQ-010 | Create, update, search/filter suppliers; link optional supplier to batches | FR-SUP-01..03 | P0/P1 | `/api/suppliers` CRUD + search/filter | Implemented; create/update/filter integration coverage present |
| REQ-011 | Create distinct batches per product with required dates/qty, optional mfgDate/unitCost, duplicate check, audit-logged corrections, safe archival | FR-BATCH-01..07 | P0/P1 | `/api/batches` create/list/detail/correct/archive | Implemented; create, duplicate check, invalid/valid correction, stock depletion, archive, and history retention covered |
| REQ-012 | Record stock movements (`receipt`, `issue`, `adjustment`, `wastage`), prevent negative qty, require adjustment reason, block ineligible issues, idempotency & optimistic concurrency | FR-STOCK-01..06 | P0 | `/api/movements` + `version` check + `idempotencyKey` | Implemented; idempotency and negative-stock checks covered |
| REQ-013 | Compute expiry status (`safe`, `expiring_soon`, `expires_today`, `expired`, `incomplete_data`) in business timezone and refresh on date/data changes | FR-EXP-01..05 | P0 | Expiry domain service + `/api/expiry` + scheduled worker | Implemented on active DataStore runtime; worker unit coverage present |
| REQ-014 | Recommend FEFO-eligible batches ordered by earliest expiry (tie-break: receivedDate, createdAt) with clear exclusion/priority reasons | FR-FEFO-01..04 | P0 | FEFO domain service + `/api/fefo` | Implemented; ordering/exclusion covered by unit and API tests |
| REQ-015 | Create user-entered recall notices, quarantine affected batches, preserve history even at zero qty, resolve/close recalls | FR-RECALL-01..06 | P0 | `/api/recalls` list/create/resolve | Implemented; quarantine lifecycle covered by API test |
| REQ-016 | Record wastage/disposal with reason, reduce batch qty + create movement, compute estimated loss only when unitCost present, filterable reporting | FR-WASTE-01..04 | P0/P1 | `/api/wastage` list/create | Implemented; valuation covered by API test |
| REQ-017 | Generate idempotent in-app notifications for expiry & recall events; support user-specific read state; no unapproved email/SMS | FR-NOTIF-01..04 | P0/P1 | `/api/notifications`, scheduled expiry worker | Implemented on active DataStore runtime; worker, read-all, and per-user state are covered |
| REQ-018 | Dashboard counts, operational report views, multi-criteria filtering/sorting, CSV export (Admin/Manager/Auditor) | FR-REPORT-01..04 | P0/P1 | `/api/dashboard/summary`, `/api/reports`, `/api/reports/export` | Implemented; report types, pagination totals, and CSV export covered |
| REQ-019 | Immutable-to-ordinary-users audit history for all sensitive actions, searchable/filterable by authorized roles | FR-AUDIT-01..04 | P0/P1 | Audit service + `/api/audit-events` | Implemented; role guard covered by API test |

## Assumptions (PRD Section 8.3 & Backend Defaults)
- **ASSUMPTION-01**: MongoDB is the target database. Local development uses atomic JSON persistence when no `MONGODB_URI` is configured; the MongoDB driver is included. Production automatic persistence requires a successful MongoDB connection.
- **ASSUMPTION-02**: First-run seeded workspace (`ws_freshbasket`) allows initial passcode claim via `POST /api/auth/login` when `BATCHSAFE_WORKSPACE_PASSCODE` is unset and seed passwords are empty (matching existing `LoginPage.tsx` behavior).
- **ASSUMPTION-03**: Expiry alert notification threshold triggers for `expired`, `expires_today`, `incomplete_data`, and `expiring_soon` within configured window (currently 7d urgent or workspace `expiryAlertWindowDays`).
