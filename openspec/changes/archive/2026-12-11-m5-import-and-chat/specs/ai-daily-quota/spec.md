## REMOVED Requirements

### Requirement: Platform AI requests are limited per user per day

**Reason**: The owner removed the in-app daily quota (design D2); a new feature decision supersedes 0048.
**Migration**: Platform spend is bounded by a spending cap set on the platform key in the provider's console, a precondition of the first public deployment. `POST /api/ai/generate` and `POST /api/ai/grow` no longer answer 429 `quota-exceeded`.

### Requirement: Only admitted platform requests are counted

**Reason**: No request is counted once the quota is removed (design D2).
**Migration**: Admission keeps its other checks in order: 415, 401, 413, 400, then provider resolution (503), with no counting step after them.

### Requirement: A ledger failure does not block AI

**Reason**: The ledger is deleted with the quota (design D2).
**Migration**: None; admission no longer touches a ledger, so there is no ledger failure to tolerate.

### Requirement: Counting is atomic per user

**Reason**: No request is counted once the quota is removed (design D2).
**Migration**: None; concurrent requests from one user are each admitted on the remaining checks.

### Requirement: The day follows Asia/Shanghai

**Reason**: There is no daily count left to reset (design D2).
**Migration**: None.

### Requirement: The limit comes from server environment

**Reason**: `AI_DAILY_QUOTA` is deleted from `src/shared/env.ts`, `.env.example` and every script and workflow (design D2).
**Migration**: Remove `AI_DAILY_QUOTA` from local `.env` files; the server no longer reads it.

### Requirement: Usage is stored per user, day and mode under RLS

**Reason**: Migration `0004` drops the `ai_usage` table (design D2).
**Migration**: Run the migrations on each local database; after `0004` the `ai_usage` table is absent. Restoring the table needs a new migration that re-creates it; reverting `0004` alone does not, because `0003` stays recorded in `schema_migrations`.
