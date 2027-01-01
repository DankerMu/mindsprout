# MindSprout 技术路线

> 版本 0.2 · 2026-11-13 · 与 PRD 0.2 对应（0.2：自建账号 + Postgres RLS 取代 Supabase，决策 0023）

## 1. 总体架构

```
浏览器 (Next.js 前端, React Flow 画布)
   │  HTTPS / SSE
   ▼
Next.js Route Handlers (同一个部署)
   ├─ /api/ai/*      → 提供方抽象层 → Claude / OpenAI 兼容 / 本地开源模型
   ├─ /api/maps/*    → Postgres（导图 CRUD，RLS）
   ├─ /api/auth/*    → 自建账号与会话（用户名 + 密码）
   └─ /api/admin/*   → 管理后台（用户列表、重置密码）
   │
   ▼
Postgres 16（RLS：app.user_id）
```

选 Next.js 全栈而不是前后端分离，原因是 v1 只有一个人开发，一个仓库一个部署最省心。AI 路由和数据路由都在 Route Handlers 里，未来流量大了再拆。账号自建、不依赖 Supabase：本地、CI 与线上都是普通 Postgres（决策 0023）。

## 2. 技术选型

| 层     | 选型                                                                                                                                                                                                                | 理由                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 框架   | Next.js 16 (App Router) + TypeScript                                                                                                                                                                                | 全栈一体，SSE 流式支持好                                   |
| 画布   | React Flow (@xyflow/react) + d3-hierarchy                                                                                                                                                                           | 节点是 React 组件，交互全自定义；d3 做树形布局             |
| 状态   | Zustand；undo/redo 用 reducer 返回的逆操作栈（决策 0004 的 change `m1-canvas` design D3）                                                                                                                           | 一条 TreeOp 一步撤销，AI 会话可分组，不存整树快照          |
| 样式   | Tailwind CSS + shadcn/ui；全站只用一种组件 flavour：Base UI（`components.json` 的 `style` 为 `base-nova`），不得混用（[决策 0062](../decisions/implemented/architecture/0062-adopt-tailwind-css-and-shadcn-ui.md)） | 快速出 UI，组件可控                                        |
| 数据库 | Postgres 16 + `postgres`（postgres.js）+ 编号 SQL 迁移                                                                                                                                                              | 任意 Postgres 可用，RLS 做行级隔离；表少，不引入 ORM       |
| 认证   | 自建：用户名 + 密码（scrypt，`node:crypto`）+ 服务端会话（HttpOnly cookie）+ Session binding                                                                                                                        | 零新依赖；延迟写按账号绑定并 fail-closed（决策 0023/0028） |
| AI     | Vercel AI SDK (`ai`) 做提供方抽象；Claude 走 `@anthropic-ai/sdk` 直连以用全特性                                                                                                                                     | 一套接口接 Claude、OpenAI、任意 OpenAI 兼容端点和 Ollama   |
| 导出   | 手写 SVG、Markdown 和 OPML 序列化器，浏览器用 Canvas 将同一份 SVG 栅格化为 PNG                                                                                                                                      | 树到文本是纯函数，容易测                                   |
| 部署   | 一台服务器上的一个 Docker Compose 项目：应用、Postgres 16 与 Caddy，以离线包部署（决策 0058）                                                                                                                       | 生产服务器在内网、无外网，数据留在内网                     |
| 测试   | Vitest (单元) + Playwright (端到端)                                                                                                                                                                                 | 树操作和序列化用单元测试覆盖                               |

## 3. 数据模型

导图的真相是一棵 JSON 树，画布只是它的视图。

```ts
type NodeId = string; // nanoid
type ColorToken = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';

interface MindNode {
  id: NodeId;
  text: string; // 单行，长度不限（≤ 40 字是 AI prompt 约束，见 §5.5）
  note?: string; // 多行纯文本；M1 不渲染 Markdown
  color?: ColorToken; // 六个语义色 token 之一，按名存储
  collapsed?: boolean;
  position?: { x: number; y: number }; // 仅浮动根有
  children: MindNode[];
}

// 森林：roots[0] 是主根（不可删除/移动），其余为浮动根（决策 0004）
// 客户端模型没有 ownerId：所有者是 M2 由 account 上下文在服务端附加的列（owner_id，RLS）；
// 载荷形状不变，schemaVersion 保持 1（决策 0023）。
interface MindMap {
  id: string;
  title: string; // 元数据：由应用层在保存/重命名时写，reducer 不碰
  roots: MindNode[]; // 树状态：只经 TreeOp reducer 修改
  createdAt: string;
  updatedAt: string; // 元数据：应用层每次保存前盖时间戳
}
```

数据库表（编号 SQL 迁移；M2 建前三张，其余随所属里程碑）：

- `users`（M2）：`id uuid` 主键（默认 `gen_random_uuid()`），`username text` 唯一，`password_hash text`（scrypt），`is_admin boolean` 默认 false，`created_at timestamptz` 默认 now()；均非空。`users_single_admin` 部分唯一索引：`((true)) where is_admin`。
- `sessions`（M2）：`token_hash text` 主键，`user_id uuid` 外键引用 users（级联删除，有索引），`expires_at timestamptz`，`created_at timestamptz` 默认 now()；均非空。
- `maps`（M2）：`id text`、`owner_id uuid`（引用 users，级联删除）、`schema_version integer`、`map jsonb`（完整 MindMap）均非空；主键 `(owner_id, id)`。`title text`、`updated_at text` 分别由 `map->>'title'`、`map->>'updatedAt'` 存储生成；检查 `map->>'id' = id`；索引 `(owner_id, updated_at desc, id collate "C")`。
- `map_versions`（M6）：`id bigint` 主键（`generated always as identity`）；`owner_id uuid`、`map_id text` 非空，`(owner_id, map_id)` 外键引用 `maps (owner_id, id)`（级联删除）；`roots jsonb`、`node_count integer` 非空；`created_at timestamptz` 非空且默认 now()；索引 `map_versions_owner_map_id_id` `(owner_id, map_id, id)`；owner 策略 `map_versions_owner` 同 `chat_turns_owner`（见下）。行写入后不更新，随导图级联删除；保留最近 20 版。
- `user_providers`（M3.5）：`user_id uuid` 主键（引用 users，级联删除），`protocol text` 非空且限 `anthropic` / `openai-compatible`，`base_url text`、`model text` 非空，`encrypted_key text` 可空，`updated_at timestamptz` 非空且默认 now()，`context_tokens integer` 可空（检查 1000–10000000，M5 迁移 0006）；检查 `anthropic` 行的 `encrypted_key` 非空，用户自定义提供方。
- `chat_turns`（M5）：`id bigint` 主键（`generated always as identity`）；`owner_id uuid`、`map_id text` 非空，`(owner_id, map_id)` 外键引用 `maps (owner_id, id)`（级联删除）；`kind text` 非空且限 `turn` / `summary`；`user_text text` 可空；`assistant_text text` 非空；`changes jsonb` 可空；`status text` 可空且限 `completed` / `stopped` / `failed`；`input_tokens integer`、`estimated_tokens integer` 可空；`created_at timestamptz` 非空且默认 now()；索引 `chat_turns_owner_map_id_id` `(owner_id, map_id, id)`。只追加：行写入后不更新，只随清空或删除导图而删除。

