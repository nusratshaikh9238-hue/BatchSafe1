# BUSINESS RULES

Enforced server-side inside `backend/services/` (never rely on frontend UI checks alone).

- **BR-001 (Workspace Isolation)**: Every business record carries `workspaceId`. Every protected operation resolves `workspaceId` from the authenticated session + active membership, never from client body/query.
- **BR-002 (Role Permissions)**:
  - `Admin`: Full workspace settings, user provisioning/role/status management, products, suppliers, batches, movements, recalls, wastage, reports, CSV export, audit read.
  - `Manager`: Products, suppliers, batches (create/correct/archive), all stock movements (including adjustments), recalls (create/resolve), wastage, reports, CSV export, audit read. No user/workspace admin.
  - `Staff`: Read products/suppliers/batches/FEFO/recalls; receive batches; record `receipt` and `issue` stock movements; record `wastage`. Cannot adjust stock, edit batch dates, create/close recalls, view full audit log, or export CSV.
  - `Auditor`: Strictly read-only access to inventory, recalls, wastage, reports, CSV export, and audit history. No mutations.
- **BR-003 (Batch Uniqueness)**: `batchNumber` (case-insensitive) is unique per `(workspaceId, productId)`. Additional stock for an existing lot must be recorded via `receipt` movement.
- **BR-004 (Date Integrity & Timezone)**: `expiryDate`, `mfgDate`, `receivedDate` are date-only `YYYY-MM-DD` evaluated against the workspace timezone (`Asia/Kolkata` -> IST, fallback UTC). Missing/invalid `expiryDate` yields `incomplete_data` and excludes the batch from FEFO. `mfgDate` is optional and never fabricated; if present, `mfgDate <= expiryDate`.
- **BR-005 (Expiry Classification)**:
  - `daysRemaining < 0` -> `expired`
  - `daysRemaining === 0` -> `expires_today`
  - `1 <= daysRemaining <= workspace.expiryAlertWindowDays` -> `expiring_soon`
  - `daysRemaining > workspace.expiryAlertWindowDays` -> `safe`
- **BR-006 (Recall Precedence & FEFO Eligibility)**:
  - A batch is ineligible for FEFO and blocked from normal `issue` (`400`) if: `status === 'archived'`, `quantity <= 0`, `quarantined === true`, linked to any `Active` recall, `expiryStatus === 'expired'`, or `expiryStatus === 'incomplete_data'`.
  - Eligible batches per product are ranked deterministically by `(expiryDate ASC, receivedDate ASC, createdAt ASC)`.
  - FEFO never auto-issues stock.
- **BR-007 (Recall Lifecycle)**: Creating a recall marks all affected batches `quarantined: true` and creates user-entered notifications (`sourceType: 'user_entered'`). Closing a recall requires `resolutionNote` and un-quarantines a batch only if no other `Active` recall references it. Zero-quantity/disposed batches retain recall history without restoring stock.
- **BR-008 (Stock Integrity & Concurrency)**:
  - No movement or wastage may reduce `batch.quantity` below `0`.
  - Manual `adjustment` requires a non-empty `reason`.
  - `POST /api/movements` and `POST /api/wastage` honor `idempotencyKey` scoped to `workspaceId`.
  - `POST /api/movements` checks `expectedVersion` when supplied and rejects stale updates with `409 Conflict`.
  - When `quantity` reaches `0`, `batch.status` becomes `'depleted'`; if increased above `0`, `'active'`.
- **BR-009 (Wastage Valuation)**: `estimatedLoss = Math.round(unitCost * quantity)` only when `batch.unitCost` is present (`unitCostAvailable: true`). Never fabricate cost.
- **BR-010 (Product & Batch Preservation)**: Products with linked batches cannot be deleted (`409`); use `archived`. Audit events are append-only and cannot be modified or deleted by any user endpoint.
- **BR-011 (Notifications Distinction)**: System expiry alerts (`sourceType: 'system_generated'`) are strictly distinct from recall alerts (`sourceType: 'user_entered'`). Alerts are deduplicated by `dedupeKey`. No email/SMS is sent in MVP.
