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

## 四、后续协同策略

- 保留 `/Users/mac/Code/agy-desktop` 独立运行与演进，先在本蓝图仓沉淀统一架构设计、接口契约与评测指标。
- 蓝图对齐后再按模块将 01/03 底座接入 `agy-desktop/src/harness/` 与跨端适配层。