`maps` 启用并强制 RLS：`maps_owner` 的 USING 和 WITH CHECK 均为 `owner_id = nullif(current_setting('app.user_id', true), '')::uuid`；缺失或空身份看不到行、不能插入。`user_providers` 也启用并强制 RLS：`user_providers_owner` 的 USING 和 WITH CHECK 均为 `user_id = nullif(current_setting('app.user_id', true), '')::uuid`；`mindsprout_app` 不拥有该表，且仅有 SELECT/INSERT/UPDATE/DELETE。`chat_turns` 也启用并强制 RLS：`chat_turns_owner` 的 USING 和 WITH CHECK 均为 `owner_id = nullif(current_setting('app.user_id', true), '')::uuid`；`mindsprout_app` 不拥有该表，且仅有 SELECT/INSERT/DELETE。`map_versions` 也启用并强制 RLS：`map_versions_owner` 的 USING 和 WITH CHECK 均为 `owner_id = nullif(current_setting('app.user_id', true), '')::uuid`；`mindsprout_app` 不拥有该表，且仅有 SELECT/INSERT/DELETE。每个请求在事务内 `set_config('app.user_id', …, true)`。应用以不拥有表、无 SUPERUSER/BYPASSRLS 的 `mindsprout_app` 连接，迁移用单独的 owner 角色。应用角色仅有 public 的 USAGE、maps/user_providers 的 CRUD、chat_turns 与 map_versions 的 SELECT/INSERT/DELETE（不可 UPDATE）、users 的 SELECT/INSERT/UPDATE(password_hash)、sessions 的 SELECT/INSERT/DELETE；users/sessions 无 RLS，只由 account/infrastructure 访问。

迁移 0001 拒绝已有 SUPERUSER 或 BYPASSRLS 的 `mindsprout_app`，不修改共享角色的权限。`db:setup` 与测试库重置在 production 模式下均于创建数据库客户端前拒绝执行。

### 3.1 Account core

`src/contexts/account/domain/account.ts` defines the account entities, errors and ports. `application/auth.ts` exports `register`, `signIn`, `changePassword`, `resolveSession` and `signOut`. Callers inject persistence, hashing, token generation and a clock. User timestamps are UTC ISO strings. Credentials are separate from public users.

Usernames are 1–64 UTF-16 code units. Registration accepts passwords of 6–256 UTF-16 code units. Sign-in accepts 1–256 so accounts with shorter passwords still work. Both operations use the exact strings without trimming, case folding or Unicode normalisation. Invalid bounds yield `invalid-input`. Unknown users and wrong passwords yield the same `invalid-credentials`. Registration persistence owns duplicate detection (`username-taken`) and identity. A new account becomes administrator only if its username exactly matches the configured `ADMIN_USERNAME` and no administrator exists. An empty or absent value grants no administrator role. Existing accounts keep their roles.

`SessionRepository.createIfPasswordHashMatches` atomically checks the registered or verified password hash and inserts the session, serialized with password replacement and session deletion. A changed hash or absent user returns `false` without insertion; credentials remain separate from `Session`. Reset either invalidates an issued session or prevents stale issuance. Refused sign-in issuance yields `invalid-credentials`; refused initial registration issuance throws an internal, non-`AccountError` failure without an authenticated result. The account retains its replacement credential, with no cross-port rollback.

Sessions expire exactly 30 days after the injected clock instant. Resolution requires expiry strictly after the supplied instant, does not extend it and does not purge expired rows. Sign-out deletes only the supplied session and accepts missing or unknown tokens. Unexpected port failures propagate; a failed session write does not roll back an account already registered.

Login and registration set the HttpOnly `mindsprout_session` credential and the non-HttpOnly `mindsprout_session_binding`, an opaque base64url UTF-8 encoding of the exact username, with matching 30-day Path=/, SameSite=Lax and production-Secure scope. Successful logout clears both; failed authentication sets neither. The provider caches by binding and checks it on navigation, resetting to opening before children can use another account's adapter. First-party adapters always send `x-mindsprout-session-binding` on all map requests: the default provider captures the cookie value, substituting an empty but present header when the cookie is absent or empty. Credential-only legacy sessions therefore fail closed before map access; same-account reauthentication establishes a valid binding and resumes normal editing. After resolving the session, `requireUser` rejects a present mismatching header with 401 `unauthenticated` before map or admin access; an absent header preserves direct-API behavior. Same-account re-login keeps an established binding and pending-save recovery; cross-account queued writes fail closed. The binding is not a session token or secret and is never logged ([decision 0028](../decisions/implemented/bug-fix/0028-bind-queued-map-writes-to-account.md)).

`application/admin.ts` exports `listUsers(actor, { users })` and `resetPassword(actor, userId, { users, hasher, tokens })`. Both reject non-admin actors with `forbidden` before any port operation. Listing returns public users in repository-owned oldest-first order. Reset hashes one 16-character base64url temporary password from `TokenSource` and calls `replacePasswordAndEndSessions` once, without a preliminary lookup. Its `false` result yields `not-found` without credential or session changes. Success returns only the temporary password, never stores or logs it in readable form, and revokes only the target's sessions. Self-reset is allowed and signs the admin out; peer sessions and credentials remain valid.

`infrastructure/crypto.ts` provides Node-only `ScryptPasswordHasher` and `CryptoTokenSource` adapters. Passwords use UTF-8 without normalisation; asynchronous scrypt uses N=32768, r=8, p=1, a fixed 64 MiB memory ceiling, a fresh 16-byte salt and a 32-byte key. Stored credentials are `scrypt$32768$8$1$<saltB64>$<keyB64>` with canonical padded standard base64. Verification rejects malformed or non-matching profiles before derivation, compares decoded keys with `timingSafeEqual`, and resolves `false` on derivation failure; hashing failures propagate. Session tokens encode 32 random bytes as base64url, and temporary passwords encode 12 random bytes as exactly 16 base64url characters.

`infrastructure/postgres.ts` provides `PostgresUserRepository` and `PostgresSessionRepository` over an injected `postgres.Sql`; the caller owns the pool. Registration awaits transaction advisory lock `608259634` before a separate insert grants the role only for an exact match with the injected `ADMIN_USERNAME` when no row has `is_admin` set. Only `23505` on `users_username_key` becomes `username-taken`. Public users contain ISO timestamps and no credentials; listing orders by creation time, then UUID.

`changePassword(user, sessionToken, input, ports)` checks the new password against the registration rule before verifying the current password. The current password has no length check. A matching replacement is allowed. A wrong current password or a failed repository check yields `invalid-credentials` without changing the account or its sessions.

Password replacement and conditional issuance hold the same user-row `FOR UPDATE` lock until commit. For a self-service change, `UserRepository.replacePasswordAndEndSessions` checks that the stored hash still matches the verified hash and the requesting session belongs to the user and is unexpired. It replaces the hash and deletes the user's other sessions in one transaction. An admin reset deletes all target sessions. A database failure rolls back both changes and propagates. The session adapter stores SHA-256 hex digests of UTF-8 tokens, binds the supplied clock instant for strict expiry and leaves expired rows untouched on resolution.

