# Agent Harness 生态同类开源项目 Reference

- **核验日期**：2026-12-04
- **核验来源**：GitHub REST API（`gh api repos/<owner>/<repo>` 实时拉取）

## 1. 同类项目 Stars、语言与仓库信息

### 1.1 Harness、安全门禁、工具裁剪与沙箱

| 项目 | Stars | 最近推送 | 语言 | 协议 | 仓库地址 |
|---|---|---|---|---|---|
| `mksglu/context-mode` | ★34,796 | 2026-12-04 | JavaScript | NOASSERTION | https://github.com/mksglu/context-mode |
| `truefoundry/trueforge` | ★6,688 | 2026-12-04 | TypeScript | MIT | https://github.com/truefoundry/trueforge |
| `kenryu42/cc-safety-net` | ★2,173 | 2026-12-03 | TypeScript | MIT | https://github.com/kenryu42/cc-safety-net |
| `delta-box/deltabox-lite` | ★350 | 2026-12-02 | Rust | Apache-2.0 | https://github.com/delta-box/deltabox-lite |

### 1.2 跨设备与跨宿主 Agent 记忆

| 项目 | Stars | 最近推送 | 语言 | 仓库地址 | 核心机制 |
|---|---|---|---|---|---|
| `thedotmack/claude-mem` | ★121,733 | 2026-12-04 | TypeScript | https://github.com/thedotmack/claude-mem | 本地 SQLite 捕获多端轨迹，靠导出或中心节点同步 |
| `mem0ai/mem0` | ★70,059 | 2026-12-04 | Python | https://github.com/mem0ai/mem0 | 云端 API 或自建集中向量库，靠同一 Key 跨机共享 |
| `volcengine/OpenViking` | ★43,210 | 2026-12-04 | Python | https://github.com/volcengine/OpenViking | 自托管上下文文件系统服务器，多端连同一服务端 |
| `akitaonrails/ai-memory` | ★16,765 | 2026-12-04 | Rust | https://github.com/akitaonrails/ai-memory | Rust 单服务 + Git 纯 MD 源，零 LLM 捕获压缩与跨 CLI 接力 |
| `doobidoo/mcp-memory-service` | ★2,184 | 2026-12-04 | Python | https://github.com/doobidoo/mcp-memory-service | 中心化 MCP / REST 记忆服务配图谱与合并 |
| `oceanbase/powercontext` | ★2,030 | 2026-12-04 | Python | https://github.com/oceanbase/powercontext | 中心上下文网关 + 跨宿主 Scope 绑定与隔离治理 |

## 2. 核心机制与 `agy-desktop` 差异化边界

### 1. `mksglu/context-mode`（★34,796）
- **定位**：本地优先的上下文省流插件与 MCP 服务，支持 Claude Code、Codex、Pi、OMP、OpenCode、Gemini CLI、Copilot CLI 等 11+ Agent。
- **核心做法**：通过宿主 Hook 在工具结果进入对话上下文前拦截，并将原始大输出落盘进本地项目级 SQLite FTS5，仅返回精简摘要与检索入口（`ctx_search`、`ctx_batch`）。
- **与本仓分工**：本仓不重造 FTS5 检索压缩器，重点补上 **Prefix Cache 稳定性归因** 与 **跨引擎结构化 Task Capsule 换乘**。

### 2. `truefoundry/trueforge`（★6,688）
- **定位**：MIT 协议开源 Agent Harness，覆盖模型调用 Loop、状态持久化、MCP、人工审批、沙箱与嵌入式 UI。
- **核心做法**：自带完整执行循环、延迟加载工具 Schema、超长结果卸载、子 Agent 委派与自动压缩，支持从 SQLite 单机扩展到 Postgres / Redis / K8s。
- **与本仓分工**：它是从零起一套独立 Agent Loop；本仓聚焦挂载在现有顶级客户端（`agy acp` 与 `pi --mode rpc`）之上的受控执行与状态胶囊网关。

### 3. `kenryu42/cc-safety-net`（★2,173）
- **定位**：面向 AI Coding Agent 的前置命令安全守卫，已原生支持 Antigravity CLI、Claude Code、Codex、Cursor、Pi 等十余个宿主。
- **核心做法**：在命令执行前解析语义，拦截破坏性 Git 操作（如 `git reset --hard`、`git push --force`）、高危 `rm -rf` 以及敏感凭据文件读取（防 `bash -c` 与参数混淆绕过）。
- **与本仓分工**：可直接参考或接入其预检守卫规则；本仓主攻执行期 **PGID 进程组看门狗、端口回收、Credential Proxy 按域注密与离线回放 Bench Harness**。

### 4. `delta-box/deltabox-lite`（★350）
- **定位**：Rust 编写的轻量 Agent 原生事务型文件系统沙箱（含 `pi-deltabox` 集成）。
- **核心做法**：直接映射 OS 原语（macOS `Seatbelt` + APFS 克隆、Linux `Landlock`/`seccomp` + DeltaFS），为 Agent 提供原生 `diff`、`commit`、`abort` 文件事务隔离。
- **与本仓分工**：可作为单会话底层文件沙箱后端；本仓主攻 **多 Agent Worktree 租约冲突仲裁、崩溃后断点检查点恢复与跨引擎 Task Capsule**。

### 5. `akitaonrails/ai-memory`（★16,765 · MIT · Rust）
- **定位**：跨 20+ 种 Coding CLI（Claude Code、Codex、Cursor、Gemini CLI 等）与跨设备的长期记忆及任务交接底座。
- **核心做法**：以 Git 管理的纯 Markdown Wiki 作真源（本地 DB 仅为派生索引），通过 Hook 静默捕获并经类型化隐私边界脱敏，默认零 LLM 调用即可做衰减与事实压缩，并通过 `ai-memory run` 实现带单次认领所有权的跨工具/跨机器 Handoff。
- **与本仓分工**：不重做中心记忆存储（现有 `OpenViking` / `PowerContext` / `ai-memory` 已覆盖），仅吸收其 **「零 LLM 结构化事实抽取 + 隐私边界脱敏 + 单次认领 Handoff 协议」** 融入 `agy-desktop` 的 Task Capsule 接力层。
