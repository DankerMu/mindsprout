# module-boundaries Specification

## Purpose

Import rules between layers and contexts enforced by `pnpm boundaries` (`.dependency-cruiser.cjs`), mirrored in `constraints.yaml` `module_boundaries`.

## Requirements

### Requirement: Framework packages are banned from domain and application

`pnpm boundaries` SHALL fail when a file under `src/contexts/<ctx>/domain/` or `src/contexts/<ctx>/application/` imports `next`, `react`, `react-dom`, `drizzle-orm`, `postgres` or `@supabase/*`, and SHALL report the rule `no-framework-in-domain-or-application`. This holds in both pnpm layouts (hoisted and isolated).

#### Scenario: React in application

- **WHEN** a file under `src/contexts/map/application/` imports `react`
- **THEN** `pnpm boundaries` fails with `no-framework-in-domain-or-application`

#### Scenario: Postgres in application

- **WHEN** a file under `src/contexts/map/application/` imports `postgres`
- **THEN** `pnpm boundaries` fails with `no-framework-in-domain-or-application`

#### Scenario: React in domain

- **WHEN** a file under `src/contexts/map/domain/` imports `react`
- **THEN** `pnpm boundaries` reports both `domain-is-pure` and `no-framework-in-domain-or-application`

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