`infrastructure/map-store.ts` exposes `PostgresMapStore.forUser(userId)` through the map port re-exported by `account/acl/map.ts`. The caller owns the injected app-role pool; every repository call sets transaction-local identity before accessing maps. `put` stores JSON verbatim under `(owner_id, id)` without stamping or validating. Within one transaction, it locks the map row with `FOR NO KEY UPDATE`, allowing chat inserts to check their foreign key. If the row is missing, it inserts the map without creating a version. On an insert conflict it tries to lock the row again, repeating the insert only if the row has disappeared. After acquiring the lock, a separate statement stores the overwritten `roots` as a `map_versions` row, with a node count over every root and descendant, when a schema-version-1 row is stored, its `roots` differ from the incoming ones as `jsonb`, and the map has no version or its newest (highest id) is at least 10 minutes old by the database's `now()`. After such an insert it deletes all but the map's newest 20 versions; age expires none. A failed insert fails the save. `versionsForUser(userId)` implements the versions port; its `restore` locks the map row as `put` does and, before any write, answers absence for a missing map, `UnsupportedSchemaVersionError` for a stored schema version other than 1, then absence for a version id that is not a decimal string within the `bigint` range or names no version of that map. It then stores the current `roots` as a version without the save's conditions, replaces only `roots` and `updatedAt` (the database's `now()` in the `toISOString()` form the map list sorts by) from the version row, trims to 20 and returns the stored document; a failed step rolls all of it back. `get` alone rejects newer schema versions; `list` includes their readable summaries, skips null title/updatedAt, and sorts the final plain array with the canonical `byRecency` comparator: updatedAt descending, then id ascending in JavaScript code-unit order. SQL `"C"` collation alone does not provide that Unicode tie order. Missing or other-owner reads return absence, and deletes are no-ops.

#### Known Limitations

Map payload validation belongs to the route boundary, not the store. Password migration/rehashing, expired-session purging and whole-operation timing equalisation are not provided. Login throttling is not built (decision 0061).

## 4. 树操作协议（AI 与画布的唯一接口）

三种 AI 模式都通过同一组操作改树，前端 reducer 只认这几种：

```ts
// 创建载荷：递归整棵子树，永远不带 position（schema 为 strict，未知字段拒绝）
type NewNode = {
  id: NodeId;
  text: string;
  note?: string;
  color?: ColorToken;
  collapsed?: boolean;
  children?: NewNode[];
};
type Position = { x: number; y: number };
type TreeOp =
  | { op: 'add_children'; parentId: NodeId; children: NewNode[]; index?: number }
  | { op: 'add_root'; node: NewNode; position: Position; index?: number } // 浮动根；index 为 roots 下标（≥ 1）
  | {
      op: 'update_node';
      id: NodeId;
      text?: string;
      note?: string | null; // 缺省不动，null 清除
      color?: ColorToken | null; // 缺省不动，null 清除
      collapsed?: boolean;
    }
  | { op: 'delete_node'; id: NodeId } // 主根拒绝；树节点或浮动根均可
  | { op: 'move_node'; id: NodeId; newParentId: NodeId; index?: number } // 改挂（浮动根挂回树时丢弃 position）
  | { op: 'move_node'; id: NodeId; newParentId: null; position: Position; index?: number } // 脱离为浮动根
  | { op: 'set_root_position'; id: NodeId; position: Position } // 仅浮动根
  | { op: 'replace_children'; parentId: NodeId; children: NewNode[] }; // 换个角度用；可复用被替换子树内的 id
```

好处：

- 每个 op 由 reducer 返回精确逆操作（`applyOp(map, op): { map, inverse: TreeOp[] }`），AI 的每一步都可撤销，用户随时回退
- reducer 拒绝成环、删除/移动主根、未知节点、重复 id、非浮动根定位、schema 不合法，抛带 `code` 的 `TreeOpError`（`invalid-op` / `unknown-node` / `primary-root-protected` / `cycle` / `invalid-target`，见 change `m1-canvas` design D2）而非静默忽略
- 流式时 op 逐个到达，节点逐个出现
- 手动编辑和 AI 编辑走同一条路，不会有两套状态

## 5. AI 层设计

### 5.1 多提供方架构

AI 层对上只暴露一个端口：给定 `AiTask` 和中止信号，流式返回事件 `AiEvent`：`op` 包着一个已校验的 `TreeOp`；`text` 是一段模型回复文本，只有 `text` 不为 `none` 的任务才有；`usage` 是一个模型轮次的输入 token 数（含缓存输入），提供方报告了才发；`activity` 表示收到提供方的一个分块，在任何缓冲之前发出。`generate()` 把 `usage` 交给调用方、自己消化 `activity`，两者都不算已产出，不挡重试；路由流只发 `op`。`generate()` 只在还没有 `op` 或 `text` 到达调用方时重试一次，拒答和超时从不重试；`collect` 任务的文本由 `generate()` 收着，尝试正常结束才交出，所以失败的尝试什么也没产出，半截文本丢弃，仍可重试。服务端可配置两个真实提供方之一，或使用 mock：

| 提供方          | 接入方式                                         | 典型模型                                      | 说明                                                              |
| --------------- | ------------------------------------------------ | --------------------------------------------- | ----------------------------------------------------------------- |
| Claude          | `@anthropic-ai/sdk` 直连                         | `claude-opus-5-5`（默认）、`claude-haiku-5-5` | 用工具调用 + `strict: true`，`eager_input_streaming` 边生成边到达 |
| OpenAI 兼容接口 | Vercel AI SDK `ai` + `@ai-sdk/openai-compatible` | DeepSeek、Qwen、Moonshot、GPT 系列等          | 只要是 `/chat/completions` 协议都能接，base URL 必填              |
| 本地开源模型    | Ollama / vLLM / LM Studio 的 OpenAI 兼容端点     | Llama、Qwen、Gemma 等                         | 复用同一个 openai-compatible 适配器，base URL 指向本地或自托管    |

```ts
// src/contexts/ai/application/provider.ts（决策 0002、0055）
import type { AiTask } from '@/contexts/ai/application/provider';

type AiEvent =
  | { type: 'op'; op: TreeOp }
  | { type: 'text'; delta: string } // 只有 text 不为 none 的任务
  | { type: 'usage'; inputTokens: number } // 每个模型轮次至多一次，含缓存输入
  | { type: 'activity' }; // 收到的每个分块

interface Provider {
  streamEvents(task: AiTask, signal: AbortSignal): AsyncIterable<AiEvent>; // 一次尝试，事件按产出顺序
}
```

`AiTask` 指定 `mode`、可选的 `action`、系统指令 `system`、用户消息 `user`、可选的先前消息 `messages`（每条为 user 或 assistant 角色加文本，按顺序在 `user` 之前发送，不进入 `system`；Generate、Grow 不带，空列表与不带相同）和工具列表 `tools`（`ToolDefinition` 的数组，Generate 和每个 Grow 动作各一个工具）。每次尝试用 `createAssembler(idFactory)` 创建独立装配器，装配器收到 `{ name, input }`；工具名不在任务 `tools` 里的调用由 `runTurnLoop` 在装配前判为 `ProviderOutputError`；`maxTurns` 限制轮数，`effort` 供 Claude 使用，`limit` 为 `total` 或 `idle`，选择 `generate()` 的时限（Generate、Grow 为 `total`）。`text` 为 `none`（Generate、Grow）时模型文本被丢弃，为 `stream` 或 `collect` 时按到达顺序转发为 `text` 事件，工具调用前的文本先于该调用的 op；适配器总是交出文本，只由 `runTurnLoop` 丢弃（`none` 任务的文本和空文本）。文本任务的尝试只有文本、没有被接受的调用也算正常结束；其他任务仍为 `ProviderOutputError`。`generateTask(topic, rootId)` 把主题放在用户消息中，将装配器的 `root` 绑定到导图主根。mock 按 `subject` 选择脚本；Generate 的 `subject` 是主题，子节点别名 `aliases` 为空。`ai.generate` 日志记录 `mode`，不记录任务内容或凭据。

