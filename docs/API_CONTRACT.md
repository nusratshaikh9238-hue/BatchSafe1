# API CONTRACT

Base prefixes: `/api` (primary, used by `frontend/lib/api.ts`) and `/api/v1` (versioned alias).

## Standard Error Format
```json
{
  "success": false,
  "error": "Human-readable error message",
  "message": "Human-readable error message",
  "code": "ERROR_CODE",
  "errors": []
}
```
Note: `error` is preserved for existing frontend compatibility (`frontend/lib/api.ts`), alongside `success`, `message`, `code`, and `errors`.

## Pagination
- Products, suppliers, batches, expiry, movements, recalls, wastage, notifications, audit, and `GET /api/reports` accept optional `limit` (1..200) and `offset` (0..1,000,000). Supplying either enables pagination; omitted values default to `limit=100` and `offset=0`.
- Paginated responses keep their existing array field and include `pagination: { limit, offset, total }`. Omitting both parameters preserves the existing response shape.
- An explicitly supplied empty `limit` or `offset` is invalid and returns `400`.
- Wastage totals and notification unread counts remain for the full filtered result set. FEFO recommendations and CSV exports return their complete result sets.
- Product, supplier, movement, recall, audit, notification, wastage, batch, expiry, and report filters/counts/order/page slices execute through DataStore queries; MongoDB returns only the requested page. FEFO rank is calculated using all sibling batches for products represented on the page. Notification unread counts and wastage/report totals cover the full filtered result.

## Health
- `GET /api/health` (Public) -> `200 { status: "ok", service: "BatchSafe API", persistence: "json" }`
- `GET /api/health/ready` (Public) -> `200 { status: "ready", dbConnected: true, persistence: "json" }` or `503`

## Authentication
- `GET /api/auth/status` (Public) -> `200 { needsWorkspaceClaim: boolean }`
- `POST /api/auth/login` (Public, rate-limited) -> Body `{ email, password }` -> `200 { token }` + sets `HttpOnly` cookie `batchsafe_session`. Errors: `400`, `401`, `403` (suspended), `429`.
- `POST /api/auth/register` (Public, rate-limited) -> Body `{ businessName, adminName, email, password, expiryAlertWindowDays }` -> `201 { token }` + sets cookie. Errors: `400`, `409` (email exists).
- `POST /api/auth/logout` (Auth) -> `200 { ok: true }` + revokes session + clears cookie.

## Workspace & Users
- `GET /api/workspace/bootstrap` (Auth: all roles) -> `200 WorkspaceBootstrap` (`users` only for Admin; `auditEvents` empty for Staff).
- `GET /api/dashboard/summary` (Auth: all roles) -> `200 { summary }`.
- `PATCH /api/workspace/settings` (Auth: Admin) -> Body `{ name, location?, expiryAlertWindowDays }` -> `200 { workspace }`.
- `POST /api/workspace/users` (Auth: Admin) -> Body `{ name, email, role, password }` -> `201 { ok: true, userId }`.
- `PATCH /api/workspace/users/:id/status` (Auth: Admin) -> Body `{ status: "Active"|"Suspended" }` -> `200 { ok: true }`.
- `PATCH /api/workspace/users/:id/role` (Auth: Admin) -> Body `{ role }` -> `200 { ok: true }`.

## Products
- `GET /api/products` (Auth: all) -> Query `search?, category?, status?` -> `200 { products }`.
- `POST /api/products` (Auth: Admin, Manager) -> Body `{ name, category, sku?, unit?, description? }` -> `201 { product }`.
- `PATCH /api/products/:id` (Auth: Admin, Manager) -> Body `{ name?, category?, unit?, status? }` -> `200 { product }`.
- `DELETE /api/products/:id` (Auth: Admin, Manager) -> `200 { ok: true }` or `409` if linked batches exist.

