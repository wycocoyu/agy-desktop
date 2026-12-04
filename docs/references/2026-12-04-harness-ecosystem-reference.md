# Agent Harness 生态同类开源项目与源码学习地图 Reference

- **核验日期**：2026-12-04
- **核验来源**：GitHub REST API（`gh api repos/<owner>/<repo>` 与目录实查）
- **使用原则**：不重造已有轮子，但按 **Sandbox / Runner & Guardrails / Runtime / Context / Memory / Eval & Replay** 六层梳理每个标杆仓库内部真实模块结构，方便直接按模块精读学习。

---

## 一、总览矩阵（按 Harness 六层分类）

| 层级 | 代表仓库 | Stars | 语言 | 协议 | 仓库地址 |
|---|---|---|---|---|---|
| **1. Sandbox** | `opensandbox-group/OpenSandbox` | ★18,159 | Go / Python | Apache-2.0 | https://github.com/opensandbox-group/OpenSandbox |
| **1. Sandbox** | `zerocore-ai/microsandbox` | ★9,315 | Rust | Apache-2.0 | https://github.com/zerocore-ai/microsandbox |
| **1. Sandbox** | `anthropics/sandbox-runtime` | ★7,406 | TypeScript | Apache-2.0 | https://github.com/anthropics/sandbox-runtime |
| **1. Sandbox** | `delta-box/deltabox-lite` | ★350 | Rust | Apache-2.0 | https://github.com/delta-box/deltabox-lite |
| **2. Runner & Guard** | `kenryu42/cc-safety-net` | ★2,173 | TypeScript | MIT | https://github.com/kenryu42/cc-safety-net |
| **3. Runtime** | `earendil-works/pi` | ★125,603 | TypeScript | MIT | https://github.com/earendil-works/pi |
| **3. Runtime** | `truefoundry/trueforge` | ★6,689 | TypeScript | MIT | https://github.com/truefoundry/trueforge |
| **4. Context** | `mksglu/context-mode` | ★34,796 | JavaScript | NOASSERTION | https://github.com/mksglu/context-mode |
| **5. Memory** | `thedotmack/claude-mem` | ★121,733 | TypeScript | AGPL-3.0 | https://github.com/thedotmack/claude-mem |
| **5. Memory** | `mem0ai/mem0` | ★70,059 | Python | Apache-2.0 | https://github.com/mem0ai/mem0 |
| **5. Memory** | `volcengine/OpenViking` | ★43,210 | Python | Apache-2.0 | https://github.com/volcengine/OpenViking |
| **5. Memory** | `akitaonrails/ai-memory` | ★16,765 | Rust | MIT | https://github.com/akitaonrails/ai-memory |
| **5. Memory** | `doobidoo/mcp-memory-service` | ★2,184 | Python | Apache-2.0 | https://github.com/doobidoo/mcp-memory-service |
| **5. Memory** | `oceanbase/powercontext` | ★2,030 | Python / Rust | Apache-2.0 | https://github.com/oceanbase/powercontext |

---

## 二、各层项目内部模块拆解与精读重点

### Layer 1 · Sandbox（物理隔离、网络代理、文件事务）

#### 1. `anthropics/sandbox-runtime`（`srt` · ★7,406 · TypeScript）
- **核心模块**（`src/sandbox/`）：
  - **OS 原生沙箱封装**：`macos-sandbox-utils.ts`（Seatbelt）、`linux-sandbox-utils.ts`（bubblewrap）、`generate-seccomp-filter.ts`（seccomp `AF_UNIX` 过滤）、`linux-violation-monitor.ts`、`windows-sandbox-utils.ts` / `mxc-sandbox-utils.ts`。
  - **网络与抗 DNS 重绑定代理**：`http-proxy.ts`、`socks-proxy.ts`、`tls-terminate-proxy.ts`、`mitm-ca.ts`、`mitm-leaf.ts`、`domain-pattern.ts`、`resolved-address-guard.ts`。
  - **凭证隔离与环境变量掩码（必学）**：`credential-sentinel.ts`、`credential-mask-env.ts`、`credential-mask-files.ts`、`body-substitution.ts`、`aws-sigv4.ts`。
