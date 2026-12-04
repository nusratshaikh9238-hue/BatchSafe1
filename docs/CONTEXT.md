# CONTEXT

## Project Name
BatchSafe — Product Batch Safety & Expiry Intelligence Platform

## Project Purpose
Help small and medium grocery retailers and pharmacies (initial context: India) manage inventory at the individual batch level, monitor expiry exposure, enforce recall quarantine, record wastage, and recommend eligible stock using explainable FEFO (First-Expiry-First-Out).

## Target Users
- **Admin / Owner**: Workspace setup, settings, alert windows, user/role management, full operational & audit visibility.
- **Manager**: Products, suppliers, batches, stock movements/adjustments, recalls, wastage, reports, audit read access.
- **Staff**: Permitted receiving, stock issue, wastage recording, viewing FEFO & batch status.
- **Auditor (optional/P1)**: Read-only access to inventory, recalls, wastage, reports, and audit history.

## Core Modules
- Authentication & Workspace Isolation (`auth`, `workspace`, `users`)
- Product & Supplier Catalogue (`products`, `suppliers`)
- Batch Registry & Stock Movements (`batches`, `movements`)
- Expiry Monitoring & Explainable FEFO (`expiry`, `fefo`)
- Recall & Quarantine Management (`recalls`)
- Wastage & Disposal Recording (`wastage`)
- In-App Notifications & Scheduled Expiry Worker (`notifications`, `jobs`)
- Operational Dashboard, Reports & CSV Export (`reports`, `dashboard`)
- Immutable-to-Users Audit History (`audit`)

## Technology Stack
- **Frontend**: React 19 + TypeScript + Tailwind CSS (Vite)
- **Backend**: Node.js 24 + Express 4 + TypeScript (`tsx`)
- **Database**: MongoDB (target per PRD/Architecture) with repository abstraction and atomic JSON-store fallback (`data/batchsafe-db.json`) in development. Production auto mode requires a successful MongoDB connection.

## Backend Architecture
- `server.ts` is the process entry point; `backend/app.ts` creates the Express app and wires the active API.
- Active request flow is `Route -> Middleware -> Controller -> Service -> DataStore -> JSON or MongoDB adapter`.
- Authentication, reads, writes, reports, audit, and expiry scanning use the repository-backed `DataStore` modules under `backend/`.
- `/api/v1/*` is normalized to the frontend-compatible `/api/*` routes.

## Database
- Shared database / shared collections scoped by `workspaceId`.
- Collections: `workspaces`, `users`, `memberships`, `sessions`, `products`, `suppliers`, `batches`, `stockMovements`, `recalls`, `wastageRecords`, `notifications`, `auditEvents`.

## Authentication & Authorization Strategy
- Server-managed session tokens signed with HMAC-SHA256 (`SESSION_SECRET`) and backed by `sessions` collection (revoked on logout/suspension).
- Supports both `Authorization: Bearer <token>` (used by existing SPA) and `HttpOnly`, `SameSite=Lax` cookie (`batchsafe_session`).
- Passwords hashed with `crypto.scryptSync` + per-user 16-byte random salt + `crypto.timingSafeEqual`.
- Server-side RBAC + workspace membership check on every protected request.

## Important Constraints
- Single-workspace operational context per authenticated session; strict `workspaceId` tenant isolation.
- No SQL/relational DB dependencies.
- No external paid APIs, email/SMS providers, barcode, OCR, or official recall feeds in MVP.
- Frontend compatibility: preserve `/api/*` endpoints and `{ error }` JSON error field alongside structured `{ success, message, code, errors }`.

## Current Status & Phase
- **Phase**: Backend modularization, hardening, and verification.
- **Status**: Modular runtime cutover, critical API integration coverage, repository-backed filtering/pagination, and compound transaction code are implemented. MongoDB adapter and transaction behavior still require live replica-set verification.