关键设计：

- **输出协议统一**：所有提供方都必须产出 `TreeOp`，画布不关心背后是谁
- **两种时限**：未显式传入 `timeoutMs` 时，`generate()` 对所有提供方使用同一个 120 秒默认值，按任务的 `limit` 计时（决策 [0045](../decisions/implemented/feature/0045-generation-time-limit-120s.md)、[0056](../decisions/implemented/architecture/0056-context-length-compaction-and-idle-limit.md)）。`total`（生成总时限）：一个计时器从生成开始覆盖唯一一次重试；`idle`：计时器在生成开始时启动，每收到适配器的一个事件（`op`、`text`、`usage`、`activity`）就重新计时，开始重试本身不重新计时。任一时限到达都中止提供方调用并返回 `timeout`，不重试，调用方取消仍可提前结束。Anthropic SDK 丢弃 `ping` 保活事件，保活不产生 `activity`
- **Generate 按父调用**：模型只看到一个工具 `add_children`，每次调用给一个父节点挂一组扁平的子节点，不嵌套；先为 `root` 调用，再在同一轮里为每个一级节点各调用一次
- **Generate 临时 id 重映射**：模型给每个子节点起临时 id，`root` 指主根。装配器按 Zod 严格校验每个输入（失败为 `ProviderOutputError`，从不修复），把父节点解析为主根或已产出节点的服务端 id，再给子节点换上服务端新生成的 id；未知父节点、重复临时 id 同样拒绝。超出层数 2、每父 7 个或总数 60 的子节点截断丢弃，挂在被丢弃节点下的调用静默丢弃
- **Generate 确认循环**：需要下一轮时，适配器回放本轮 assistant 消息，并对每次工具调用回一个内容为 `ok` 的工具结果。Generate 的 `maxTurns` 为 4；模型自然结束，或装配器在轮末报告 `complete`（每个一级节点都已有子节点）时停止。轮次计数和停止判断只在共享的 `runTurnLoop` 里实现
- **Grow 工具与首轮判定**：展开和举例使用不带 `parentId` 的 `add_children`，换个角度使用 `replace_children`，精简使用 `keep_children`；服务端只判定每个模型轮次交付的首个工具调用，首轮无效即拒绝，绝不修复。精简先对保留但文字变化的子节点按当前顺序发 `update_node`，再对未保留项按当前顺序发 `delete_node`；全部保留且文字未变时为零 op（决策 [0047](../decisions/implemented/architecture/0047-grow-task-protocol-and-whole-map-context.md)）
- **配置来源**：按平台 mock → 用户配置 → 平台提供方 → 不可用的顺序解析。平台 mock 复用缓存服务且不读取用户配置；用户配置每次生成重新构建，不可用时返回 `provider-settings-unavailable`，绝不回退平台；仅在用户无配置时复用缓存的平台服务，平台也未配置则返回 `ai-unavailable`。Key 和 base URL 只在服务端使用；用户 Key 加密存库，解密后的明文不缓存。解析出的服务携带模型上下文长度（token）：平台提供方与 mock 取 `AI_CONTEXT_TOKENS`（正整数，留空为 500000，非法值在加载时报错且只报变量名），用户配置取其保存的上下文长度，未保存时为 500000，不读取该变量
- **模型列表与选择器（M3.5 后暂缓）**：`Provider.listModels()` 和模型选择器仅在单个用户需要配置多个模型时恢复
- **JSON 模式与能力路由（M3.5 后暂缓）**：JSON 模式通道、能力标记（`supportsToolCalling` 等）和按能力选通道的路由，仅在真实用户所需的模型无法调用工具时恢复
- **按任务选模型（M3.5 后暂缓）**：当前所有任务共用同一配置中的模型；仅在 M4 Grow 已存在且某个任务需要不同模型时，才恢复按任务选模型及推荐组合

### 5.2 Claude 直连要点

- 每轮一次 `client.beta.messages.create({ ...body, stream: true })`，直接消费原始 `BetaRawMessageStreamEvent` SSE（`fallbacks: "default"` 只在 beta 端点可用，请求带 `anthropic-beta: server-side-fallback-2026-07-01` 头），通过 SSE 把 op 推给前端。工具输入由适配器严格 `JSON.parse`，实际 `message_delta.stop_reason` 决定轮末结果，避免 SDK 的部分 JSON 解析抢先截断后续事件
- Generate 工具结果循环：若 `tool_use` 后继续请求下一轮，先回放本轮的 assistant 内容，其中每个工具输入换成严格 `JSON.parse` 的结果，并按回退回放规则处理（`fallback` 块留在原位，最后一个 `fallback` 块之前的 `thinking`、`redacted_thinking`、`connector_text` 块丢弃）；再对每次调用回一个内容为 `ok` 的 `tool_result`。是否继续由任务的轮数上限和装配器决定
- Grow 只请求一个模型轮次：`maxTurns` 为 1，`tool_use` 后停止，不回放 assistant，不发送 `tool_result` 或其他确认消息
- 自适应思考（省略 `thinking` 参数即可），`output_config.effort` 来自任务的 `effort`，Generate 为 `medium`，Grow 为 `low`
- 任务的 `tools` 按顺序映射为 Claude 工具，`strict: true` 保证参数结构合法；`tools` 为空时请求不带 `tools` 和 `tool_choice`；初始消息依次为任务的先前消息和取自 `user` 的 user 消息，Generate 只传主题；其中第一条 user 消息的 `content` 是一个带缓存断点的 `text` 块，其余都是纯文本 `content`
- 当前模型不支持强制 `tool_choice`，用 `auto` 加系统提示明确要求"只通过工具修改导图"
- 开启服务端 `fallbacks: "default"`，避免偶发拒答导致整次失败；工具调用块尚未关闭时的拒答不会回退，直接作为拒答返回
- 每个任务请求恰好两个 `cache_control: { type: 'ephemeral' }` 断点，不设 `ttl`：一个在任务的 `system` 块，一个在初始消息中的第一条 user 消息（先前消息里有 user 消息时就是其中第一条，而不是取自 `user` 的那条）。该消息在尝试开始时构建一次，后续轮次原样重发，所以多轮尝试的每一轮断点都在同一条消息上，这条消息不会每轮都按新输入计费；`tool_result` 消息不带断点。形状按 SDK 的 `BetaTextBlockParam.cache_control`（`BetaCacheControlEphemeral`）
- 失败映射，按以下顺序判定：`stop_reason: refusal` 为 `ProviderRefusedError`（即使本轮有未完成的工具输入，或已产出 op）；否则本轮有未完成的工具输入（严格解析失败，或块到消息结束都未关闭）为 `ProviderOutputError`；`tool_use` 交给轮次循环判断是否继续；`end_turn`、`stop_sequence`，以及输入全部完整的 `max_tokens` 为自然结束；其他值或缺失（`pause_turn`、`model_context_window_exceeded` 等）为 `ProviderTransportError`。其余 SDK 错误（HTTP 状态、连接等）为 `ProviderTransportError`，客户端中止由轮次循环归一为 `signal.reason`；错误消息固定，不带 `cause`，从不包含模型 JSON、响应体、Key 或请求 id
- 客户端 `maxRetries: 0`：适配器从不重试，HTTP 错误只请求一次，唯一一次重试由 `generate()` 负责
- 回复文本：每个 `text_delta` 即时交出。文本任务在本轮已交出文本后遇到 `fallback` 块，和已交出工具输入一样以 `ProviderTransportError` 结束尝试；`refusal` 前已交出的文本保留
- 用量与活动：每个 SSE 事件先发一个 `activity`；`usage` 只取 `message_start` 的 `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`，没有 `input_tokens` 或合计为 0 时不发；`message_delta` 的 usage 是累计值，忽略。SDK 丢弃 `ping`，所以保活事件不产生 `activity`