- **学什么**：怎样用「占位符 + 本地 MITM/HTTP 代理替换真实请求头/请求体」，做到 Agent 子进程完全看不到真实 API Key，同时防 SSRF。

#### 2. `delta-box/deltabox-lite`（★350 · Rust）
- **核心模块**（`crates/deltabox-core/src/`）：
  - **Copy-on-Write 文件事务层（必学）**：`macos_cbcow/` + `macos_tree.rs`（Seatbelt + APFS 克隆）、`linux_cbcow.rs`（Landlock / seccomp + DeltaFS）、`windows_cbcow.rs`。
  - **事务与租约状态机**：`changeset.rs`、`checkpoint.rs`、`durable.rs`、`fence.rs`、`journal.rs`、`locks.rs`、`project_lease.rs`、`private_publish.rs`、`snapshot.rs`、`coordinator.rs`、`worker.rs`。
- **学什么**：如何把沙箱从「运行完就丢」升级为带 `diff / commit / abort` 的可回滚文件事务，以及 `project_lease.rs` / `fence.rs` 的多任务租约锁写法。

#### 3. `opensandbox-group/OpenSandbox`（★18,159 · Go / Python）
- **核心模块**（`components/` + `server/` + `kubernetes/`）：
  - `execd`（沙箱内执行守护进程与 `[qos.cgroup]` 隔离）、`egress`（出网策略 sidecar）、`ingress`、`nodeagent`、`e2b-shim`（兼容层）。
  - 提案目录 `oseps/` 记录了所有架构级演进设计（如 OSEP-0031 进程 QoS）。
- **学什么**：集群化沙箱的资源 QoS 隔离、K8s 池化调度状态机、sidecar 出网管控。

#### 4. `zerocore-ai/microsandbox`（★9,315 · Rust）
- **核心模块**（`crates/`）：
  - `runtime`、`agentd`、`filesystem`、`image`、`network`、`vsock`、`db`、`metrics-collector`、`protocol`、`testing`。
- **学什么**：基于 `libkrun` 的 MicroVM 隔离、`vsock` 宿客通信协议、镜像分层与轻量本地虚拟化控制面。

---

### Layer 2 · Runner & Guardrails（命令预检、脱敏与策略门禁）

#### 5. `kenryu42/cc-safety-net`（★2,173 · TypeScript · MIT）
- **核心模块**（`src/` 与 `src/core/`）：
  - `hosts/`（多宿主适配器：支持 Claude Code、Codex、Antigravity CLI、Pi 等）、`gate/`、`rules-manager/`。
  - `src/core/`：`shell/`（Shell 命令解析，识别 `bash -c` 与嵌套调用）、`git/`（危险 Git 动作识别）、`paths/`、`policy/`、`decision.ts`、`denial.ts`、`audit.ts`、`redaction.ts`、`budget.ts`。
- **学什么**：怎样不靠脆弱正则、而是按 Shell 语义和子命令拆解做跨宿主 `PreToolUse` 门禁，以及如何组织 `audit` + `redaction` + `rules-manager`。

---

### Layer 3 · Runtime（Execution Loop、持久化状态机、可编程工具）

#### 6. `earendil-works/pi`（`pi-mono` · ★125,603 · TypeScript · MIT）
- **核心模块**（`packages/`）：
  - `ai`（统一多模型接口，含原生 `google.ts` / `google-vertex.ts` 与流式工具协议）
  - `agent`（核心 ReAct 循环与状态事件流）
  - `coding-agent`（极简 TUI/RPC CLI、扩展钩子 `context` / `tool_result` / `session_before_compact`、`compaction.ts` 与 `branch-summarization.ts`）
  - `durable`（**必学**：`@earendil-works/pi-durable`，长任务状态持久化、崩溃恢复与无人值守保活）
  - `codemode`、`chord`、`mcp`、`evals`、`telemetry`、`schema`
