# Agent Harness 生态同类开源项目 Reference

- **核验日期**：2026-12-04
- **核验来源**：GitHub REST API（`gh api repos/<owner>/<repo>` 实时拉取）

## 1. 同类项目 Stars、语言与仓库信息

| 项目 | Stars | 最近推送 | 语言 | 协议 | 仓库地址 |
|---|---|---|---|---|---|
| `mksglu/context-mode` | ★34,796 | 2026-12-04 | JavaScript | NOASSERTION | https://github.com/mksglu/context-mode |
| `truefoundry/trueforge` | ★6,688 | 2026-12-04 | TypeScript | MIT | https://github.com/truefoundry/trueforge |
| `kenryu42/cc-safety-net` | ★2,173 | 2026-12-03 | TypeScript | MIT | https://github.com/kenryu42/cc-safety-net |
| `delta-box/deltabox-lite` | ★350 | 2026-12-02 | Rust | Apache-2.0 | https://github.com/delta-box/deltabox-lite |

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
