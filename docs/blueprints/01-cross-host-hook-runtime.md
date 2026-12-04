# 01 · 跨宿主 Deterministic Policy & Hook Runtime（+ 回放测试 Harness）

## 一、背景与真实痛点

同时使用 Claude Code、Codex、Antigravity（AGY）和 Pi/Cindy 时，确定性防线目前分散在各端的胶水脚本里：

1. **事件与字段契约分裂**：各家对 `PreToolUse`、`PostToolUse`、`Stop` 的 JSON 字段命名、退出码语义、阻断/改写协议各自为政。
2. **正则匹配天然脆弱**：用正则表达式扫描一整行 shell 字符串判断目标仓库或读写意图，极易出现「只读步骤污染写步骤」「普通命令被误拦弹确认」「标题文本误触发规则」等缺陷。
3. **进程启动开销高**：每次工具调用拉起一次 Python 解释器（实测常规路径 P95 约 `13ms`，复杂路径可达 `31~54ms`），高频工具链下累积延迟明显。
4. **缺少离线回放 Harness**：改一条策略只能靠人工构造几条单测 JSON，无法用宿主真实产生的事件轨迹批量压测误杀率与漏拦率。

## 二、核心设计目标

做一个**无 UI、亚 5ms 延迟、跨宿主统一策略内核（单二进制 CLI）**，配套宿主薄适配器和离线回放评测集。

```text
Claude Code / Codex / AGY / Pi 宿主原始 Hook JSON
    ↓ 极薄 Adapter（只做字段归一）
Canonical Event IR（tool / args / cwd / repo / invocationMeta）
    ↓
Shell AST 与路径规范化解析器（拆分复合命令、逐条判定读写边界与真实 git remote）
    ↓
确定性策略引擎（Allow / Ask / Deny / RewriteArgs / RedactOutput）
    ↓
宿主原生响应格式 + 结构化审计日志（可回放 Trace）
```

## 三、关键模块拆分

1. **Canonical Hook IR（规范事件中间表示）**
   - 统一表达：`PreTool`、`PostTool`、`PreTurn`、`PostTurn`、`Stop`。
   - 明确区分「指令执行路径 `effective_cwd`」与「工作区候选列表 `workspace_roots`」，禁止两者互相覆盖。
2. **Command AST Analyzer（命令行语法树分析）**
   - 替换整行正则：识别管道（`|`）、链式命令（`&&` / `;`）、子 shell（`sh -c`）与重定向目标。
   - 逐子命令判定风险等级与目标仓库归属（例如 `gh issue create` 只看该子命令显式 `-R` 或执行目录，不被前面 `gh pr view` 污染）。
3. **Policy Compiler & Budget Gate**
   - 声明式规则文件编译为内存策略表，保证冷启动 + 判定耗时 `< 5 ms`（优先 Rust 或 Go 实现）。
4. **Record & Replay Harness（核心护城河）**
   - `record` 模式无感录制真实会话中宿主发来的原始 stdin 事件。
   - `replay --bench` 离线批量重放历史事件集，输出：
     - 误拦率（False Positive：普通只读命令被误判 `ask`/`deny`）
     - 漏拦率（False Negative：已知高危路径逃逸）
     - P50 / P95 / P99 延迟回归对比。

## 四、非目标（严格剪枝）

- 不做 Web 控制台或配置管理后台。
- 不替宿主管理大模型对话循环。
- 不在规则层用 LLM 做同步审批（避免把 `<5ms` 确定性防线拖成秒级不确定等待）。

## 五、待拍板问题

1. 首版实现语言选 **Go**（构建快、生态与现有 CLI 兼容好）还是 **Rust**（极致冷启动与内存安全）？
2. 第一批 Golden Replay Trace 直接从哪个宿主采样（AGY + Codex 优先）？
