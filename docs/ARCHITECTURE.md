# ARCHITECTURE

## Target System
Multi-tenant modular monolith: React SPA + Node/Express API + MongoDB shared collections scoped by `workspaceId`, with a periodic expiry worker.

## Current Runtime
- `server.ts` exports the Express app factory and starts the server when run directly.
- Security, request logging, error handling, rate limiting, and API version aliasing are active middleware.
- Read APIs are registered in `backend/routes/query.routes.ts` and handled by `backend/controllers/query.controller.ts`.
- Authentication, reads, and writes are mapped through `backend/routes/`, `backend/controllers/`, `backend/services/`, and `DataStore` repositories.
- Runtime persistence follows `PERSISTENCE_MODE`: JSON in local development by default, MongoDB when configured.
- Production automatic persistence requires MongoDB to connect; startup fails closed rather than switching persistence unexpectedly.
- Compound writes use DataStore transactions. MongoDB requires a replica set or sharded deployment; live connection/transaction verification remains outstanding.

## Active Request Flow
```text
React SPA
  -> Express bootstrap (`server.ts`)
  -> Security / request logging / JSON parsing / rate limits
  -> Versioned API router -> authentication/RBAC -> controllers -> services -> DataStore repository
  -> Workspace-scoped JSON (`data/batchsafe-db.json`) or MongoDB persistence
```

## Intended Modular Flow
```text
Route -> Middleware -> Controller -> Service -> Repository -> MongoDB or JSON adapter
```

## Expiry Processing
Expiry notifications are scanned during startup and workspace bootstrap. Direct server startup also runs a configurable non-overlapping worker; app-factory tests do not start it.

## Relevant Modules
- `backend/config/`: environment configuration, logging and DataStore initialization.
- `backend/models/`: shared domain types, collections and index specifications.
- `backend/repositories/`: DataStore interface and JSON/Mongo implementations.
- `backend/services/`: auth, workspace, inventory, safety, expiry, audit and movement services.
- `backend/routes/query.routes.ts`, `backend/controllers/query.controller.ts`: active authenticated read APIs.
- `backend/middlewares/`, `backend/validators/`, `backend/utils/`: shared security, validation and error tools.
