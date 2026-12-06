# Proposal

## Why

PRD §8 M4 is "四种节点动作", accepted as "任意节点可深入". M3 and M3.5 grow a map only once, from an empty root, so the product's main loop is missing: pick a node, let AI grow it, prune, repeat. TECH §9 also places the daily AI quota in M4. Quota is a first-deployment prerequisite (CONTEXT core invariants) and is the bound that decisions 0044 and 0045 rely on for platform spend.

The owner's Stage 1 grill (2026-12-06, 23 branches) fixed the shape:

- One change covers Grow and the daily quota. SSRF protection and the other deployment prerequisites stay out.
- There are four Grow actions on one selected node. None of them changes anything above the target.
  - **展开 (`expand`)** appends one level of 3–7 new children.
  - **换个角度 (`reframe`)** replaces the target's children with 3–7 children along a different dimension.
  - **精简 (`condense`)** keeps a subset of the existing children, optionally shortening their text, and deletes the rest.
  - **举例 (`examples`)** appends 2–4 concrete example children.
- The model sees the whole map as an outline: titles and node texts, no notes, with the target marked. There is no per-item trimming. This revises PRD §4's "not the whole tree".
- A Grow session follows the Generate session rules unchanged.
- Only platform-provider requests count against a per-user daily request quota.

## What Changes

- **Grow in the editor (new).**
  - The node context menu gets an `AI 生长` submenu with 展开, 换个角度, 精简 and 举例. Ctrl/Cmd+Enter runs 展开 on the single selected node.
  - The submenu works on any single node, including the primary root and floating roots. It is disabled for a multi-node selection, while a session runs, and after `ai-unavailable`. 精简 also needs at least two children.
  - A Grow session reuses the Generate session rules, listed in the proposal's Why. A collapsed target is expanded inside the same undo step.
  - A 精简 that keeps every child unchanged ends with no undo step and a notice.
- **Grow API (new route).** `POST /api/ai/grow` takes an action, a target id, the map title and the whole forest of node texts.
  - It has the same JSON, session, body-bound, validation and provider-resolution checks as Generate.
  - The body bound is 1 MiB, the same as map writes.
  - It streams validated TreeOps over the same event framing.
- **Grow protocol (modified `ai-provider`).** The provider port accepts a task rather than a topic. Each task carries its own instruction, its tool and an op assembler. Generate becomes one such task with unchanged behaviour.
  - Each Grow action gets one tool, one instruction and one assembler:
    - `expand` and `examples` emit `add_children`;
    - `reframe` emits one `replace_children`;
    - `condense` emits `delete_node` and `update_node` ops for the target's existing children only.
  - Model output is validated and never repaired. Every created id is fresh from the server. A Grow attempt takes one model turn.
  - The mock provider gains deterministic scripts for each action.
  - Logs gain the `mode` field (`generate` or `grow`).
- **Daily quota (new).**
  - Migration `0003_ai_usage.sql` adds `ai_usage`: calls per (user, day, mode), under forced RLS.
  - `AI_DAILY_QUOTA` is a positive integer with default 200.
  - A platform-source Generate or Grow request is counted atomically before any provider call. Over the limit, it answers 429 `quota-exceeded`.
  - The day boundary is Asia/Shanghai.
  - User providers and the connection test are never counted. Failures and aborts are not refunded. Administrators are not exempt.
- **Generate API (modified `ai-generate-api`).** It adds the 429 `quota-exceeded` answer.
- **Editor notices (modified `topic-generation`).** Generate shows a fixed notice for 429.
- **Context menu (modified `canvas-editing`).** The menu has nine items, including the `AI 生长` submenu.
- **Live acceptance (modified `ai-live-acceptance`).** `pnpm e2e:live` makes one generation and then one 展开. The user-provider live mode is unchanged.
- **Documentation.**
  - PRD 0.6: §4 says the model sees the whole map; §9 records the quota answer.
  - TECH §3: the `ai_usage` table.
  - TECH §5.1, §5.2 and §5.4: the task port, Grow tools, effort and the whole-map context.
  - TECH §8: quota. TECH §10: the user-key quota question is decided.
  - CONTEXT: the quota invariant lands; the AI-mode open term is closed.
  - Glossary: **GrowAction** and **AiMode**.
  - AGENTS and `constraints.yaml`: the live run size.
  - README Known Limitations.
  - Decisions 0047 (Grow protocol and whole-map context), 0048 (daily quota) and 0049 (live run amendment to 0039).

## Capabilities

### New Capabilities

- `node-grow`: the editor's Grow entry points, enablement, session behaviour, undo and notices.
- `ai-grow-api`: `POST /api/ai/grow`, covering its request contract, checks, streaming and published contract.
- `ai-daily-quota`: the per-user daily request ledger, its limit, day boundary and scope, and the 429 answer of both AI routes.

### Modified Capabilities

- `ai-provider`: the task-based port; Grow tools, assemblers and instructions per action; one-turn Grow attempts; mock Grow scripts; the `mode` log field; no map text in logs or errors.
- `ai-generate-api`: the 429 `quota-exceeded` answer and its place in the check order and published contract.
- `topic-generation`: the quota notice, and the session lock shared with Grow.
- `canvas-editing`: the context menu gains the `AI 生长` submenu.
- `ai-live-acceptance`: the platform live spec adds one 展开 after its generation.

## Impact

- **Code:**
  - `db/migrations/0003_ai_usage.sql`
  - `src/contexts/account/{application,infrastructure}` (quota ledger)
  - `src/shared/env.ts`
  - `src/contexts/ai/{domain,application}` (task port, Grow tasks, outline, assemblers, prompts)
  - `src/contexts/ai/infrastructure/providers/*` (consume tasks; mock scripts)
  - `src/app/server/*` (shared stream and admission, quota wiring)
  - `src/app/api/ai/{generate,grow}/route.ts`
  - `src/contexts/map/{domain,application,infrastructure}` (AI source port, AI session module, Grow session, menu, notices)
  - `src/components/canvas/*` (shortcut)
- **APIs:** a new `POST /api/ai/grow`, and a 429 on `POST /api/ai/generate`. Both are additive in `schemas/openapi.yaml`, with smoke entries.
- **Data:** one additive migration.
- **Critical Paths:** `db/migrations/`, `src/contexts/account/`, `src/contexts/ai/infrastructure/providers/`, `src/app/api/`, `src/app/server/`, `constraints.yaml`, `AGENTS.md` and the e2e server.
- **Dependencies:** none added.
