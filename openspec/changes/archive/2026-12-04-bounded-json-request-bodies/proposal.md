# Proposal

## Why

Generate, registration and login currently buffer arbitrary JSON bodies before validation. Unauthenticated auth routes make this a resource-exhaustion risk, while maps already owns the only bounded streaming reader.

## What Changes

- Extract one strict UTF-8 streaming reader with caller-selected byte limits and route-specific invalid-input compatibility.
- Use 16 KiB for generate/register/login and preserve maps' 1 MiB behavior and response semantics.
- Return 413 `too-large` before provider/account/map side effects on declared or actual overflow.
- Publish the new 413 responses, one smoke case, TECH limits and a patch changeset.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-auth`: registration and login reject declared or streamed bodies over 16 KiB before account/session work.
- `ai-generate-api`: authenticated generation rejects declared or streamed bodies over 16 KiB before provider resolution/work.

## Impact

New shared `src/app/server/request-body.ts` and paired test; maps PUT, generate, register/login and their tests; OpenAPI and byte snapshot; smoke; TECH §8; patch changeset. No dependencies or schema changes.

## Fixture triage

Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (override: shared public route/body reader and unauthenticated resource limit)
Blast radius: incorrect byte accounting or route migration can bypass limits, misdecode credentials/topics, change existing 400/415 semantics, or invoke provider/database work before rejection
Selected risk packs: Public API / shared body reader; Resource limits / large input; Auth / permissions / secrets; Error handling / partial outputs; Legacy compatibility / examples / docs
Evidence floor: vertical public-interface RED→GREEN cycles cover declared and chunked overflow for generate/register/login with zero provider/database work, exact-limit and strict-UTF8 boundaries, all existing maps 1 MiB tests, one implementation, OpenAPI/snapshot/TECH/changeset, real smoke 413, duplicate-code and touched-file/static gates
