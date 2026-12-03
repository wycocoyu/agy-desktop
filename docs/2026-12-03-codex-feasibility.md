# AGY Desktop 可行性评估 · 2026-12-03

**建议立项，首版采用本地单用户 ACP 网关**。 本机 `agy 1.5.23` 能完成真实对话、切换模型、调用内置的 `agy-fast`、读取 CodeGraph 摘录，并在进程重启后继续会话。Dashboard 可以直接显示每轮 Token、缓存读取量和当前上下文水位。账户剩余额度需要单独查询，外部摘要接力会丢失未写入摘要的信息。

本轮在 macOS 上从临时工作区启动官方二进制，使用一次性测试数据。Node 为 `v24.22.3`，CodeGraph 为 `1.6.3`。所有模型回合均由官方 AGY 执行。本轮共取得 14 个 prompt 结算回包，其中含 2 个取消工具授权的对照回合。[项目目标](../README.md) · [任务书](task-01-feasibility.md)

## 1. Dashboard 能从 ACP 拿到什么

`command -v agy` 返回 `/Users/mac/.local/bin/agy`，`agy --version` 返回 `1.5.23`，退出码均为 0。测试客户端用换行分隔的 JSON-RPC 启动 `agy acp --stdio`，按请求 ID 等待应答，同时收集异步通知。客户端使用自己的名称 `agy-desktop-feasibility`。下面是可手动复现的三条请求，先将 cwd 替换为临时目录的绝对路径，再将第三条中的 ID 替换为第二条应答的 sessionId。

```jsonl
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"agy-desktop-feasibility","version":"0.1"}}}
{"jsonrpc":"2.0","id":2,"method":"session/new","params":{"cwd":"<绝对路径>","mcpServers":[]}}
{"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":"<sessionId>","prompt":[{"type":"text","text":"Do not use tools. Reply only with ACP_OK."}]}}
```

| 数据 | 实测来源 | 首版显示 |
|---|---|---|
| 本轮 Token | prompt 回包 | 输入、输出、思考、总数 |
| 缓存 | prompt 回包 | 读写量、输入命中占比 |
| 上下文水位 | usage_update | 已用量、容量 |
| 模型 | 配置回包、轨迹 | 当前选择、实际模型 |
| 账户配额 | usage 子命令 | 剩余比例、重置时间 |
| 上下文构成 | 本地可见轨迹 | 分类估算 |
| 生成速率 | 客户端计时 | 端到端速度估算 |

**首轮实录**。 `initialize` 返回 `protocolVersion=1` 和 `Antigravity ACP Server/1.5.23`。`session/new` 返回 `sessionId, models, modes, configOptions, _meta`。随后发送一个随机项目代号，`session/prompt` 返回相同代号 `PARENT-92a0e622`。客户端断言和 AGY 子进程均退出 0。

```text
session/update 通知合计
  available_commands_update ×1    session_info_update ×1
  agent_message_chunk ×2          usage_update ×2
usage_update.used / size          0 / 1048576 → 28422 / 1048576
session/prompt.result             stopReason=end_turn
usage                             inputTokens=28333, outputTokens=89, thoughtTokens=78
                                  cachedReadTokens=0, cachedWriteTokens=0, totalTokens=28422
```

**缓存命中有非零实证**。 同一进程、同一 Neon 会话连续跑两轮，输出分别为 `WARM0` 和 `WARM1`。第二轮的输出数从 37 降至 13，证实回包记录当前回合。第二轮未缓存输入为 2,798，缓存读取为 27,639，写入为 0，输出为 13，总数为 30,450。该样本输入命中占比为 `27639 / (2798 + 27639) = 90.81%`。思考数 9 已含在输出统计中，重复相加会高估用量。缓存写入非零的口径尚无样本。[该会话轨迹](/Users/mac/.gemini/antigravity-cli/brain/82f0b917-7d20-4c4f-8618-f9cc1d318e67/.system_generated/logs/transcript.jsonl:9)

