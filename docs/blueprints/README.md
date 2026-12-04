# Agent Harness Blueprints

面向 Coding Agent 的底层执行底座、上下文工程与沙箱运行时设计蓝图集合。

核心原则：**不做大而全的看板壳子，不重复造底层容器/LLM 轮子**，只啃现有多 Agent 工作流里真正卡住生产力与可靠性、且必须下沉为确定性软件系统的四块底座。

## 同类开源项目对照与差异化边界（2026-12-04 实查）

完整 Stars、协议与机制拆解见 [`docs/references/2026-12-04-harness-ecosystem-reference.md`](../references/2026-12-04-harness-ecosystem-reference.md)：

| 开源项目 | Stars | 它已经做了什么 | 本仓边界（不重造轮子，主攻它没做的 Runtime 层） |
|---|---|---|---|
| [`kenryu42/cc-safety-net`](https://github.com/kenryu42/cc-safety-net) | ★2,173 | 跨 Claude / Codex / AGY / Pi 的命令语义预检 Hook，拦破坏性 Git / `rm` / 敏感文件读取 | 直接参考或集成其拦截规则，本仓聚焦**跨命令进程组看门狗（PGID Reaper）+ 运行凭证收集 + 回放基准** |
| [`mksglu/context-mode`](https://github.com/mksglu/context-mode) | ★34,796 | 拦截工具输出写入本地 SQLite FTS5，避免大输出撑爆多端上下文 | 复用其「原文落盘 + 检索回读」范式，本仓补上 **Prefix Cache 稳定性归因 + 结构化换乘（External Compact）** |
| [`delta-box/deltabox-lite`](https://github.com/delta-box/deltabox-lite) | ★350 | 基于 macOS Seatbelt+APFS / Linux Landlock 的轻量事务沙箱，支持 `diff / commit / abort`（含 `pi-deltabox`） | 可作为 OS 文件沙箱后端，本仓主攻**多 Agent Worktree 租约调度、端口/进程回收与跨引擎 Task Capsule** |
| [`truefoundry/trueforge`](https://github.com/truefoundry/trueforge) | ★6,688 | 从零构建完整开源 Agent Loop（延迟工具加载、文件卸载、子 Agent 与压缩） | 它是独立全栈 Loop 框架；本仓不重造 Loop，专注**现有顶级闭源/开源客户端（`agy acp` + `pi --mode rpc`）之上的受控执行与状态胶囊网关** |

## 蓝图索引

| 文档 | 方向定位 | 解决的核心痛点 | 与现有底座的关系 |
|---|---|---|---|
| [01-cross-host-hook-runtime.md](01-cross-host-hook-runtime.md) | 跨宿主 Hook 与策略运行时 | 各端 Python/TS 钩子分裂、正则误判、30~50ms 启动抖动、无回放测试集 | 统一适配 Claude / Codex / AGY / Pi 的 PreToolUse/PostToolUse/Stop |
| [02-context-compiler-and-cache-linter.md](02-context-compiler-and-cache-linter.md) | 预算感知上下文编译器与缓存检查器 | 根指令瘦身后细则漏读、多场景规则串味、动态注入击穿 Prefix Cache | 取代纯手工裁剪 `AGENTS.md` / `CLAUDE.md`，对接缓存指标校验 |
| [03-execution-sandbox-and-worktree-harness.md](03-execution-sandbox-and-worktree-harness.md) | 沙箱隔离与 Worktree 任务胶囊底座 | 并发改代码踩主分支、孤儿进程与端口残留、密钥暴露、跨机续跑靠文本交接 | 站在 `srt`/OS 沙箱之上，把策略编译、Worktree 租约、证据链与跨端胶囊焊成闭环 |
| [04-agy-desktop-and-pi-context-fusion.md](04-agy-desktop-and-pi-context-fusion.md) | AGY Desktop 与 Pi 上下文裁剪融合方案 | AGY 原生 `compact` 黑盒多 Bug、长工具输出撑爆水位、手工 `makeHandoff` 丢细节 | 基于本地已有 `agy-desktop`（`agy acp` + `agy-fast` + `dashboard.js`）做原生可落地的增强 |

## 融合演进路线建议

四份蓝图不是四个互不相干的新仓，建议按一条主线逐步合流：

```text
Stage 1：在现有 agy-desktop 上先落地 04（PostToolUse 结果裁剪 + 基于轨迹的自动结构化 Compact）
    ↓
Stage 2：抽出 01 + 03 的最小执行内核（AST 命令策略 + Worktree 租约 + srt 沙箱 + 进程树清剿）
    ↓
Stage 3：接入 02 的上下文预算编译与 Prefix Cache Linter，并用真实轨迹建立 Replay 回归基准
```
