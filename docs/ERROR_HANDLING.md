# ERROR HANDLING

## Centralized Error Architecture
- Custom `AppError` base class (`backend/utils/errors.ts`) with:
  - `statusCode` (HTTP status)
  - `code` (machine-readable string e.g. `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `BUSINESS_RULE_VIOLATION`, `RATE_LIMITED`, `INTERNAL_ERROR`)
  - `message` (safe user-facing message)
  - `errors` (optional field-level validation error array `[{ field, message }]`)
- Async route/controller wrapper (`asyncHandler`) forwards all thrown/rejected errors to `errorHandler` middleware.
- Unknown route under `/api/*` returns `404` JSON via `notFoundHandler`.

## Response Payload Format
```json
{
  "success": false,
  "error": "Validation failed",
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "errors": [
    { "field": "expiryDate", "message": "Valid expiry date (YYYY-MM-DD) is required." }
  ]
}
```
- Preserves top-level `error` string for `frontend/lib/api.ts` compatibility.
- Production responses never include `stack`, internal file paths, or raw DB errors.
- All `5xx` errors are logged via `logger.error` with request ID, route, actor/workspace context (sanitized).
