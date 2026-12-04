# VALIDATION

All external inputs (`body`, `params`, `query`) are validated server-side via `backend/validators/` before reaching services.

## Common Rules
- Strings trimmed and bounded in length (`name <= 140`, `email <= 160`, `reason <= 200`, `description/resolutionNote <= 300`).
- Dates validated as strict ISO date-only `YYYY-MM-DD` (calendar-valid, e.g., rejects `2026-02-30`).
- Quantities for batch receipt, stock movement, and wastage must be positive finite integers (`Number.isInteger(q) && q > 0`).
- `unitCost` (optional): finite number `>= 0`.
- `expiryAlertWindowDays`: finite integer in `[1, 180]`.
- `role`: enum `['Admin', 'Manager', 'Staff', 'Auditor']`.
- `wastage.reason`: enum `['Expired', 'Damaged / Spoiled', 'Recall Disposal']`.
- `movementType`: enum `['receipt', 'issue', 'adjustment']`.
- `direction`: enum `['increase', 'decrease']`.
- Cross-field rules:
  - `mfgDate <= expiryDate` when both provided.
  - `movementType === 'adjustment'` requires non-empty `reason`.
  - `POST /api/batches/:id/archive` and `PATCH /api/batches/:id` require non-empty `reason`.
  - `POST /api/recalls` requires `reference`, valid `noticeDate`, and `affectedBatchIds.length >= 1`.
  - `POST /api/recalls/:id/resolve` requires non-empty `resolutionNote`.
