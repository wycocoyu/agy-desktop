# AGY Desktop

基于 `agy acp` 内核打造的一体化 AGY 桌面端与 Harness 工程工作站。

## 运行 MVP

使用 Node.js 24。先在本机完成官方 `agy` 登录，再从仓库根目录执行以下命令。项目没有 npm 运行依赖。

```sh
node --test
npm start
```

打开 [本机控制台](http://127.0.0.1:4780/)，选择工作区并新建会话。首次运行默认挂载本机安装的 agy-fast。尚未安装时，可以在新建会话前关闭右侧开关。已初始化 CodeGraph 的项目使用符号检索，其他项目优先读取 `CODE_WIKI.md`，其次读取 `README.md`。

网关以当前用户身份运行。保持网关进程运行，即可关闭浏览器并继续接收本机 Bot 任务。启动参数、审批接口、接力行为和验收凭据见[阶段 2 交付报告](docs/2026-12-03-mvp-delivery.md)。

## 核心定位与期望

不重造模型接入与底层工具执行，底层直接复用官方 `agy acp --stdio`，上层统一集成：

1. **内置 `agy-fast`**：启动会话时自动通过 `--ide-mcp-port` 或内置 MCP 注入批量搜索、读写、编辑与校验能力，减少轮次浪费。
2. **内置 `AGY Dashboard`**：复用 `/Users/mac/Code/antigrative-dashboard` 的统计思路，原生可视化上下文构成、Token 速率、缓存命中率、剩余额度与外部 Compact/接力。
3. **内置 Bot 与自动化**：飞书 / IM 机器人与定时巡检共用同一套本地后台网关，桌面端关闭窗口后后台仍可接单跑任务。
4. **Harness 与 Code Wiki 工程**：
   - 上下文与缓存保护（水位监控、外部无损接力重启、读图/长日志子会话隔离）。
   - 知识与检索前置（自动挂载 Code Wiki / `codegraph` / `powercontext` 按需注入）。
   - 确定性验证护栏（改后强制单测/构建卡点、Two-Strike 熔断、Worktree 隔离）。

## 首轮技术探底问题（待 Codex 评估）

1. **ACP 协议与数据能力实测**：实测本机 `agy acp --stdio`（v1.5.23）在真实对话轮次中的 JSON-RPC 通知与本地轨迹存储，确认能否拿到准确的 Token、Cache 命中、模型切换与额度数据来支撑 Dashboard。
2. **Harness 注入实测**：实测 `--ide-mcp-port`、`embeddedContext`、`_meta.antigravity.systemPrompt.append` 以及 `session/new` / `resume` / `fork` 的实际行为与限制。
3. **架构选型**：评估「本地常驻网关（Node.js / Rust）+ Web UI + 轻量桌面壳（Tauri/Electron）」的最小可行骨架，以及哪些模块可以直接复用 `/Users/mac/Code/antigrative-dashboard` 与 `~/.gemini/config/plugins/agy-fast`。
4. **合规与边界**：明确哪些优化只能在 ACP 外围做，避免触碰官方安装包修改、请求拦截或高封号风险项。

## 后续演进蓝图与路线图（Harness / Sandbox / Context）

演进阶段与底层 Runtime 优化点见 [`ROADMAP.md`](ROADMAP.md)，详细架构设计见 [`docs/blueprints/`](docs/blueprints/README.md)：

- [跨宿主 Hook 与策略运行时（&lt;5ms AST + Replay）](docs/blueprints/01-cross-host-hook-runtime.md)
- [预算感知上下文编译器与缓存检查器](docs/blueprints/02-context-compiler-and-cache-linter.md)
- [沙箱隔离与 Worktree 任务胶囊底座](docs/blueprints/03-execution-sandbox-and-worktree-harness.md)
- [AGY Desktop 与 Pi 上下文工程融合方案](docs/blueprints/04-agy-desktop-and-pi-context-fusion.md)