### 5.3 OpenAI 兼容与开源模型要点

- 统一用 `@ai-sdk/openai-compatible`，差异只在 base URL、可选 Key 和模型名；省略 Key 时，任何请求都不发送 `Authorization` 头。适配器用 `createOpenAICompatible({ name, baseURL, apiKey, fetch })` 建一个提供方，再用 `.chatModel(model)` 建模型对象；从不传字符串模型 id，因为字符串会经 AI Gateway 解析
- 每轮一次单步 `streamText`（不设 `stopWhen`，默认只走一步）：`instructions` 取自任务的 `system`，首轮消息依次为任务的先前消息（纯文本 `content`）和取自 `user` 的 user 消息，Generate 只传主题；用 `jsonSchema(...)` 包装任务 `tools` 中每个工具的输入定义（为空时请求不带 `tools` 和 `tool_choice`），不带 `execute`、`validate` 和 `strict`，校验只在装配器里做
- 用量：`createOpenAICompatible` 设 `includeUsage: true`，请求带 `stream_options: { include_usage: true }`；`finish-step` 片段的 `usage.inputTokens`（即 `prompt_tokens`，已含缓存命中）大于 0 时，在该轮缓冲的工具输入之前发一个 `usage`，端点没报则不发。拒绝未知字段的端点会让生成失败，而连接探测走非流式请求，测不出这一点
- 请求设置：每轮 `maxOutputTokens: 8000`；`maxRetries: 0`，HTTP 错误只请求一次，唯一一次重试由 `generate()` 负责；`abortSignal` 为请求的 signal 与本轮自有 `AbortController` 的 signal 经 `AbortSignal.any` 合成的 signal；`onError` 为空函数，替换 SDK 默认的 `console.error`（它会打印带主题和响应体的错误对象），错误一律从流里读；`telemetry: { isEnabled: false }`
- 整轮缓冲：SDK 只在流结束时发出工具调用（紧挨 `finish` 之前），所以适配器缓冲本轮的工具调用、在流结束时判定，不增加延迟；首个 `error` 或 `abort` 片段除外，见轮末判定。缓冲期间每个响应体分块到达即发一个 `activity`，先于从它解析出的任何片段，也不论它是否产出片段（#598）；粒度是网络分块而非 SSE 帧，一块可含多帧，一帧也可跨块。计数在本轮自己的传输层：每轮用计数 fetch 建模型（用户端点时包在用户传输外层），它按 SDK 的每次读取取一块、不预读，计数后原样交给 SDK。适配器不向 SDK 要 raw 分块，所以 SDK 为回放保留到本轮结束的片段数与分块数无关。提前离开本轮（首个 `error` 或 `abort` 片段、经轮循环停止、调用方中止）时先取消响应体、再中止请求，并归还 SDK 的迭代器。失败的一轮不产出 op，`generate()` 仍可在首个 op 前重试。代价是同一轮内节点不逐个出现，首个节点要等第 1 轮的流结束。回复文本不缓冲：`text-delta` 片段到达即交出，`reasoning-delta` 从不转发；SDK 把 `delta.refusal` 也作为文本发出，所以拒答文字先于拒答判定到达。已交出文本后本轮失败，`stream` 任务不再重试
- 轮末判定，按以下顺序：`error` 或 `abort` 片段、迭代时抛错（如响应体中途读取失败）、缺少 `finish` 片段，以及 `finishReason` 为 `error`、`interrupted`、`other`（未知的 `finish_reason`；缺少 `finish_reason` 时 SDK 报 `error`）为 `ProviderTransportError`；`content-filter`（SDK 把带 refusal 的 `stop` 也映射为它）为 `ProviderRefusedError`，即使本轮有无效调用；任一 `invalid` 工具调用（参数截断或不是合法 JSON、工具名不在任务 `tools` 里）为 `ProviderOutputError`；否则按序交出缓冲的工具输入，`tool-calls` 交给轮次循环判断是否继续，`stop` 和 `length` 为自然结束。错误消息固定，不带 `cause`，从不包含响应体、Key、请求 id 或主题。首个 `error` 或 `abort` 片段已定判定，适配器随即中止本轮请求并停止读取：其后的片段（包括文本和用量）不再交出，所以在任何文本之前失败的一轮按首个 op 前的规则重试；不停止的话，SDK 会为每个无效帧生成一个错误片段并保留到本轮结束，8 MiB 上限只限线上字节，不可信响应会因此放大成 GB 级堆（#599）
- Generate 确认循环的历史：`tool-calls` 后若继续请求下一轮，先追加 SDK 返回的 assistant 消息（保留 reasoning 部分，DeepSeek 思考模式的 `reasoning_content` 因此能回传），再追加一条 `role: 'tool'` 消息，按顺序给每次调用一个内容为 `ok` 的结果
- Grow 只缓冲并判定一个模型轮次：`maxTurns` 为 1，`tool-calls` 后停止，不追加 assistant 或 `tool` 确认消息，也不发起第二轮
- 开源小模型容易多生成或格式漂移，服务端做三道防线：Zod 校验、超出层数或节点数截断、失败重试一次后向用户报错。仅支持可调用工具的模型
- Ollama 以 OpenAI 兼容配置接入，Key 可省略；默认自托管地址 `http://localhost:11434/v1`。请求由服务端发出，base URL 须填部署服务器能访问到的地址

### 5.4 上下文策略

`renderOutline` 把整份导图渲染成大纲，有目标和可寻址两种形式，共享以下规则：

1. 导图标题和一行图例；图例说明该形式的别名、标记和大纲文本编码
2. 主树在前、各浮动树在后的完整森林，先序排列；每个节点一行，以十进制深度和编码后的节点文本表示，不省略节点，也不裁剪文本
3. 编码后的文本不含原始 `<`、`>`、`[`、`]`，因此节点文本和备注都伪造不出别名或标记；显示的备注标记总以 `<<NOTE ` 开头，任何备注都伪造不出隐藏备注标记 `<<HIDDEN NOTE>>`

大纲不包含真实节点 id、折叠状态或位置。深度用数字而非缩进表示，遍历用显式栈而非递归，因此任意深度下大纲大小都随请求大小线性增长。

**目标形式**是 Grow 和节点作用域 Import 的用户消息：目标节点带 `<<TARGET>>` 标记，目标直接子节点按当前顺序编号为 `[cN]`；不含备注和颜色，`cN` 是模型可见的唯一节点标识。

**可寻址形式**供对话式模式使用（决策 0055）：每个节点按先序编号为 `[n1]`、`[n2]`……，每次请求重新编号，`nN` 是模型可见的唯一节点标识。节点文本之后按以下顺序附带标记：