**水位与累计消耗必须分别存储**。 一次成功的 MCP 读取让模型生成了两次。轨迹中的两次用量分别为 28,837 和 29,206，回合结算 `totalTokens=58043`，最后一个 `usage_update.used=29206`。累计消耗按 58,043 入账，水位预警取 29,206。日汇总按回合去重，父子会话共享的历史也只计一次。[本次工具轨迹](/Users/mac/.gemini/antigravity-cli/brain/a44eb658-f610-44d6-b3de-9859c8b0dd00/.system_generated/logs/transcript.jsonl)

**模型可切换，重连后要核对**。 同一父会话发送 `session/set_config_option`，参数为 `{"configId":"model","value":"gemini-4-carbon","sessionId":"<父会话>"}`。回包 `configOptions` 确认 Carbon，随后收到 `config_option_update`，下一次落盘的模型也从 `gemini-4-neon-high` 变为 `gemini-4-carbon-high`。关闭进程后再 fork 或 resume，两次回包都显示默认 Neon，父会话的下一轮轨迹也记录 Neon。网关应保存用户意图，在恢复时比对返回值。[切换后的轨迹](/Users/mac/.gemini/antigravity-cli/brain/59e7774d-ad25-4887-8eaa-417d3596fa77/.system_generated/logs/transcript.jsonl:9) · [重连后的轨迹](/Users/mac/.gemini/antigravity-cli/brain/59e7774d-ad25-4887-8eaa-417d3596fa77/.system_generated/logs/transcript.jsonl:14)

**配额走独立命令**。 实测首轮握手、建会话、通知、结算均未出现余额、重置或货币成本。`session/new._meta.antigravity.tier` 只有 `id/name/upgradeUri`。本机直接运行 `agy usage --json` 退出 1，提示当前 `modelProvider=gemini` 缺少 `GEMINI_API_KEY`。仅对该命令使用 `agy --settings '{"modelProvider":""}' usage --json` 后退出 0，`command.name=usage`，`command.data.groups[].buckets[]` 返回 2 组、4 个额度窗口，全部含有效 `remaining_fraction` 和 `reset_time`。此次读取的是官方默认后端的额度。产品应明确显示额度来源，查询失败显示“不可用”，保留用户当前选择的后端。

**轨迹位置可按 ACP 会话 ID 精确定位**。 本轮父 ID 是 `59e7774d-ad25-4887-8eaa-417d3596fa77`。只读打开 `~/.gemini/antigravity-cli/conversations/<sessionId>.db`，查到 `steps`、`gen_metadata`、`parent_references` 等表。父会话最终有 14 行步骤。`~/.gemini/antigravity-cli/brain/<sessionId>/.system_generated/logs/transcript.jsonl` 和同目录 `transcript_full.jsonl` 均读到测试代号。文本轨迹有 `step_index/type/model/input_tokens/cache_read_tokens/output_tokens` 等字段。桌面 App 的 `~/.gemini/antigravity/` 在本次基线中没有同 ID 文件。

实测通知有文本块和上下文总量，没有逐 Token 生成时间或精确的系统、工具、知识库分类 Token。可以用客户端时钟显示首个文本块等待时间，用输出量与回合耗时算端到端吞吐。工具等待、思考和缓冲都会影响它。构成图可以显示本地可见文本的估算，并保留无法归类的部分。[Dashboard 速率样本过滤](/Users/mac/Code/antigrative-dashboard/sidecars/panel/rate-quality.mjs:15) · [文本估算标记](/Users/mac/Code/antigrative-dashboard/sidecars/panel/transcript.mjs:67)

## 2. 工具注入、知识检索与接力

**内置 agy-fast 有两条实测成功路径**。 以下测试均使用已安装的 `agy-fast 0.3.4`。为识别工具来源，显式挂载的测试关闭默认定制，只暴露 `read_slices`。每次读一个临时文件，随机值从未出现在发给模型的问题中。

