# Glossary

MindSprout 是一个 AI 驱动的思维导图工具：用户给出种子想法，AI 让它长成结构化导图，用户随时修剪。以下术语在代码、文档、PR 中统一使用。

## Language

**MindMap**:
一张导图：一个 MindNode 森林（树状态，只经 TreeOp 修改）加标题、时间戳等元数据（由应用层维护，不可撤销；所有者是 M2 服务端的 account 列，不在客户端模型里）。roots[0] 是主根（中心主题，不可删除或移动），其余是浮动根。整张 MindMap 是一致性边界（聚合）。
_Avoid_: Map（裸用）, Diagram, Graph, 脑图

**MindNode**:
树上的一个单元，有 text、可选 note、children。所有外部引用经由根节点。
_Avoid_: Node（裸用）, Item, Topic, Branch

**TreeOp**:
修改 MindMap 的唯一协议：add_children、add_root、update_node、delete_node、move_node、set_root_position、replace_children。人和 AI 都只通过它改树。
_Avoid_: Mutation, Patch, Command, Action

**Provider**:
一个能产出 TreeOp 的模型接入（Claude 直连、OpenAI 兼容端点、本地 Ollama 等），带能力声明。
_Avoid_: Model（指接入时）, Backend, Engine, Vendor

**Provider settings**:
当前登录用户唯一的一组 Provider 配置：协议（Claude 或 OpenAI 兼容）、base URL、API Key（OpenAI 兼容可选，Anthropic 原生必填）和一个模型。配置由 account 上下文拥有，组装层解析后交给 ai 上下文使用。
_Avoid_: Model settings, Vendor settings, Account credentials

**Session binding**:
由精确用户名的 UTF-8 base64url 编码得到的不透明账号绑定值。第一方 HTTP MapRepository 在调用时捕获它并随请求发送，服务端据此拒绝跨账号的延迟操作；它不是认证凭据、session token 或 CSRF token。同账号重新登录保持相同绑定，不同账号切换必须拒绝旧绑定操作。
_Avoid_: Auth token, Session token, CSRF token, Owner id

**Floating root**（浮动根）:
不挂在主根下、自带画布坐标的 MindNode，可带子树；拖到树上即重新挂接。
_Avoid_: 自由节点, Detached node, Orphan

**Collapse**:
MindNode 的本地折叠显示状态；右键菜单用 折叠子节点 / 展开子节点 隐藏或恢复既有后代，不发起 AI 请求。与 `AI 生长 → 展开` 追加新子节点的 Grow 动作不同。
_Avoid_: 展开（裸用于折叠切换时）

**Grow**:
对选中 MindNode 的节点级 AI 动作，四种：展开、换个角度、精简、举例；协议值见 GrowAction。
_Avoid_: Expand（泛指时）, Generate（指节点级时）, Extend

**GrowAction**:
Grow 的四种线协议动作：`expand`（展开）、`reframe`（换个角度）、`condense`（精简）、`examples`（举例）。ai 与 map 各自声明该联合，线上值是共享契约。

**AiMode**:
AI 任务模式的联合：`generate`（Generate）、`grow`（Grow）、`import`（Import）、`chat`（Chat）或 `summary`。`summary` 是 Chat 压缩上下文时由服务端发起的对话总结，不是用户入口。
_Avoid_: InteractionMode, EntryMode

**Generate**:
一次性生成：从用户输入的主题，为空 MindMap（主根无子节点、无浮动根）流式长出两层骨架；整次生成是一个撤销步骤。与节点级的 Grow 区分。
_Avoid_: Sprout, Seed, Grow（指一次性生成时）

**Import**（文本导入）:
把用户粘贴的整段文本提炼成 MindNode 的 AI 模式：模型在一次对话里读完全文，分多轮流式产出子树，不分块。两种范围：从空 MindMap（主根无子节点、无浮动根）的输入框导入，模型可为主根命名；或从节点右键菜单导入，新节点追加在该节点已有子节点之后。整次导入是一个撤销步骤；原文不保存。
_Avoid_: Distill, Generate（指导入时）

**Chat**（对话）:
侧边栏对话面板里的 AI 模式：模型看到整张 MindMap（含全部备注），用文字回复，并可通过 TreeOp 增加、改写、删除、移动节点或改颜色。每条用户消息是一个 AI 会话和一个撤销步骤；对话历史按 MindMap 保存在服务端。
_Avoid_: Conversation, Assistant, Copilot

**ChatTurn**（对话轮次）:
Chat 历史里的一条记录：一条用户消息、流式返回的回复文本、本轮的节点变更计数（新增、修改、删除、移动），以及状态 `completed`、`stopped` 或 `failed`。按 MindMap 保存在服务端，只追加、不修改。总结标记只表示总结在历史中的位置，不是 ChatTurn。
_Avoid_: Message（指整轮时）, Exchange, Round

**Map version**（导图版本）:
一张 MindMap 的 roots 被覆盖前的快照，连同其节点数与创建时间，按所有者与 MindMap id 保存在服务端；不含标题，写入后不修改，随 MindMap 删除。最新的版本是 id 最大的版本。
_Avoid_: Revision, Backup, History（指单个版本时）

**Context length**（上下文长度）:
随模型配置的单次请求 token 上限：平台读 `AI_CONTEXT_TOKENS`，Provider settings 可选填写，默认都是 500 000。Import 与 Chat 调用 Provider 前按它检查请求是否放得下；Chat 放不下时先总结早期对话或隐藏未选中节点的备注，仍放不下则拒绝。
_Avoid_: Context window, Token limit, Max tokens（指输出上限时）