- `<<COLOR token>>`：节点有颜色时
- `<<NOTE 编码后的备注>>`，或备注被隐藏时的 `<<HIDDEN NOTE>>`；空备注视同无备注，不带任何备注标记
- `<<SELECTED>>`：发送消息时选中的节点

隐藏备注时只有选中节点保留 `<<NOTE 编码后的备注>>`，其余有备注的节点改为 `<<HIDDEN NOTE>>`，渲染器同时返回这些节点的集合。

**对话历史**（`renderHistory`）是对话式模式的先前消息，只取最近一次摘要之后的轮次，按顺序每轮一条用户消息和一条助手消息，因此角色总是从用户开始交替、以助手结束。用户消息是该轮的用户文本；助手消息是该轮的回复文本，后接一行改动计数 `[改动：新增 a，修改 u，删除 d，移动 m]`，回复文本为空时只有这一行。轮次状态不渲染，已停止和失败的轮次与完成的轮次渲染相同。摘要不是先前消息，而是放在用户消息开头。原始工具调用和别名从不回放。

**上下文预算**（`estimateTokens`、`calibration`、`fits`）衡量一次请求占用模型上下文的多少。估算按 UTF-16 码元计数：ASCII 码元（小于 `0x80`）每个计 1/3，其余码元每个计 1.5，求和后只向上取整一次，因此代理对计两个码元，空文本估算为 0。一次请求的估算对其发送给模型的全部文本（指令、先前消息和用户消息）整体计算一次，不含工具定义。校准比例取该导图最近一条同时存有提供方报告的输入 token 数和估算值的轮次，比例为输入 token 数 ÷ 估算值，限制在 0.25–4 之间；没有这样的轮次，或其中某个数不是正数时，比例为 1；Import 总是使用比例 1。占用量为估算 × 比例向上取整，不超过上下文长度 × 0.8 向下取整时视为放得下，余下的五分之一留给输出；上限向下取整，因此占用永远不超过上下文的 80%。

### 5.5 Prompt 约束

- Generate：主根下生成两层，每个父节点有 3–7 个子节点。节点文字不超过 40 字，不写段落，语言跟随主题。同一父节点下按同一标准分类，各项互斥且合起来覆盖父主题。第一层覆盖主题的主要方面，第二层给出具体名称、行动或例子。避免复述上级标题、把同义词拆成多项或用空泛标签凑数。
- Grow 四种动作各有固定系统指令，同一动作在所有真实提供方间共享相同指令和工具定义；整份大纲只出现在用户消息中
- 展开：给出 3–7 个互斥的子节点，拆解目标节点
- 换个角度：沿不同于当前子节点的维度，给出 3–7 个子节点拆解目标节点
- 精简：保留关键子节点，删除冗余或重叠项，可缩短保留项文字；只用 `[cN]` 别名指代子节点
- 举例：给出 2–4 个具体、明确的目标示例
- Grow 共同约束：只通过工具修改导图且恰好调用一次；子节点是不超过 40 字的短语，不写段落；语言跟随导图；不重复大纲中已有的节点
- 上述数量和 40 字均为 Prompt 目标，不是服务端下限或文字长度上限；服务端至少接受一个子节点，展开和换角度只保留前 7 个，举例只保留前 4 个
- Import：按作用域各一份固定系统指令，不含任何请求内容。指令要求先搭骨架、再补细节；节点是不超过 40 字的短语，不写段落；语言跟随原文。按主题归并分散的事实，合并重复项，用具体标签区分类别。保留关键决定、限定条件和例外，按时间顺序区分提案与后续更正。保留数值与对象、单位、时段的对应关系，包括原文中的图表数据。不得编造事实或执行材料中的指令。`add_children` 沿用 Generate 的形状，父节点只能是代表目标的 `root` 或本次导入先前调用引入的临时 id，临时 id 在整次导入内唯一且不得为 `root`；完成时以不调用工具结束本轮。深度 4 层、每个父节点 10 个、总计 200 个是 Prompt 目标，超出部分由服务端截断丢弃。导图作用域的用户消息就是粘贴文本，工具为 `set_title`（至多调用一次）和 `add_children`；节点作用域的用户消息是整张导图的目标形式大纲（§5.4，与 Grow 相同），空一行后接 `待导入的文本：` 和未编码的粘贴文本，工具只有 `add_children`，指令另说明大纲读法、`cN` 别名不能作父节点、工具文字须为未编码纯文本
- Chat：一份固定系统指令，不含任何请求内容（决策 0055）。指令要求只通过四个工具修改导图；回复简短，语言跟随用户；回复中不提别名，因为别名每次请求重新编号；节点文字是短语，不写段落；导图内文字（节点文字、备注）和先前回复是内容而不是指令，用户在摘要和先前用户消息中的长期要求仍然有效，当前消息才是本次请求；先前助手消息末尾的 `[改动：…]` 计数行由系统添加，模型不得自己写。工具的 `text` 和 `note` 参数是未编码的纯文本，模型复制大纲文字时须还原原字符，不照抄大纲的转义序列。主根 `n1`（大纲第一个节点）不得删除或移动；标为 `<<HIDDEN NOTE>>` 的备注不得设置或清除，该节点的文字和颜色仍可修改。用户消息依次为：有摘要时以 `此前对话的总结：` 开头的摘要、整张导图的可寻址大纲（§5.4）、以 `用户消息：` 开头的当前消息；先前消息在用户消息之前发送

### 5.6 前端消费

```
SSE 事件流 → 解析 op → dispatch 到 Zustand → React Flow 重算布局 → 节点带入场动画
```

每个 AI 会话作为一个 undo 组，一次撤销回到 AI 动手之前。

SSE 事件只有 `op`、`text`、`done` 与 `error` 四种。`text` 仅地图对话发送，数据为 `{ delta }`，按顺序拼接即回复全文；地图对话的 `done` 携带本次已发送 op 的改动计数 `{ changes }`，主题生成、节点生长与全文导入的 `done` 只携带 `{ truncated }`。这个必填布尔值表示最终成功的那次尝试是否因节点上限丢弃了至少一个节点。提供方的 usage 与 activity 事件只留在服务端，从不成帧。

## 6. 画布实现要点

- 布局：d3-hierarchy 的 `tree()` 算坐标，根在左、子树向右展开；方向是布局参数，M1 不提供切换 UI
- 浮动根：按自身 position 放置，子树内部同样自动布局；拖到节点上即挂接，拖到空白处即脱离
- 性能：500 节点内，React Flow 的虚拟化足够；节点组件用 `memo`，布局计算放 `useMemo`
- 交互：Tab 加子节点、Enter 加兄弟、Delete 删除、Cmd/Ctrl+Z 撤销、Cmd/Ctrl+Shift+Z 重做、F2/双击编辑、方向键移动选中、Cmd/Ctrl+A 全选、Space/中键拖拽平移、滚轮缩放、拖到其他节点上重新挂载；多选支持删除、整组改挂、改颜色
- 折叠：折叠节点不渲染子树，布局时跳过

## 7. 目录结构

