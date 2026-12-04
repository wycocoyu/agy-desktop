# 02 · Budget-Aware Context Compiler & Prefix Cache Linter

## 一、背景与真实痛点

上下文工程目前最大的工程矛盾是**静态文件拼接的两难**：

1. **全量常驻撑爆上下文**：把所有团队规范、工作手册、技能描述塞进根 `AGENTS.md` / `CLAUDE.md`，导致上下文冗长、模型注意力分散。
2. **手工瘦身导致关键约束不可达**：把根指令从 13KB 压到 5KB 并改写为按需指针后，实际执行中主会话在非显式分支下很容易漏读细则或丢失关键子参数。
3. **动态注入击穿 Prefix Cache**：在 `PreInvocation` 或每轮 Prompt 头部插入动态变化的时间戳、状态片段或临时提醒，会导致上游 KV Prefix Cache 失效，首字延迟与 Token 成本成倍放大。
4. **多场景与多宿主串味**：同一台电脑可能同时承担高纪律研发任务与轻量个人对话，另外不同模型家族（Claude vs GPT/Codex）对提示词措辞与长度的敏感度不同。

## 二、核心设计目标

把「人工维护和裁剪 Markdown 规则」升级为**确定性的上下文编译器（Context Compiler）与缓存稳定性测试器（Cache Linter）**。

```text
规则源码树（全局底线 / 语言细则 / 场景包 / Skills / MCP 声明）
    ↓ 带元数据标签（scope, trigger_ast, priority, cache_tier, target_host）
DAG 依赖图与预算求解器（按仓库类型 + 任务类别 + 模型预算窗口编译）
    ↓
三段式稳定输出（Immutable Prefix | Session-Pinned Context | Ephemeral Turn Tail）
    ↓
Cache & Reachability Linter（静态检查规则可达性 + 轨迹回放验证 Prefix Cache 命中率）
```

## 三、关键模块拆分

1. **三段式缓存分层契约**
   - **L0 Immutable Prefix（绝对稳定前缀）**：公共底线与工具 Schema，跨轮字节级不变，确保 90%+ Prefix Cache 命中。
   - **L1 Session-Pinned Context（会话级挂载）**：按工作目录、Git 仓属性、任务角色在 `SessionStart` 确定，会话期内不随意改写头部。
   - **L2 Ephemeral Tail（尾部注入）**：仅当前轮必须看到的动态状态或检索摘录，严格放进消息尾部，禁止插在系统提示前缀中。
2. **Reachability & Conflict Linter（规则静态/轨迹体检）**
   - 检测瘦身后的指针是否形成「死链」或「触发条件与实际任务分布不匹配」。
   - 检测不同文件间是否存在相互冲突的硬指令。
   - 检测在途多轮轨迹中，哪一次动态注入导致 `cachedReadTokens / input` 骤降或 `cachedWriteTokens` 激增。
3. **Host-Specific Target Emitter（按端编译输出）**
   - 针对 Claude、Codex、AGY、Pi 各自的能力边界输出最优切片（例如不支持按需加载 MCP 工具的宿主自动做工具集裁剪）。

## 四、可度量验收标准

- **Prefix Cache 保真度**：在连续 10 轮真实工具调用轨迹中，除首轮外平均输入缓存命中率不低于 `85%`。
- **规则压缩比与召回率**：根入口体积压控在预算上限内，同时核心工程门禁在回归测试集上的触达率达到 `100%`。

## 五、非目标（严格剪枝）

- 不替代向量数据库或 RAG 引擎（记忆检索继续交给 `OpenViking` / `PowerContext` / `CodeGraph`）。
- 不做富文本 Wiki 编辑器。
