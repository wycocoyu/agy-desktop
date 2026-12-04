# Roadmap · AGY Desktop & Agent Execution Harness

本项目现阶段已经完成 MVP 底座（`agy acp` 会话池、内置 `agy-fast`、`Dashboard` 指标与 `node:sqlite` 持久化队列，`node --test` 19/19 通过）。

后续路线坚持**复用开源界已有成熟单点原语、只啃真正缺的 Runtime 调度与上下文状态闭环**，分四阶段推进：

## Phase 1 · 上下文护城河与无损换乘（近期最痛）

- **目标**：绕开闭源宿主原生 `compact` 黑盒退化，大幅延后水位触顶。
- **核心改动**：
  1. **Tool Output Pre-Trimmer**：接入 `PostToolUse.overwriteResult`（或封装本地工具返回），超长输出自动落盘只返回摘要与行范围指针（若直接复用外部工具输出裁剪器，可对接 `context-mode` SQLite FTS5 索引模式）。
  2. **Structured External Compactor**：升级 `src/harness/context.js` 的 `makeHandoff`，从 AGY 本地 `.db` 与 `transcript.jsonl` 自动抽取改动文件、命令退出码、报错栈与未决分支，生成 6 段结构化摘要并自动 `session/new` 换乘。
  3. **Cache-Aware Budget**：改造 `wikiContext` 与规则注入，严格拆分「稳定前缀（L0/L1）」与「尾部动态注入（L2）」，防止每轮变动击穿 Prefix Cache。

## Phase 2 · 双引擎网关与跨引擎 Task Capsule（中期差异化壁垒）

- **目标**：打破单宿主闭源边界，建立可审计、可迁移的任务状态机。
- **核心改动**：
  1. **Pi RPC 第二后端**：`src/gateway/pool.js` 增加 `pi --mode rpc` 适配，正规接入 Gemini（`google` / `google-vertex`）或本地合规网关，严禁任何抓包反代端侧凭据行为。
  2. **Task Capsule 协议**：定义引擎无关的任务状态胶囊（目标、Worktree diff/patch、已验命令退出码收据、未决失败点），支持 `agy acp` 与 `pi --mode rpc` 一键互相接力同一个 Worktree。

## Phase 3 · 底层 Runtime 执行硬隔离与并发收尾（底层系统工程）

- **目标**：把提示词纪律下沉成不可绕过的 OS 级与进程级执行底座，避免与已有开源单点包重复造轮子。
- **集成与自研分工**：
  - **可复用外部底座**：破坏性命令 AST 拦截优先参考/接入 `kenryu42/cc-safety-net`；OS 级进程与代理隔离优先基于 `anthropics/sandbox-runtime (srt)` 或 `delta-box/deltabox-lite`（Seatbelt + APFS / Landlock）。
  - **本仓自研核心 Runtime**：
    1. **Worktree Lease Manager**：任务级独立 `git worktree` 租约与写锁，物理禁止任何代理直接写宿主 `main`/`master`。
    2. **Process-Tree Reaper（PGID 看门狗）**：给每次命令分配独立进程组，超时、取消或崩溃时确保子孙后台进程全量回收并释放占用端口。
    3. **Credential Proxy & Redactor**：工具子进程无明文环境变量，通过代理按域注密并在返回阶段做输出脱敏。
    4. **SQLite WAL 租约与幂等重启恢复**：把当前重启标 `interrupted` 升级为带检查点水位的安全续跑与并发写锁调度。

## Phase 4 · Runtime 观测与离线回放压测 Harness（可验证护城河）

- **目标**：所有策略改动、注入裁剪和压缩算法都有确定性跑分与回归基线。
- **核心改动**：
  1. **Prefix Cache 归因器**：结合 `dashboard.js` 与 `transcript.jsonl`，自动定位哪一轮工具或系统注入导致 `cachedReadTokens / input` 掉档或 `cachedWriteTokens` 暴涨。
  2. **Record & Replay Bench Harness**：录制真实 ACP / RPC 事件流做离线回放，量化策略误拦率、漏拦率、Hook 延迟 P95 与压缩后任务续接准确率。
  3. **标准 `pi-package` 拆分**：将「Worktree 租约 + PGID 看门狗 + Task Capsule + Replay Harness」独立抽包，发布至 `pi.dev/packages` 生态。

## 明确不做（Anti-Goals）

- 不做重型自研容器引擎或 MicroVM（直接用 `srt` / `deltabox-lite` / `OpenSandbox`）。
- 不做反代抓包绕过官方认证或修改闭源客户端安装包。
- 不做重型多租户 Web 看板平台（保持单用户本机网关 + 极简控制台）。