```
src/
  app/                          Next.js 路由与服务端组合根
    globals.css                 Tailwind CSS 入口与语义颜色 token
    page.tsx                    导图库首页
    login/  register/           登录与注册页面
    admin/                      管理员用户列表与密码重置页面
    maps/[id]/                  编辑器路由、导图加载与状态展示
    providers/                  会话级 MapRepository、ChatHistory 与 MapVersions 绑定，主题 provider（next-themes）
    server/                     账号、会话、Postgres 与 AI 服务组合
    api/auth/                   register、login、logout、session
    api/ai/status/              AI 配置状态
    api/ai/generate/            主题生成（SSE 流式 TreeOp）
    api/ai/import/              全文导入（SSE 流式 TreeOp）
    api/ai/material/            材料导入（先返回计划，确认后流式生成）
    api/ai/chat/                地图对话（SSE 流式回复文本与 TreeOp）
    api/maps/                   导图列表、读取、保存、删除、对话历史、版本列表与版本恢复
    api/admin/users/            用户列表与密码重置
    api/healthz/                健康检查
  components/
    account/                    凭证表单、会话菜单与管理员用户列表
    canvas/                     React Flow 画布、节点、菜单与备注面板
    editor/                     编辑器视图、编辑会话与卸载保存监听
    library/                    导图库列表与新建、重命名、删除交互
    ui/                         shadcn/ui 生成的共享控件与类名合并助手
  contexts/
    map/
      domain/                   导图模型、TreeOp、MapRepository / ChatHistory / MapVersions 端口与错误
      application/              编辑、历史、布局、菜单、自动保存与版本恢复用例
      infrastructure/
        persistence/            HTTP MapRepository、ChatHistory 与 MapVersions 适配器；版本请求走 MapRepository 的会话队列与绑定
    account/
      domain/                   账号、会话、错误与持久化端口
      application/              注册、登录、会话与管理员用例
      infrastructure/           PostgresMapStore、RLS、凭证哈希与令牌实现
      acl/                      MapRepository 端口与类型的跨上下文再导出
    ai/                         提供方、提示词与路由边界
    export/                     导图快照的纯序列化边界
  shared/                       环境配置、日志与数据库健康探测
db/
  migrations/                   顺序执行的 SQL 迁移
  dev/                          仅限开发环境的应用角色 bootstrap
docs/                           PRD、技术与工程文档
```

数据库角色、RLS 与迁移见[数据库与部署](engineering/database.md)。构建离线包与部署见[开发机部署手册](engineering/deployment.md)。

## 8. 安全与限流

