# CONTEXT.md

> Project identity, bounded contexts, and business invariants for this repository.
> `AGENTS.md` is the operating contract; `openspec/glossary.md` defines the domain vocabulary; this file defines the domain boundaries and invariants that agents must respect when applying both.

## Project Identity

AI 驱动的思维导图生成器 — 输入一句话，让想法自动生长成结构化导图。给"想法先行、结构后补"的人用：用户给一颗种子，AI 负责长枝叶，用户负责修剪。

- **Primary users / consumers**: 个人知识工作者（学习笔记、读书拆解、头脑风暴、方案提纲）
- **Business goal**: 以"节点级持续生长 + 流式呈现"区别于一次性生成的 AI 导图工具；支持 Claude、OpenAI 兼容接口与本地开源模型
- **Lifecycle**: 几年，正式产品（L4 constraints）

## Domain Language

Canonical terms and their prohibited aliases live in `openspec/glossary.md`. The AI entry-mode group is named **AiMode**, with its values defined there. Read the glossary before naming a domain concept; never define a term here.

## Bounded Contexts

| Context                           | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Key terms (defined in `openspec/glossary.md`) | Forbidden logic                                            | Integration boundary                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| map (`src/contexts/map/`)         | MindMap forest (primary root + floating roots), TreeOp reducer, undo grouping, layout model, `MapRepository` port and its browser adapter (M2: HTTP client over `/api/maps`), `ChatHistory` port and its browser adapter (M5: HTTP client over `/api/maps/{id}/chat`), `MapVersions` port (M6: implemented by account), `AiSource` port and its browser adapter (SSE client over `/api/ai/generate`, `/api/ai/grow`, `/api/ai/import` and `/api/ai/chat`) | MindMap, MindNode, TreeOp, ChatTurn           | provider calls, server/RLS persistence (account, M2), auth | consumes TreeOps from `/api/ai/generate`, `/api/ai/grow`, `/api/ai/import` and `/api/ai/chat`, and reply text from `/api/ai/chat`, over HTTP; hands read-only snapshots to export |
| ai (`src/contexts/ai/`)           | Provider port + adapters, prompt assembly, capability router                                                                                                                                                                                                                                                                                                                                                                                              | Provider, Grow, TreeOp (emits)                | tree mutation, UI state, key storage                       | emits TreeOps and reply text; receives a resolved provider configuration from the composition root                                                                                |
| account (`src/contexts/account/`) | identity (username + scrypt hash), server sessions, admin password reset, encrypted user-supplied provider credentials, map persistence under RLS (M2: implements map's `MapRepository` port), chat history persistence under RLS (M5: `chat_turns`), map version persistence under RLS (M6: `map_versions`)                                                                                                                                              | —                                             | AI calls, tree logic                                       | RLS `MapRepository` and `MapVersions`; `account-services` resolves provider settings and passes them to ai                                                                        |
| export (`src/contexts/export/`)   | Markdown, OPML and SVG serialisers, pure functions over its own read model: one tree of `{ id, title, note, color, children }` per root                                                                                                                                                                                                                                                                                                                   | MindMap (read)                                | mutation of any kind                                       | `acl/map.ts` is its one door to map: MindMap snapshot in, read model out; the export adapter in `src/components/` rasterises the PNG from the SVG                                 |

## Core Invariants

- A MindMap is a forest with exactly one primary root (`roots[0]`), which is never deleted or moved; floating roots carry a canvas position, other nodes never do (decision 0004).
- A MindMap's tree state (`roots`) is mutated only by applying a TreeOp through the map reducer; no code path writes tree state directly (decision 0003). Map metadata (`title`, `createdAt`, `updatedAt`) is set by the map application layer on save and rename, except that the server also sets `updatedAt` on a version restore; it is never touched by the reducer and is not an undo step.
- Every AI session is one undo unit: one undo restores the tree to its pre-session state.
- A Provider's output is validated against the TreeOp schema before it touches the tree; invalid output is rejected, never "repaired" silently.
- API keys (platform or user-supplied) exist in plaintext only in server memory for the duration of one request; never in the client bundle, logs, or database.
- Map reads and writes go through Postgres RLS as the signed-in user (`app.user_id` set inside each transaction); the application never accesses user data as a table owner or a `BYPASSRLS` role (decision 0023).
- Every page and API route requires a signed-in session, except the sign-in and registration pages, `/api/auth/*` and `/api/healthz`; each route handler verifies the session itself, the proxy only redirects.
- First-party deferred map operations carry a Session binding captured from the invoking account; the server rejects a present binding that differs from the authenticated exact username before map access. Same-account re-login preserves the binding, while cross-account queued writes fail closed (decision 0028).
- The server sends requests to any HTTP(S) base URL a user configures (decision 0044); SSRF protection is not built, so any signed-in user can make the server request any address the server can reach (decision 0060). When the platform key belongs to a metered provider, the provider-side spending cap on that key is a deployment precondition (decision 0053).
- User-selected endpoint responses are bounded before SDK buffering: each 2xx generation response is limited to 8 MiB, while non-2xx generation and connection-probe responses retain 64 KiB. Overflow cancels the source body and fails closed without platform fallback (decision 0046).
- Exports are pure: the same MindMap snapshot yields byte-identical Markdown/OPML output.

## Public Interfaces and Contracts

| Interface                      | Contract source                                                | Backward compatibility rule                                                                     | Test seam                                                 |
| ------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| HTTP API (`/api/*`)            | `schemas/openapi.yaml`                                         | additive changes only; a removed or renamed field is a versioned route                          | `tests/contract/openapi-snapshot.test.ts`, `smoke/*.hurl` |
| TreeOp protocol (7 ops)        | `src/contexts/map/domain/` (Zod schema, M1 change `m1-canvas`) | additive only; new op kinds need a decision record (0004 added `add_root`, `set_root_position`) | map domain unit tests                                     |
| Export formats (Markdown/OPML) | `src/contexts/export/`                                         | existing output stays byte-stable; changes are snapshot-reviewed                                | export snapshot tests                                     |

## Forbidden Logic & Irreversible Operations

Captured verbatim from grilling; agents must check this section before writing code that deletes data, mutates schemas, or crosses a listed boundary.

| Rule                                                                   | Scope                                  | Why                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 不得改弱门禁来让自己通过（调低阈值、加 eslint-disable、skip 测试都算） | all gates in `constraints.yaml`        | a gate relaxed to fit a change is the failure the control plane exists to prevent; needs its own decision record                                                                                                                                                                                                     |
| Tests and CI never call a real paid AI key                             | `tests/`, `e2e/`, `.github/workflows/` | billing incidents; use the mock provider or recorded fixtures; owner-opted local exceptions: `pnpm e2e:live` = one test + one generation + one 展开 + one import + one chat turn, `pnpm e2e:live:user` = one test + one connection probe + one generation with normal single pre-first-op retry only (decision 0039) |
| No destructive database operation against any non-local environment    | `drop`, `truncate`, migration rollback | user data is irreversible                                                                                                                                                                                                                                                                                            |
| No force-push, `--no-verify`, or other server deployment by an agent   | git + deploy                           | provenance and gate integrity; allowed: production on the owner's order in the session, on site, by the operator's document and the bundle's commands; the acceptance server by the runbook and `deploy:*`, under the standing authorisation until `m6-intranet-release` is archived, then on the owner's order      |
| 本人只验收功能，不审核代码 — the owner's gate is functional acceptance | governance                             | code review is performed by agent cross-review (decision 0001)                                                                                                                                                                                                                                                       |

## Open Terminology Questions

None open. 文本导入 is the AI mode **Import** (`openspec/glossary.md`, decision 0054).
