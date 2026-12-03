# 任务 02：实现 AGY Desktop MVP（Node 网关 + 内置 Dashboard / agy-fast / Harness + Web UI + Bot 适配器）

收发双方：由 Antigravity (AGY) 派单给 Herdr `t73` Codex（`GPT-6.2-Astra`）。

基于你刚完成的 [2026-12-03-codex-feasibility.md](file:///Users/mac/Code/agy-desktop/docs/2026-12-03-codex-feasibility.md) 评估结论，现在进入正式实施阶段。请在 `/Users/mac/Code/agy-desktop` 内构建可运行、可测试的 **AGY Desktop MVP**。

## 架构与模块要求

1. **项目工程化（ESM / Node.js 24）**：
   - 初始化 `package.json`（MIT 协议，无重型框架依赖膨胀，优先 Node 原生 `http`/`node:test` + 轻量前端，保持代码简洁、深模块、低耦合）。
   - 如果复用 `/Users/mac/Code/antigrative-dashboard` 中的格式化/归一化逻辑，按 MIT 协议要求在 `THIRD_PARTY_NOTICES.md` 保留原作者版权声明。

2. **`src/gateway/`（ACP 网关与会话池）**：
   - 封装 `agy acp --stdio --process-per-session` 客户端管理器：支持 `initialize`、`session/new`、`session/load`、`session/resume`、`session/fork`、`session/prompt`、`session/cancel`、`session/set_config_option`（模型切换与重连校验）。
   - **原生内置 `agy-fast`**：建会话时自动通过 `session/new.mcpServers` 注入本机 `~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs`（支持按开关开启/关闭或限定工具集）。
   - **权限审批通道**：处理 `session/request_permission`，支持手动审批（回传给前端/Bot 等待确认）或策略控制（如只读自动放行/工作区内确认）。
   - **额度查询**：集成 `agy --settings '{"modelProvider":""}' usage --json` 定时/按需拉取账户剩余额度与重置时间。

3. **`src/harness/`（上下文与 Harness 工程）**：
   - **Dashboard 指标引擎**：基于 `usage_update`（上下文水位 `used/size`）与 `session/prompt.result.usage`（输入/输出/思考/缓存读取/写入）分别记账，计算实时缓存命中率与端到端生成速率，缺失字段显式返回 `null` / 不可用。
   - **Code Wiki / 知识前置注入**：支持在发问前调用本机 `codegraph`（若目录已初始化）或项目摘要索引，将检索结果通过 `embeddedContext`（`resource` 块）注入本轮 prompt，并在界面展示注入了哪些上下文。
   - **External Compact（外部无损接力）**：支持一键或达水位阈值触发接力——提取原会话 ID、目标、关键已确认事实与证据路径，创建新会话并通过 `_meta.antigravity.systemPrompt.append` 注入交接摘要。
   - **系统护栏提示**：支持可配置的 `systemPrompt.append` 规则预设（如 Two-Strike 熔断、改后必测要求）。

4. **`src/bot/`（IM Bot 网关骨架与事件去重）**：
   - 提供统一的本地消息接入层（HTTP Webhook + 适配器接口，含事件 ID 幂等去重队列与会话单轮排队锁），支持通过标准 JSON 消息驱动 `agy acp` 执行并返回进度/最终结果，方便后续直接对接飞书长连接或 Webhook。

5. **`src/web/`（AGY Desktop Web 控制台）**：
   - 提供简洁、现代、暗色/亮色自适应的本地 Web 控制台（由网关同进程托管，例如默认 `http://127.0.0.1:4780`）：
     - 左侧：项目/工作区管理、会话列表（支持新建、Resume、Fork、查看父子关系）。
     - 中间：实时流式对话区（含思考过程折叠、工具调用状态、权限审批弹窗/按钮）。
     - 顶部/右侧 **AGY Dashboard 面板**：实时显示当前模型切换、上下文水位进度条、本轮 Token 构成、缓存命中率、账户剩余额度、以及 **Harness 开关**（`agy-fast` 开关、`Code Wiki` 前置注入开关、一键 `External Compact` 接力按钮）。

6. **确定性测试与实跑验证**：
   - 在 `tests/` 编写完整的单元测试与集成测试（覆盖 ACP JSON-RPC 编解码、Dashboard 指标去重与缓存命中率计算、External Compact 交接生成、Bot 事件去重、Web API 路由）。
   - 所有测试必须使用 `node --test` 跑通（退出码 0），并启动本地服务验证 HTTP 接口健康检查与首页渲染。

完成后请将实施总结与测试结果写入 `/Users/mac/Code/agy-desktop/docs/2026-12-03-mvp-delivery.md`，并在终端输出：
`[产出] /Users/mac/Code/agy-desktop/docs/2026-12-03-mvp-delivery.md`
