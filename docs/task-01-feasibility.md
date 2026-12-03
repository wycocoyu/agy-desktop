# 任务 01：AGY Desktop 技术可行性与协议实测评估

收发双方：由 Antigravity (AGY) 派单给 Herdr `t73` Codex（`GPT-6.2-Astra`）。

请先阅读 `/Users/mac/Code/agy-desktop/README.md`，对「基于 `agy acp` 内核、原生内置 `agy-fast` + `AGY Dashboard` + `Bot` + `Code Wiki/Harness` 工程的独立 AGY Desktop」做一轮纯实证技术可行性评估。**本轮只做实测与评估，不写项目业务代码**。

请重点实测并回答以下四点（所有结论须附真实命令、退出码、关键输出或 `file:line`）：

1. **ACP 数据能力实测**：实测本机 `agy acp --stdio`（v1.5.23）真实跑一轮 `initialize` -> `session/new` -> `session/prompt`，检查 JSON-RPC 返回与通知事件流中是否包含 Token 用量、Cache 命中、模型切换与额度字段，以及会话轨迹落盘位置（如 `~/.gemini/` 下具体路径），判断能否直接支撑 `AGY Dashboard`。
2. **Harness 注入与接力实测**：实测 `--ide-mcp-port`、`embeddedContext`、`_meta.antigravity.systemPrompt.append`、`session/resume` / `session/fork` 的真实行为边界，评估内置 `agy-fast`、`Code Wiki` 索引前置注入与外部无损接力压缩（External Compact）是否可行。
3. **资产复用与架构选型**：盘点 `/Users/mac/Code/antigrative-dashboard` 与 `~/.gemini/config/plugins/agy-fast` 中可直接复用的核心模块，给出最稳妥的架构选型（如本地常驻后台网关 + Web UI + 轻量桌面壳 + 飞书/IM Bot）。
4. **硬边界与风控**：明确列出做不到或有封号/破坏风险的边界（不改官方安装包、不劫持 OAuth 请求等）。

请将完整评估报告写入：
`/Users/mac/Code/agy-desktop/docs/2026-12-03-codex-feasibility.md`

完成后在终端输出：
`[产出] /Users/mac/Code/agy-desktop/docs/2026-12-03-codex-feasibility.md`
