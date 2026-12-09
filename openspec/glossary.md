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
MindNode 的本地折叠显示状态；右键菜单用 折叠子节点 / 展开子节点 隐藏或恢复既有后代，不发起 AI 请求。与 `AI 生长 → 展开` 追加新子节点并消耗额度的 Grow 动作不同。
_Avoid_: 展开（裸用于折叠切换时）

**Grow**:
对选中 MindNode 的节点级 AI 动作，四种：展开、换个角度、精简、举例；协议值见 GrowAction。
_Avoid_: Expand（泛指时）, Generate（指节点级时）, Extend

**GrowAction**:
Grow 的四种线协议动作：`expand`（展开）、`reframe`（换个角度）、`condense`（精简）、`examples`（举例）。ai 与 map 各自声明该联合，线上值是共享契约。

**AiMode**:
AI 任务模式的联合：`generate`（Generate）或 `grow`（Grow）。对话式入口的范围留待 M5，当前不是 AiMode 取值。
_Avoid_: InteractionMode, EntryMode

**Generate**:
一次性生成：从用户输入的主题，为空 MindMap（主根无子节点、无浮动根）流式长出两层骨架；整次生成是一个撤销步骤。与节点级的 Grow 区分。
_Avoid_: Sprout, Seed, Grow（指一次性生成时）
