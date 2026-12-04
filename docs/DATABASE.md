# DATABASE

## Persistence Architecture
- **Target**: MongoDB shared database / shared collections with `workspaceId` on all tenant-owned records.
- **Adapter**: Repository pattern (`backend/repositories/`) supporting MongoDB (`mongodb` driver when `MONGODB_URI` is set) and atomic JSON persistence (`data/batchsafe-db.json`) for zero-dependency local dev/testing.
- Compound mutations use `DataStore.transaction()`: MongoDB uses driver-managed sessions/transactions; JSON snapshots the database and atomically commits or restores it. MongoDB deployment must support multi-document transactions (replica set or sharded cluster). Live MongoDB verification is pending.
- MongoDB 5.0 or newer is required for the report summary aggregation expressions used by paginated inventory/expiry reports.

## Collections & Schemas

All collections have a unique logical `id` index except `sessions`, which uses unique `tokenId`. Mongo-only normalization fields (`emailNormalized`, `nameNormalized`, `skuNormalized`, and `batchNumberNormalized`) support case-insensitive uniqueness and are removed from API responses.

MongoDB also stores operational `rateLimits` counters keyed by a hash of the limiter name and client IP. They use a unique key index and TTL index on `resetAt`; this collection is not part of tenant business data.

### Platform / Identity Collections
1. **`workspaces`**
   - `id` (string, PK), `name` (string), `location` (string), `timezone` (string), `expiryAlertWindowDays` (int 1..180), `status` (`active`|`archived`), `createdAt` (ISO UTC)
   - Mongo index: unique `{ id: 1 }`
2. **`users`**
   - `id` (string, PK), `name` (string), `email` (string, unique lowercase), `passwordHash` (scrypt hex), `salt` (hex), `status` (`Active`|`Suspended`), `createdAt` (ISO UTC)
   - Mongo index: unique `{ emailNormalized: 1 }`
3. **`memberships`**
   - `id` (string, PK), `workspaceId` (string), `userId` (string), `role` (`Admin`|`Manager`|`Staff`|`Auditor`), `isOwner` (boolean), `status` (`Active`|`Suspended`)
   - Index: unique `{ workspaceId: 1, userId: 1 }`
4. **`sessions`**
   - `tokenId` (string, PK), `userId` (string), `workspaceId` (string), `expiresAt` (ISO UTC), `revokedAt` (optional ISO UTC)
   - Index: `{ tokenId: 1 }`, `{ expiresAt: 1 }`

### Tenant-Scoped Collections (all carry `workspaceId`)
5. **`products`**
   - `id`, `workspaceId`, `name`, `sku`, `category`, `unit`, `description?`, `status` (`active`|`archived`), `createdAt`
   - Indexes: unique `{ id: 1 }`, `{ workspaceId: 1, name: 1 }`, `{ workspaceId: 1, createdAt: -1 }`, `{ workspaceId: 1, status: 1, createdAt: -1 }`, unique case-normalized `{ workspaceId: 1, nameNormalized: 1 }` and `{ workspaceId: 1, skuNormalized: 1 }`
6. **`suppliers`**
   - `id`, `workspaceId`, `name`, `categoryTag`, `contactName?`, `contactPhone?`, `status` (`active`|`archived`), `createdAt`
   - Indexes: `{ workspaceId: 1, name: 1 }`, `{ workspaceId: 1, createdAt: -1 }`, `{ workspaceId: 1, status: 1, createdAt: -1 }`
7. **`batches`**
   - `id`, `workspaceId`, `productId`, `supplierId?`, `batchNumber`, `quantity` (>=0), `initialQuantity` (>0), `unit`, `unitCost?`, `receivedDate` (YYYY-MM-DD), `mfgDate?` (YYYY-MM-DD), `expiryDate?` (YYYY-MM-DD), `recallIds` (`string[]`), `quarantined` (boolean), `status` (`active`|`depleted`|`archived`), `version` (int >= 1), `createdAt`
   - Indexes: unique `{ id: 1 }`, unique case-normalized `{ workspaceId: 1, productId: 1, batchNumberNormalized: 1 }`, `{ workspaceId: 1, productId: 1, createdAt: -1 }`, `{ workspaceId: 1, supplierId: 1, createdAt: -1 }`, `{ workspaceId: 1, expiryDate: 1, status: 1 }`
8. **`stockMovements`**
   - `id`, `workspaceId`, `batchId`, `productName`, `batchNumber`, `movementType` (`receipt`|`issue`|`adjustment`|`wastage`), `quantityDelta` (int), `resultingQuantity` (int >= 0), `reason`, `actorId`, `actorName`, `actorRole`, `idempotencyKey?`, `createdAt`
   - Indexes: unique `{ id: 1 }`, `{ workspaceId: 1, createdAt: -1 }`, `{ workspaceId: 1, batchId: 1, createdAt: -1 }`, unique partial `{ workspaceId: 1, idempotencyKey: 1 }` where `idempotencyKey` exists
9. **`recalls`**
   - `id`, `workspaceId`, `reference`, `noticeDate`, `description`, `affectedBatchIds` (`string[]`), `status` (`Active`|`Resolved`), `resolutionNote?`, `closedByName?`, `closedAt?`, `createdById`, `createdByName`, `createdAt`
   - Index: `{ workspaceId: 1, status: 1, createdAt: -1 }`
10. **`wastageRecords`**
    - `id`, `workspaceId`, `batchId`, `productName`, `batchNumber`, `unit`, `quantity`, `reason` (`Expired`|`Damaged / Spoiled`|`Recall Disposal`), `date` (YYYY-MM-DD), `estimatedLoss?`, `unitCostAvailable` (boolean), `actorId`, `actorName`, `movementId`, `createdAt`
   - Indexes: `{ workspaceId: 1, date: -1 }`, `{ workspaceId: 1, createdAt: -1 }`
11. **`notifications`**
    - `id`, `workspaceId`, `dedupeKey`, `type` (`recall`|`expired`|`expiring_soon`|`incomplete_data`), `sourceType` (`user_entered`|`system_generated`), `title`, `detail`, `batchId?`, `recallId?`, `actionRoute`, `actionLabel`, `readByUserIds` (`string[]`), `createdAt`
   - Indexes: unique `{ workspaceId: 1, dedupeKey: 1 }`, `{ workspaceId: 1, createdAt: -1 }`
12. **`auditEvents`**
    - `id`, `workspaceId`, `actorId`, `actorName`, `actorRole`, `action`, `affectedEntity`, `beforeAfter`, `reason?`, `outcome` (`success`|`rejected`), `correlationRef?`, `createdAt`
    - Index: `{ workspaceId: 1, createdAt: -1 }`
    - **Immutability**: No update or delete endpoints or repository mutation methods exposed for ordinary users.

## Soft Deletion & History Strategy
- Products with linked batches cannot be deleted (`409`); use `status: 'archived'`.
- Batches are never hard-deleted; depleted batches keep `status: 'depleted'`, and archived batches keep `status: 'archived'` while preserving movements, recalls, and audit trails.