## Suppliers
- `GET /api/suppliers` (Auth: all) -> Query `search?, categoryTag?, status?` -> `200 { suppliers }`.
- `POST /api/suppliers` (Auth: Admin, Manager) -> Body `{ name, categoryTag?, contactName?, contactPhone? }` -> `201 { supplier }`.
- `PATCH /api/suppliers/:id` (Auth: Admin, Manager) -> Body `{ name, categoryTag?, contactName?, contactPhone?, status? }` -> `200 { supplier }`.

## Batches, Expiry & FEFO
- `GET /api/batches` (Auth: all) -> Query `search?, productId?, supplierId?, status?, expiryStatus?` -> `200 { batches: EnrichedBatch[] }`.
- `GET /api/batches/:id` (Auth: all) -> `200 { batch: EnrichedBatch, movements, recalls }`.
- `POST /api/batches` (Auth: Admin, Manager, Staff) -> Body `{ productId, supplierId?, batchNumber, quantity, expiryDate, mfgDate?, receivedDate?, unitCost? }` -> `201 { batch }`.
- `PATCH /api/batches/:id` (Auth: Admin, Manager) -> Body `{ expiryDate?, mfgDate?, reason }` -> `200 { batch }`.
- `PATCH /api/batches/:id/archive` (Auth: Admin, Manager) -> Body `{ reason }` -> `200 { batch }`.
- `GET /api/expiry` (Auth: all) -> Query `status?, productId?, category?, sort?` -> `200 { businessDate, batches: EnrichedBatch[] }`.
- `GET /api/fefo` (Auth: all) -> Query `productId?` -> `200 { eligible: EnrichedBatch[], excluded: EnrichedBatch[] }`.

## Stock Movements
- `GET /api/movements` (Auth: all) -> Query `batchId?, movementType?, search?` -> `200 { movements }`.
- `POST /api/movements` (Auth: Admin, Manager; Staff for receipt/issue only) -> Body `{ batchId, movementType, quantity, direction?, reason?, idempotencyKey?, expectedVersion? }` -> `201 { movement, batch }` or `200 { movement, deduplicated: true }`. Errors: `400`, `403`, `404`, `409`.

## Recalls
- `GET /api/recalls` (Auth: all) -> Query `status?` -> `200 { recalls }`.
- `GET /api/recalls/:id` (Auth: all) -> `200 { recall, affectedBatches }`.
- `POST /api/recalls` (Auth: Admin, Manager) -> Body `{ reference, noticeDate, description?, affectedBatchIds }` -> `201 { recall }`.
- `POST /api/recalls/:id/resolve` (Auth: Admin, Manager) -> Body `{ resolutionNote }` -> `200 { recall }`.

## Wastage & Reports
- `GET /api/wastage` (Auth: all) -> Query `reason?, from?, to?, productId?` -> `200 { wastage, totals }`.
- `POST /api/wastage` (Auth: Admin, Manager, Staff) -> Body `{ batchId, quantity, reason, notes?, idempotencyKey? }` -> `201 { wastageRecord, batch }` or `200 { deduplicated: true }`.
- `GET /api/reports` (Auth: Admin, Manager, Auditor) -> Query `type=expiry|inventory|recalls|wastage|movements, from?, to?, category?, status?` -> `200 { reportType, generatedAt, totals, rows }`.
- `GET /api/reports/export` (Auth: Admin, Manager, Auditor) -> Query `type=expiry|inventory|recalls|wastage` -> `200 text/csv`.

## Notifications & Audit
- `GET /api/notifications` (Auth: all) -> `200 { notifications, unreadCount }`.
- `PATCH /api/notifications/:id/read` (Auth: all) -> `200 { ok: true }`.
- `POST /api/notifications/read-all` (Auth: all) -> `200 { ok: true }`.
- `GET /api/audit-events` (Auth: Admin, Manager, Auditor) -> Query `action?, actorId?, entity?, from?, to?` -> `200 { auditEvents }`.