- **学什么**：极简核心 + 强扩展点设计哲学；重点精读 `coding-agent/src/core/compaction/` 与 `packages/durable/`。

#### 7. `truefoundry/trueforge`（★6,689 · TypeScript · MIT）
- **核心模块**（`packages/` 与 `python/`）：
  - `trueforge-core`、`trueforge-sdk`、`trueforge-ui`、`assistant-ui-runtime`、`benchmark/`。
- **学什么**：工业级全栈 Harness 的工具延迟加载（Deferred Tool Schemas）、大结果卸载、子 Agent 委派与自动压缩编排方式。

---

### Layer 4 · Context Engineering（窗口控制、大输出卸货、检索压缩）

#### 8. `mksglu/context-mode`（★34,796 · JavaScript）
- **核心模块**（`src/` 与 `src/core/`）：
  - `adapters/`（多宿主适配）、`setup/`、`prompt/`。
  - `src/core/`：`hooks/`、`sandbox/`、`store/`（SQLite FTS5 索引）、`index/`、`compaction/`、`journal/`、`lifecycle/`、`policy/`、`tools/`（`ctx_search`、`ctx_batch` 等）。
- **学什么**：怎么在工具输出进入模型窗口前做「拦截 → 沙箱分片索引 → 仅回注检索摘要」，把 90%+ 原始日志挡在上下文之外。

---

### Layer 5 · Memory（长期跨会话/跨设备记忆与交接）

#### 9. `akitaonrails/ai-memory`（★16,765 · Rust · MIT）
- **核心模块**（`crates/`）：
  - `ai-memory-core`、`ai-memory-hooks`、`ai-memory-store`、`ai-memory-wiki`（Git 管理的纯 Markdown 真源）、`ai-memory-workstream`（跨 CLI / 跨设备单次认领 Handoff 协议）、`ai-memory-consolidate`（零 LLM 衰减与事实压缩）、`ai-memory-llm`（可选空闲整理）、`ai-memory-mcp`、`ai-memory-web`。
- **学什么**：**最推荐精读的记忆与接力仓**，重点看 `hooks` + `workstream` + `consolidate` 如何做到默认零 LLM 调用实现隐私脱敏与跨机器、跨工具（Claude Code → Codex）接续。

#### 10. 其他跨设备/中心化记忆代表仓（按需对照）
- **`thedotmack/claude-mem`（★121,733 · TypeScript）**：看 `src/core/`、`storage/`、`supervisor/`、`integrations/` 如何做多宿主会话捕获与本地 SQLite+向量索引。
- **`volcengine/OpenViking`（★43,210 · Python）**：看 `viking://` 虚拟上下文文件系统、异步任务队列与服务端集中记忆抽取。
- **`oceanbase/powercontext`（★2,030 · Python/Rust）**：看 `gateway/`（Rust 网关与回放清洗）和 `core` 的 Scope/Peer 隔离治理。
- **`mem0ai/mem0`（★70,059 · Python）** & **`doobidoo/mcp-memory-service`（★2,184 · Python）**：典型中心化远程向量/图谱服务模式，所有机器共用远程端点。

---

### Layer 6 · Eval & Replay（评测与轨迹回放）

- **参考入口**：`earendil-works/pi` 下的 `packages/evals` 与 `packages/coding-agent/test/`（含 `compaction-extensions.test.ts`、`session-context-edit.test.ts`），以及 `truefoundry/trueforge` 的 `benchmark/`。
- **本仓定位**：在 `agy-desktop`（`fixtures/fake-acp.mjs` 起步）补全真实 ACP/RPC 轨迹录制、策略误拦压测与 Prefix Cache 命中归因测试套件。