1. **IDE 端口**。 在回环地址开临时 TCP 监听，将每条连接的消息交给真实的 `node dist/mcp-server.mjs --tools read_slices`。启动 `agy acp --stdio --ide-mcp-port <临时端口> --include-default-customizations=false`，本机 `nc` 在 `/usr/bin/nc`。在本机套接字上观测到 MCP `initialize`、`tools/list` 和 `tools/call read_slices`。按工具名和目标文件批准一次后，端口收到工具返回的随机值，最终回答为 `PORT-5bc94fef`，断言退出 0。此测使用逐行 JSON 的 TCP 转接。[官方端口说明](https://antigravity.google/docs/ide/extensions/acp)
2. **会话级 stdio MCP**。 启动 `agy acp --stdio --process-per-session --include-default-customizations=false`，在 `session/new.mcpServers` 填入名称、Node 绝对路径、插件入口、参数及环境变量。ACP 上的工具名为 `mcp_feasibilityfast_read_slices`。一次批准后观察到 `tool_call_update.status=completed`，答案为 `STDIO-79709b8c`，断言退出 0。建议内置插件走这条路，可省端口和转接进程。这里验证的是带 worker 的组合。
3. **权限对照**。 相同两条路径各先跑了一次取消授权。两次都收到 `session/request_permission`，均以工具状态 `failed` 结束，IDE 端口未收到 `tools/call`。两个正向读取断言在这组对照都退出 1，AGY 进程仍退出 0，协议仍返回 `end_turn`。产品判定工具成功须看工具结果或业务断言。授权成功组只选 `allow_once`。

**Code Wiki 可以在用户提问前完成检索**。 在与会话工作区分开的测试目录创建含随机返回值的函数，执行 `codegraph init --local-only -y <索引目录>` 和 `codegraph node release_label --path <索引目录>`，两者均退出 0。把后一条命令的真实输出放入 `session/prompt.prompt[]` 的 `{"type":"resource","resource":{"uri":"file:///virtual/wiki/index.txt","mimeType":"text/plain","text":"<检索结果>"}}`。模型答出 `WIKI-a22e24ce`，本轮工具调用为 0。`embeddedContext=true` 是握手能力位，正文由客户端放进资源块。这个实验覆盖文本摘录，仓库级检索质量、其他文件类型和 PowerContext 接入需要分别验收。

**系统提示追加对本机模型生效**。 两个新会话用相同问题询问格式标签，基线回答 `UNKNOWN`。实验组只在 `session/new` 加入 `{"_meta":{"antigravity":{"systemPrompt":{"append":"<含随机格式标签的一句规则>"}}}}`，回答变为 `POLICY-c3789d80`。两组均正常结束。适合放简短、稳定的行为约定。它验证了指令可达，强制运行测试、限制写入和自动批准仍须由网关执行。

**三种会话操作的差异可以实际观察**。

| 操作 | 协议结果 | 行为核验 |
|---|---|---|
| session/resume | 原 ID，无历史重播 | 跨进程记住父代号 |
| session/load | 回放用户与助手消息 | 可重建可见聊天记录 |
| session/fork | 新 ID，有父记录 | 读得到分叉前两项事实 |
| 摘要加 session/new | 独立新 ID | 漏掉的发布码答不出 |

父会话恢复后在同一轮记下发布码并答对旧项目代号。另起进程 fork，子会话答出 `PARENT-92a0e622 RELEASE-ff9ce14d`。再恢复父会话询问子分支独有标签，回答为 `UNKNOWN`。只读查库，子会话 `a0e2ae8d-ac21-47cd-a7a8-793b64b34ac1` 有 1 行 `parent_references`，父会话为 0。另用已结束的索引会话测试 load，收到 2 个 `user_message_chunk`、1 个 `agent_thought_chunk` 和 1 个 `agent_message_chunk`。resume 应答前重播数为 0。

**External Compact 只能承诺显式交接**。 同一对事实，只将项目代号写入摘要交给新会话，结果是项目代号正确、发布码 `UNKNOWN`。建议短期中断优先 resume，独立实验用 fork，另开上下文时保存原会话 ID、已确认事实、代码版本、证据路径和未完成项，以便按需查回。没有证据表明 fork 会降低水位，或摘要能迁移完整历史、模型内部状态和供应商缓存。官方 `agy conversations compact --dry-run <父ID>` 退出 0，输出 `No conversations to compact`，并明确跳过最近 10 分钟有修改的会话。这条命令处理闲置会话的磁盘占用。

## 3. 可复用资产与首版结构

Dashboard 取自本机提交 `449233a`，包版本 `1.0.12`。两边都采用 MIT，分发所复用的代码应保留各自的版权与许可文本。[Dashboard 许可](/Users/mac/Code/antigrative-dashboard/LICENSE:1) · [agy-fast 许可](/Users/mac/.gemini/config/plugins/agy-fast/LICENSE:1)

| 资产 | 复用方式 | 实测或依赖 |
|---|---|---|
| CLI 指标归一化 | 映射 ACP 字段后调用 | 热缓存显示 90.8% |
| 格式与速率过滤 | 直接复用函数 | 单位、缺值与短样本 |
| 构成图与轨迹分析 | 增加 CLI 输入适配 | 现有目录限 App/IDE |
| Dashboard 采集器 | 独立实现 ACP 输入 | 现有实现依赖桌面宿主 |
| agy-fast MCP | 直接启动已安装入口 | 两种传输均读到原文 |
| SessionStart 快照 | 单独接入插件生命周期 | 此轮仅核实声明 |

- **Dashboard**。 将真实热缓存回包映射给现有 `normalize` 后，命令输出 `separate-input-cli-1.5.23 90.8%`，退出 0。格式化函数可直接复用。构成图需要步骤或生成记录，轨迹读取器的目录选择也需要新增 CLI 入口。现有 `MetricsStore` 会创建桌面客户端，依赖桌面宿主的发现和私有服务，独立桌面端以 ACP 替换该输入。[指标归一化](/Users/mac/Code/antigrative-dashboard/cli/metrics.mjs:240) · [数字显示](/Users/mac/Code/antigrative-dashboard/sidecars/panel/format.mjs:1) · [构成图](/Users/mac/Code/antigrative-dashboard/sidecars/panel/composition.mjs:346) · [宿主选择](/Users/mac/Code/antigrative-dashboard/sidecars/panel/transcript.mjs:29) · [宿主客户端](/Users/mac/Code/antigrative-dashboard/sidecars/panel/client.mjs:6)
- **agy-fast**。 配置已注册 `batch_search`、`read_slices`、`quick_outline`、`apply_edits`、`run_checks` 五个工具。首版可用 `--tools` 限定集合。独立运行 MCP 入口只接入工具，`SessionStart` 另有脚本，MCP 读取成功不能作为 hook 已加载的证据。插件文档还说明外部编辑缺少官方逐块确认及逐步检查点，写操作应结合 worktree 和 diff 复核。[工具入口](/Users/mac/.gemini/config/plugins/agy-fast/mcp_config.json:4) · [启动钩子](/Users/mac/.gemini/config/plugins/agy-fast/hooks.json:3) · [编辑边界](/Users/mac/.gemini/config/plugins/agy-fast/README.md:359)

**建议结构为 Node.js 常驻网关、Web UI、Tauri 薄壳，以及同一用户的 Bot 入口**。 Node 可以直接导入已测的 Dashboard 模块并启动现成 MCP 进程。网关由用户级后台服务管理，持有 AGY 子进程、会话 ID 和任务状态。桌面壳只承载 Web UI，让关闭窗口与终止任务成为两个独立操作。暂缺引入 Rust 网关或 Electron 主进程托管任务的必要性。

```text
桌面 Web UI（Tauri）／个人飞书或 IM Bot
↓
本机单用户 Node 网关（项目绑定、任务去重、会话排队、权限请求）
↓
官方 agy acp --stdio（按需挂载 agy-fast）
↓
网关保存回合结算与状态，回传 UI 或原任务入口
```

网关只写自己的任务库，把 Bot 事件 ID 映射为任务 ID，避免重投重复执行。每个会话同一时刻只提交一轮，断连后先核查状态再恢复。知识检索在发问前完成，摘录携带文件、行号和版本。图像或长日志可交给独立会话，只返回必要证据。改码任务可在隔离 worktree 内直接跑原生检查，以退出码判定交付，同类失败两次后暂停自动重试。**这些是设计建议**。本轮没有实现桌面壳、后台守护、Bot、完整 Code Wiki，也没有把真实飞书收发或关窗保活列为已验证能力。

## 4. 硬边界与风险

- **账户与分发**。 Google 条款第 6 条明确允许通过 ACP 接第三方 UI，允许使用官方定制、MCP 和提示扩展。直接在第三方软件使用 Antigravity OAuth 凭据、修改或绕过官方运行时、把它当成外部推理循环的原始模型代理、多人共享或转售个人额度，都可能导致 Antigravity 访问权暂停。个人 Bot 应绑定同一位授权用户。企业账号还须核对管理员接受的条款。[Google 服务条款](https://antigravity.google/terms) · [官方 FAQ](https://antigravity.google/docs/faq)
- **不可依赖的接口**。 安装包补丁、OAuth 请求拦截、伪装编辑器身份和私有桌面服务均排除在方案之外。登录交给官方 AGY。模型选择只使用当前会话公布且实际可用的选项。官方文档对第三方模型另有限定，本文验证了 Neon 和 Carbon。[官方 ACP 文档](https://antigravity.google/docs/ide/extensions/acp)
- **磁盘与权限**。 官方 CLI 是会话库的唯一写入方。桌面只读自己创建的会话，优先采集数值。完整轨迹可能包含源码、工具参数和用户输入，应仅向 Bot 回传任务所需结果。授权请求绑定到用户、项目、具体工具和目标文件。用户离线时，需审批的写入进入等待状态。实际对照中，即使工具被取消，AGY 仍可正常结束回合。
- **可承诺的精度**。 缺失字段应显示“不可用”。账户额度、当前水位、累计 Token 和金额各有独立口径。没有供应商计价回执、逐 Token 时间或完整上下文分类时，只显示实测计数或明确标注的估算。一次缓存命中和一次摘要接力的结果均不能外推为性能或无损保证。

## 复核入口

本机实验目录为 `/tmp/agy-feasibility-l0eA3c5Z`。下列命令从该目录执行，驱动只属于本次实验。目录清理后，仍可用后面的只读命令复核真实 AGY 轨迹。再次执行在线用例会新建测试会话并使用账户额度。

| 实际命令 | 退出码 | 断言或关键输出 |
|---|---:|---|
| `python3 probe.py` | 0 | 代号回显、end_turn |
| `python3 warm.py` | 0 | 热轮缓存 27,639 |
| `python3 cases.py inject` | 0 | 对照与追加结果分离 |
| `python3 cases.py embed` | 0 | 索引字面量匹配 |
| `python3 cases.py history` | 0 | 父、子、摘要对照 |
| `python3 extras.py load` | 0 | 用户与助手历史重播 |
| `python3 mcp.py local` | 0 | 本地切片内容匹配 |
| `python3 mcp.py port` | 0 | 端口回包与答案匹配 |
| `python3 extras.py stdio` | 0 | 授权后工具完成 |

Dashboard 原生测试在 `/Users/mac/Code/antigrative-dashboard` 执行，退出 0，结果为 `tests 79 / pass 79 / fail 0 / skipped 0`。

```sh
node --test --test-reporter=spec cli/tests/argon-quota.test.mjs cli/tests/statusline.test.mjs sidecars/panel/tests/{metrics,rate-quality,transcript}.test.mjs
```

以下命令只读本次 AGY 生成的热缓存及工具轨迹，既可核对缓存分母，也可核对工具回合的累计消耗与最后水位。它不打印对话正文。

```sh
python3 - <<'PY'
import json
from pathlib import Path

brain = Path.home() / ".gemini/antigravity-cli/brain"
def generations(session):
    log = brain / session / ".system_generated/logs/transcript.jsonl"
    rows = map(json.loads, log.read_text().splitlines())
    return [row for row in rows if row.get("type") == "PLANNER_RESPONSE" and "input_tokens" in row]

warm = generations("82f0b917-7d20-4c4f-8618-f9cc1d318e67")[-1]
assert (warm["input_tokens"], warm["cache_read_tokens"], warm["output_tokens"]) == (2798, 27639, 13)
tool = generations("a44eb658-f610-44d6-b3de-9859c8b0dd00")
totals = [r["input_tokens"] + r["cache_read_tokens"] + r["output_tokens"] for r in tool]
assert totals == [28837, 29206] and sum(totals) == 58043
print("PASS warm_cache=27639 tool_turn=58043 last_context=29206")
PY
```