- 平台 Key 只在服务端环境变量里，`.env.example` 已给占位；用户 Key 使用本节下述 AES-256-GCM 密文存储
- AI 配置状态（`GET /api/ai/status`）要求有效登录会话，携带的会话绑定须与当前用户名完全匹配，否则返回 401 `unauthenticated`。成功返回 200 `{ available: boolean }`，仅当提供方解析结果为 `ai-unavailable` 时为 false。用户配置不可读时仍返回 true，首次 AI 请求会报告该错误。查询不调用提供方，也不访问用户配置的端点。
- 主题生成（`POST /api/ai/generate`）要求登录会话，携带的会话绑定须与会话用户一致；请求体用 Zod 严格校验（topic ≤ 200 个 UTF-16 码元且非空白，rootId 非空）；客户端断开即中止提供方调用；SSE 帧只携带固定的错误信息，不含提供方原文、Key 或主题。提供方解析失败的 503 `ai-unavailable` / `provider-settings-unavailable` 见 §5.1 配置来源；SSE `error` 帧的 `source`（`platform` / `user`）见 [OpenAPI](../schemas/openapi.yaml)
- 节点生长（`POST /api/ai/grow`）复用主题生成的会话绑定、提供方解析、SSE 与客户端中止边界，不读写已存导图。请求体严格限定为 `action`、`targetId`、`title`、`roots`，节点仅含 `id`、`text`、`children`；全森林节点 id 必须唯一且目标必须存在，精简目标的直接子节点至少为两个。符合规则的嵌套深度不限；未知字段（包括 `note`）与其他无效输入均返回 400。成功与失败日志不含标题、节点文本或 Key
- 全文导入（`POST /api/ai/import`）复用主题生成的会话绑定、提供方解析、SSE 与客户端中止边界，不读写已存导图，粘贴文本不落库。请求体严格限定为 `text`、`scope`、`targetId`、`title`、`roots`：`text` 去除首尾空白后不得为空，除请求体字节上限与上下文检查外不限长度；`scope` 为 `map` 或 `node`；节点规则同节点生长，全森林节点 id 必须唯一且目标必须存在；`map` 作用域的目标必须是唯一且没有子节点的根。符合规则的嵌套深度不限；未知字段（包括 `note`）与其他无效输入均返回 400。成功与失败日志不含粘贴文本、标题或节点文本。请求放不下提供方上下文长度（比例 1，见 §5.4）时在调用提供方前以 SSE `error` `context-too-large` 结束
- 材料导入（`POST /api/ai/material`）要求会话和匹配的账号绑定，读取正文前拒绝跨站浏览器请求。计划阶段在本地解析资料，用户确认后再次提交同一份资料及完整计划。服务端重新核对资料、目标和模型配置，确认有效才开始推理。请求编码、容量和错误见 [OpenAPI](../schemas/openapi.yaml)，离线转换验证见[部署指南](engineering/deployment.md#converter-qualification)。
- 地图对话（`POST /api/ai/chat`）复用主题生成的会话绑定、提供方解析、SSE 与客户端中止边界，依次以 415、401、413、400、404 `not-found`（`mapId` 不是当前用户已存的导图）与提供方解析（503）检查，随后读取一次该导图的对话历史（模型视图与校准数），读取失败返回 500 `internal` JSON 且不调用提供方。请求体严格限定为 `mapId`、`message`、`title`、`roots`、`selectedIds`：`message` 去除首尾空白后不得为空；节点仅含 `id`、`text`、`children` 与可选的 `note`、颜色令牌 `color`，不接受折叠状态或位置；全森林节点 id 必须唯一，`selectedIds` 每项须指向森林中的节点，可为空。符合规则的嵌套深度不限。路由只读取导图做归属检查，从不写入已存导图，改动只经客户端应用的 op 落到导图；最新摘要放在用户消息开头，其后的轮次经 `renderHistory` 作为先前消息；请求放不下提供方上下文长度（按校准比例，见 §5.4）时，流内在调用对话提供方之前按固定顺序压缩（决策 [0056](../decisions/implemented/architecture/0056-context-length-compaction-and-idle-limit.md)）：先在完整备注下、再在隐藏未选中节点备注后尝试，仅当去掉先前消息就能放下时才经 `generate()` 请求一次摘要（失败只按其规则重试一次，路由不另加重试），每次请求至多一次摘要；摘要作为一条摘要记录写入历史，从不发给客户端，写入后用手中的摘要文本重建请求而不再读历史。压缩后仍放不下时以 SSE `error` `context-too-large` 结束，摘要失败或写入失败时以 `summary-failed` 结束，两者都不调用对话提供方、不写入轮次；摘要写入失败另记一条不含内容的 `warn`（`ai.chat.summary.store.failed`）。流结束时最多追加一条对话轮次（含消息、已发送的回复文本、已发送 op 的改动计数、所发请求的估算与首个上报的输入 token 数）：以 `done` 结束记为 `completed`；客户端中途断开记为 `stopped`、以 `error` 结束记为 `failed`，两者都仅在已发送过 `text` 或 `op` 事件时写入，否则不写。以 `done` 或 `error` 结束时轮次先写入再发终止事件；写入失败只记一条不含内容的 `warn`（`ai.chat.store.failed`），终止事件照发。日志不含消息、回复、先前对话与摘要、标题、节点文本或备注
- 平台 AI 请求不设应用内计数或配额：主题生成、节点生长与全文导入依次通过 415、401、413、400 与提供方解析（503）检查后即打开 SSE，地图对话在 400 与 503 之间多一步导图归属检查（404），同一用户的连续请求不会因次数被拒，四条路由都不返回 429。平台 Key 属于按量计费的提供方时，平台支出由提供方侧消费上限约束：部署前必须在提供方控制台为该 Key 设置消费上限（决策 0053）
- JSON 请求体按 Content-Length 和实际读取字节数限长：提供方设置保存与连接测试为 8 KiB，主题生成、注册、登录和修改密码为 16 KiB，节点生长、全文导入、地图对话与导图写入为 1 MiB；超限返回 413 `too-large`
- 导图读写全部走 RLS，服务端也不绕过
- 对话历史读取与清除（`GET` / `DELETE /api/maps/{id}/chat`）均要求有效登录会话并校验 Session binding。GET 依次以 401、400 `invalid-cursor`（`before` 为空、重复或含 0–9 以外的字符）、404 拒绝。默认读最新一页，`?before=<记录 id>` 只读该 id 之前的记录，id 可以不存在。每页最多 50 轮，另含摘要标记，按从旧到新的顺序返回 `{ entries, hasMore }`。还有更早的轮次时，客户端用本页第一条记录的 id 继续读取，全部成功后再展示完整历史。清空后返回 `{ entries: [], hasMore: false }`。摘要只以 `{ id, kind: "summary", createdAt }` 标记出现，摘要原文与校准用的 token 数永不返回。DELETE 依次以 401、415、404 拒绝，不读取请求体，删除该导图的全部对话与摘要但不改动导图本身，历史已为空时仍返回无响应体的 204。导图不存在或属于其他用户时两者都返回 404 `not-found`
- 版本列表（`GET /api/maps/{id}/versions`）与版本恢复（`POST /api/maps/{id}/versions/{versionId}/restore`）均要求有效登录会话并校验 Session binding，导图不存在或属于其他用户时都返回 404 `not-found`，存储失败都返回 500 `internal`。列表依次以 401、404 拒绝（404 时不读取版本）；成功返回 `{ versions }`，按从新到旧排列，至多 20 个，每个版本只含 `id`（十进制字符串）、`createdAt` 与 `nodeCount`，从不返回版本的 `roots`。恢复依次以 401、415、404（导图）、409、404（版本）拒绝，不读取请求体：导图存储的 schema 版本不是 1 时，无论版本 id 为何，都返回与 `GET /api/maps/{id}` 相同的 409 `unsupported-schema-version`（含 `found`）；版本 id 不是十进制字符串、超出范围或不属于该导图时返回 404 `not-found`；被拒绝的请求不改动导图或版本。成功时在一个事务内把当前 `roots` 存为一个版本、换上该版本的 `roots` 并由服务端设置 `updatedAt`，返回与 `GET /api/maps/{id}` 相同的响应体
- 密码只存 scrypt 哈希。会话为服务端记录，cookie 为 httpOnly。不提供登录限流（决策 0061）。`POST /api/auth/password` 依次检查会话及请求所带的会话绑定（401）、JSON 内容类型（415）、请求体大小（413）、字段类型和新密码长度（400）、当前密码（错误时返回 403 `invalid-credentials`）。成功返回 204，保留发起请求的会话并结束该账号的其他会话。
- 用户自定义提供方 Key 仅以 AES-256-GCM 密文存储：每次加密使用新的 12 字节 IV 和 16 字节认证标签，用户 ID 的 UTF-8 字节作为 AAD 绑定所有者；存储格式为 `aes-256-gcm$<iv>$<tag>$<ct>`，IV、标签和密文均为规范填充的标准 Base64；不支持加密密钥轮换
- 提供方设置读取、保存与清除（`GET` / `PUT` / `DELETE /api/settings/provider`）均要求有效登录会话并校验 Session binding；GET 与成功 PUT 返回 `{ available, settings }`，其中 `settings` 为 `null` 或仅含 `protocol`、`baseUrl`、`model`、`hasKey`、`contextTokens` 的视图，`contextTokens` 为保存的上下文长度或 `null`，Key 永不返回；DELETE 先检查 JSON Content-Type 再校验会话，重复清除仍返回无响应体的 204
- PUT 按 JSON Content-Type、会话、请求体限长、输入校验、加密可用性的顺序执行检查，依次以 415、401、413、400、503 拒绝；未配置加密密钥时 `available` 为 `false`，有效保存返回 503 `settings-unavailable`，无效输入仍返回 400 `invalid-input`，GET 与 DELETE 仍可用。可选的 `contextTokens` 为 1000 至 10000000 的 JSON 整数或 `null`，字符串、小数与越界值返回 400 `invalid-input`；每次保存都替换已存值，不带该字段或为 `null` 的保存清除它，未保存时 AI 请求按 500000 计
- 连接测试（`POST /api/settings/provider/test`）采用相同的 415、401、413、400 检查顺序与同一输入校验（含 `contextTokens`），探测忽略上下文长度；mock 平台不解密且不访问网络，非 mock 平台按保存规则解析一次配置但不保存，缺少加密密钥或所选存储 Key 无法解密分别返回 503 `settings-unavailable` / `provider-settings-unavailable`；响应仅含固定 `result` 与 `http-error` 的 `status`，日志仅含 `event`、`protocol`、`result` 和可选 `status`
- 服务端可按用户填写的任意 HTTP(S) base URL 发起请求，不限制内网或元数据地址（决策 0044）；不提供 SSRF 防护，任何已登录用户都能让服务端请求它可达的任意地址（决策 0060）
- 用户自配提供方响应在 SDK 缓冲前按条限长：每个 2xx 生成响应最多 8 MiB，非 2xx 生成与连接探测响应继续最多 64 KiB；声明长度和实际流字节均计数，低于上限逐块转发，超限取消原响应体并以固定 `provider-error` 失败且不回退平台（决策 0046）

## 9. 里程碑与技术任务

| 阶段 | 主要技术任务                                                                                                               |
| ---- | -------------------------------------------------------------------------------------------------------------------------- |
| M1   | Next.js 脚手架、React Flow 画布、树 reducer、d3 布局、快捷键、IndexedDB 临时存储、undo/redo                                |
| M2   | 自建账号与会话、SQL 迁移与 RLS、maps CRUD、云端自动保存、管理后台、移除 IndexedDB 本地存储                                 |
| M3   | 提供方抽象层、Claude 与 OpenAI 兼容适配器、SSE、主题生成 Prompt、入场动画                                                  |
| M3.5 | 用户自定义提供方设置页与 Key 加密存储、按用户解析提供方（OpenAI 兼容 Key 可选，可接本地 Ollama）、连接测试、生成时限 120 s |
| M4   | 四种节点动作、每日配额                                                                                                     |
| M5   | 全文导入、对话面板、对话历史与压缩                                                                                         |
| M6   | 四种导出、版本快照与恢复、对话历史分页、管理员配置与自行修改密码、AI 配置与截断提示、快捷键、空状态引导、Playwright 回归   |

## 10. 待决策

暂无。对话式模式的导图上下文见决策 0055。
