# 04 · AGY Desktop 与 Pi 上下文工程融合方案

## 一、已有底座盘点（`/Users/mac/Code/agy-desktop`）

本地已具备可运行 MVP（Node.js 24 零外部依赖，`node --test` 19/19 通过），当前已实现：

1. **ACP 网关与会话池（`src/gateway/pool.js`）**：基于 `agy acp --stdio --process-per-session --include-default-customizations=false` 管理建会话、恢复、回放、分支、取消、模型切换与权限审批。
2. **内置 `agy-fast`（`src/gateway/settings.js`）**：建会话自动挂载本地 `agy-fast` stdio MCP，支持工具子集限制。
3. **Dashboard（`src/harness/dashboard.js`）**：追踪 `inputTokens`、`outputTokens`、`thoughtTokens`、`cachedReadTokens`、`cachedWriteTokens`、`cacheRatio`、`waterline` 与 `tokensPerSecond`。
4. **基础 Harness（`src/harness/context.js`）**：`wikiContext`（CodeGraph / `CODE_WIKI.md` / `README.md` 前置注入）与极简版 `makeHandoff`（`goal` / `facts` / `evidence` 手动/阈值接力）。

## 二、AGY 协议边界与 Pi 扩展能力对照

对照 `pi-mono` 扩展体系与 AGY 官方 Hooks / `agy acp` 实测结果，必须明确区分「能直接做」与「闭源协议限制做不到」的部分：

| Pi 原生能力 | AGY 是否支持直接照搬 | AGY 上的实际替代落地点 |
|---|---|---|
| `pi.on("context")`（发送前删改 `messages[]`） | **不支持**（`agy acp` 与 Hooks 均不暴露可写的历史消息数组） | 通过结构化换乘新会话 + 控制前置注入预算间接实现 |
| `pi.on("tool_result")`（工具结果进上下文前裁剪） | **支持等效机制** | 通过 AGY `PostToolUse.overwriteResult` 在结果进历史前截断与落盘引用 |
| `pi.on("session_before_compact")`（自定义压缩器） | **不支持直接拦截原生 `/compact`**（AGY 无 `PreCompact` 钩子） | 由 `agy-desktop` 在外部读取 `.db` / `transcript.jsonl` 生成结构化摘要并自动 `session/new` 换乘 |
| `pi.on("before_agent_start")`（按需改写系统提示） | **部分支持** | `session/new` 支持 `_meta.antigravity.systemPrompt.append`；运行中慎用 `PreInvocation` 动态注入以免击穿缓存 |

## 三、AGY Desktop 融合改造四大重点

1. **Tool Output Pre-Trimmer（把 Pi `tool_result` 裁剪搬进 AGY）**
   - 接入 `PostToolUse.overwriteResult`（或封装内置执行工具）：当命令输出或文件读取超过阈值（如 `> 8KB` 或 `> 150` 行），自动把完整原文落盘到会话 scratch 目录，仅向模型返回「首尾关键片段 + 失败摘要 + 可按行回读路径」。
   - 从源头把单轮上下文膨胀压下来，大幅延后触发 AGY 原生黑盒压缩的时机。
2. **Upgraded External Compactor（升级极简 `makeHandoff`）**
   - 现状缺陷：`src/harness/context.js` 的 `makeHandoff` 仅拼接人工确认的 `goal/facts/evidence`，实测容易丢失运行中产生但未手动标记的修改细节。
   - 改造方案：利用已知本地路径 `~/.gemini/antigravity-cli/conversations/<sessionId>.db` 与 `transcript.jsonl`，在水位达到阈值（或用户触发接力）时：
     - 抽取近期改动文件列表、已运行命令与真实退出码、报错堆栈摘要、未决分支；
     - 可选调用低成本模型（如 Flash）按固定 6 段 Schema 生成高密度摘要包，并附带原会话只读检索指针；
     - 通过 `agy acp` 自动 `session/new` 静默换乘并更新网关路由，彻底绕过 AGY 原生 `compact` Bug。
3. **Cache-Aware Context Budget（改造 `wikiContext` 与注入策略）**
   - `wikiContext` 目前无条件截断 `12,000` 字符注入，后续改为与 `dashboard.js` 剩余窗口与缓存比率联动：
     - 仅在 `session/new` 时写入稳定前缀或首轮 `resource` 块，避免多轮重复改写系统提示导致 `cachedReadTokens` 归零。
4. **挂接 01 + 03 的策略与沙箱执行层**
   - 把 `agy-desktop` 作为 01（AST 策略钩子）与 03（Worktree + `srt` 沙箱）的第一个真实桌面/网关落地宿主，使规则约束从「`presets` 纯文本提示」升级为「网关 + Hook + 沙箱物理强制执行」。

## 四、AGY ACP + Pi RPC 双引擎合规融合与生态定位

1. **严守合规红线（禁止反代官方端侧凭据）**
   - 严禁通过抓包、反代或篡改客户端安装包的方式把消费级端侧配额套给 `pi` 使用（高封号风险，且违背本仓安全边界）。
   - `pi` 侧如需使用 Gemini 模型，统一走 `pi-mono` 官方原生 Provider（`google` API Key 或 `google-vertex` Vertex AI）或合法自有路由网关，零封号风险。
2. **`agy-desktop` 升级为双执行内核网关**
   - 网关层同时支持官方 `agy acp --stdio` 与开源 `pi --mode rpc`（或 TypeScript SDK）两种会话引擎。
   - **上层共享同一套 Harness 底座**：Dashboard 指标统计、Worktree 隔离租约、`srt` 沙箱执行、AST 策略拦截、Tool Output Pre-Trimmer 与 Task Capsule 交接层全部复用。
   - **跨引擎接力能力**：当 `agy acp` 会话接近上下文上限或遇到原生压缩退化时，可直接导出结构化 Task Capsule，在同一 Worktree 上无缝切换至 `pi --mode rpc` 引擎继续执行（`pi` 侧可原生运行 `context` 裁剪、`tool_result` 与 `session_before_compact`）。
3. **对齐 `pi.dev/packages` 生态的差异化出货**
   - 社区已有 `billion-context`、`context-mode`（沙盒 + FTS5 压缩）、`pi-deltabox`（沙盒 Diff 会话）与 `cc-safety-net`（命令拦截 Hook），不重复造同质化单点插件。
   - 重点把「Worktree 租约 + AST 命令策略 + 进程树清剿与物理凭证 + 跨引擎 Task Capsule」抽成标准 `pi-package`，同时服务 `agy-desktop` 与 `pi` 开源社区。

## 五、演进落地顺序

- 在本仓 `src/harness/` 与 `src/gateway/` 内逐步把 01（AST 策略钩子）、03（Worktree + `srt` 沙箱）、04（结果裁剪 + 结构化 Capsule）落地，并用真实轨迹回归测试集验收。
