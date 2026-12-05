# Spec Delta

## ADDED Requirements

### Requirement: AI provider adapters are imported only from the composition layer

`pnpm boundaries` SHALL reject every import of `src/contexts/ai/infrastructure/providers/**` whose source is not the production composition file `src/app/server/ai-services.ts`, a test under the `src/app` composition root, or a file inside the providers directory itself. A violation SHALL report `ai-adapters-only-from-composition`. Tests outside `src/app` SHALL NOT be exempt by filename alone.

#### Scenario: Route handler imports an adapter

- **WHEN** a production file under `src/app/api/**` imports an AI provider adapter
- **THEN** `pnpm boundaries` fails and reports `ai-adapters-only-from-composition`

#### Scenario: Non-composition test imports an adapter

- **WHEN** a test under `src/components/` imports an AI provider adapter
- **THEN** `pnpm boundaries` fails and reports `ai-adapters-only-from-composition`

#### Scenario: Existing composition imports remain valid

- **WHEN** the production composition file, `src/app/server/ai-services.test.ts`, `src/app/api/ai/generate/route.test.ts` and provider-internal modules retain their current adapter imports
- **THEN** `pnpm boundaries` passes with no `ai-adapters-only-from-composition` violation
