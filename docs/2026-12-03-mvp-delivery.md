# AGY Desktop MVP 交付报告

2026-12-03 · 本机 Node.js 24.22.3 · AGY 1.5.23 · agy-fast 0.3.4 · CodeGraph 1.6.3

**本地控制台已打通从提交任务、审批工具到查看结算的完整路径**。浏览器与 Bot 共用网关。一次真实读取在页面获准后返回文件和 Wiki 的两个独立标记，Dashboard 记录本轮消耗 59,710 Token，最终上下文占用 30,121 / 1,048,576。19 项原生测试通过，失败 0 项。[本地控制台](http://127.0.0.1:4780/)

## 启动与数据

从仓库根目录运行，无需安装 npm 依赖。首次使用前在官方 `agy` 中登录。默认复用本机已安装的 agy-fast，入口为 `~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs`。

```sh
node --test
npm start
```

网关只监听 `127.0.0.1`。默认端口为 4780，可用 `PORT` 修改。`AGY_WORKSPACE` 指定初始工作区，未配置时采用启动目录。`AGY_DESKTOP_DATA` 可指定状态目录，默认在 `~/.local/share/agy-desktop/gateway.db` 保存工作区、对话、交接、回合指标及 Bot 任务。网关使用 Node 自带的 SQLite，且同一状态目录只允许一个写入进程。

关闭浏览器后，可重新访问原地址继续查看任务。退出网关时，官方会话仍可按 ID 恢复。若网关异常退出，重启时将执行中的任务标为 `interrupted`，保留事件 ID 供来电方查账。服务由 `npm start` 启动，本轮未配置开机自启。

## 已交付的功能

| 入口 | 已实现 | 代码 |
|---|---|---|
| ACP 会话池 | 建立、恢复、回放、分支、发问、取消和选模型 | [会话池](../src/gateway/pool.js) |
| MCP 与审批 | 自动挂载、工具子集、单次同意或拒绝 | [挂载设置](../src/gateway/settings.js) |
| Dashboard | 水位、回合用量、缓存占比、端到端速率、额度 | [指标引擎](../src/harness/dashboard.js) |
| Harness | 索引注入、规则预设、手动及阈值接力 | [上下文与交接](../src/harness/context.js) |
| Bot | 本地 Webhook、适配器、持久化去重、进度与结果 | [消息队列](../src/bot/inbox.js) |
| Web 控制台 | 工作区与会话树、流式对话、思考折叠、审批、明暗主题 | [控制台](../src/web/index.html) |

**会话和审批**。网关启动 `agy acp --stdio --process-per-session --include-default-customizations=false`。建会话时可配置 `fast` 和 `tools`，修改已有会话的工具设置时会重新连接。已有模型选择在重连时自动核对并恢复。空闲连接约 5 分钟后回收，再次发问时按原 ID 恢复。工具审批看到的是官方发来的具体请求、输入和一次性选项。

**指标**。`usage_update.used/size` 驱动水位表。`session/prompt.result.usage` 按任务 ID 结算，每轮只累计一次。速率采用输出 Token 除以从提交 prompt 到协议结算的整轮耗时，包含模型思考与工具等待。缺失字段显示为“—”。额度启动时、每 5 分钟以及点击刷新时通过官方默认后端的 `agy --settings '{"modelProvider":""}' usage --json` 查询。本机查得 4 个额度窗口，其中 2 个返回 Unix 零时刻，界面显示“重置时间未知”。

**知识与护栏**。 有 `.codegraph/` 时执行 `codegraph context` 检索，否则从项目根的 `CODE_WIKI.md` 或 `README.md` 提取最多 12,000 字符。通过 `resource` 块发送，页面展示来源和大小。新会话支持 `rules: ["verify","twoStrike"]`，作为系统提示追加。两条预设分别要求改后验证、连续两次同类失败时暂停，实际完成验证仍以工具退出码为准。

**接力**。 用户可以在接力窗口确认目标、事实与证据，也可在任务中逐行用“已确认：”和“证据：”标记。网关将这些内容连同原会话 ID 注入新会话的 `_meta.antigravity.systemPrompt.append`。默认手动触发，界面可改为 50%、75% 或 90%，API 接受 `0 < threshold <= 1`。只有新水位样本达到阈值且该轮正常结束，才自动创建接力会话。已进入旧入口的后续任务会排到新会话。原始会话与证据保留，摘要只携带已记录的信息。

**适用范围**。 交付的是单用户本机 Web 控制台与通用 IM 适配器。真实飞书应用鉴权、消息签名、外网接入及原生桌面安装包不在阶段 2 验收范围内。官方运行时沿用用户已有权限规则，网关审批作用于提交给 ACP 客户端的请求。实测发现全局安装的插件可能继续以另一工具名出现，网关会拒绝与本会话 fast 开关或工具子集冲突的审批。启用时也向子进程传递所选工具集。项目内的 Dashboard 百分比格式化函数与运行时调用的插件均已标明来源。[官方 ACP 权限说明](https://antigravity.google/docs/ide/extensions/acp) · [第三方声明](../THIRD_PARTY_NOTICES.md)

## 本地 Bot 接入

工作区与会话可从控制台创建，`GET /api/state` 提供当前 ID。向 `POST /api/bot/events` 发送标准 JSON，收到 HTTP 202 和任务 ID。使用同一适配器、同一事件 ID 重投相同消息会拿到原任务，若内容冲突则报错。不同会话可以同时工作，同一会话一次执行一轮。

```json
{
  "eventId": "im-message-1042",
  "sessionId": "<已创建的会话 ID>",
  "text": "说明这个项目的测试入口"
}
```

| 接口 | 用途 |
|---|---|
| `GET /health` | 检查 HTTP 网关 |
| `GET /api/state` | 查看会话、工作区、审批和指标 |
| `GET /api/events` | SSE 变更通知，随后读取状态 |
| `POST /api/workspaces` | 指定绝对目录 `path` |
| `POST /api/sessions` | 指定 `workspaceId` 和可选 `settings` |
| `POST /api/sessions/<id>/<操作>` | prompt、cancel、load、resume、fork、model、settings、compact |
| `POST /api/bot/events` | 按事件 ID 接收消息 |
| `GET /api/jobs/<id>` | 获取队列状态、工具进度、审批或终态 |
| `POST /api/permissions/<id>` | 传入所列的单次 `optionId`，或传 `null` 拒绝 |
| `POST /api/quota` | 刷新额度 |

各 POST 使用 `Content-Type: application/json`。`prompt` 接受 `eventId/text`，`model` 接受模型的 `value`，`compact` 接受 `goal/facts/evidence`。任务状态包括 `queued`、`running`、`done`、`partial`、`cancelled`、`failed` 和 `interrupted`。结果包含回答、停止原因、工具终态和自动接力目标。即使 ACP 正常返回 `end_turn`，工具执行失败仍会得到 `partial`。自定义 IM 适配器实现 `name` 与 `normalize(payload)`，随后调用同一个 `Inbox.accept`。

## 验收凭据

1. **原生测试**。仓库根目录运行 `node --test`，退出 0，输出 `tests 19 / pass 19 / fail 0 / skipped 0`。使用真实子进程承载确定性 ACP 对端，覆盖 UTF-8 分片、乱序回包、超时、断线、恢复校验、去重、权限、工具失败、水位接力、知识注入、状态重启及 HTTP/SSE。三组测试可单独运行。[协议测试](../tests/acp.test.js) · [指标与 Harness 测试](../tests/harness.test.js) · [网关与 Bot 集成测试](../tests/gateway.test.js)
2. **HTTP 和浏览器**。`curl -fsS http://127.0.0.1:4780/health` 退出 0，返回 `{"ok":true,"service":"agy-desktop"}`。首页返回 `<title>AGY Desktop</title>`。Tabbit 在实际页面切换工作区，显示了读取 `sample.txt` 第 1 行的审批，点击“仅允许一次”后观察到工具状态 `completed`。宽、窄视口分别切换为暗色和亮色，浏览器测得横向溢出均为 `false`。
3. **真实 AGY、MCP 与 Wiki**。临时工作区用两个不同标记分别检查文件和知识来源。Bot 两次投递相同事件只产生一个任务，一次真实调用返回 `MVP-READ-743` 和 `WIKI-MVP-743`。验收脚本 `python3 /tmp/agy-mvp-check-oTmYFaps/live.py` 当次退出 0，记录 `turns 1 total 59710 context {'used': 30121, 'size': 1048576}`。实跑未发送飞书消息。
4. **真实恢复和接力**。`python3 /tmp/agy-mvp-check-oTmYFaps/lifecycle.py` 当次退出 0。真实模型切至 Carbon，resume 后仍为 Carbon，load 回放读到了先前回答，fork 返回新 ID。手动接力只问发布标签，子会话答出 `HANDOFF-MVP-743`。
5. **索引与阈值**。`python3 /tmp/agy-mvp-check-oTmYFaps/final-live.py` 当次退出 0。在一次性测试目录建立真实 CodeGraph 索引，回答为函数字面量 `GRAPH-CORE-592`。测试会话将阈值设为 0.1% 以触发接力。经父入口再次提问，实际执行的子会话答出已确认标签 `PILOT-308`。网关重启后重投早先的 Bot 事件仍返回原任务 ID。

6. **agy-fast 开关对照**。最终版本执行 `python3 /tmp/agy-mvp-check-oTmYFaps/gate.py`，关闭时收到全局别名请求，网关自动拒绝，结果为 `partial / failed / human grants=0`。另建明确启用 `read_slices` 的会话，执行 `python3 /tmp/agy-mvp-check-oTmYFaps/fresh-fast-on.py`，一次授权后得到 `done / completed / MVP-READ-743`。两条命令均退出 0。

代码位于本地分支 `feature/agy-desktop-mvp`，实现提交 `5aaefde`。从该提交用 `git archive HEAD` 导出到干净目录，再执行 `node --test`，退出 0，仍为 19 项通过。交付时 `git remote -v` 为空，尚无远端 PR。

临时在线验收脚本记录的是本机当次运行，重放会使用实际额度。仓库中的 `node --test` 可独立复跑，测试数据写入系统临时目录。

