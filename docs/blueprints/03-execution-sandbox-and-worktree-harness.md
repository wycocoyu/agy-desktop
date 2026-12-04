# 03 · Controlled Execution Sandbox & Worktree Harness

## 一、背景与真实痛点

在真实多 Agent 研发场景下，单独造一个通用容器沙箱意义不大，真正缺的是把**执行隔离、工作区状态、密钥防泄漏和验证凭证**焊成一体的本地受控执行底座：

1. **多 Agent 并发写冲突**：多个 Agent 或人工窗口同时改同一个目录，极易互相覆盖或污染 `main` 分支。
2. **进程树与测试残留**：Agent 跑超时或被中断后，后台起的服务进程、占用端口和临时文件经常留成孤儿进程。
3. **文字纪律无法兜底物理越权**：靠提示词禁止读写密钥文件、禁止改外部仓或禁止直接用内置浏览器，在模型绕路执行复合 shell 时随时可能失效。
4. **跨端/跨机接力重而脆**：任务跑一半想换到另一台机器或另一个 Agent 接着跑时，全靠人工整理聊天记录或复制整段上下文。

## 二、核心设计目标

**站在 `anthropics/sandbox-runtime (srt)` / OS 原生沙箱（macOS `seatbelt` / Linux `bubblewrap`）之上**，不重写底层内核隔离原语，专注于打造一套「Task-Scoped 执行租约 + 沙箱策略下发 + 证据与状态胶囊」Runtime。

```text
上层 Agent（Claude / Codex / AGY / Pi）通过 MCP 或 Hook 触发执行
    ↓
1. Lease Manager（自动分配或绑定隔离 git worktree，锁定作用域分支）
    ↓
2. Sandbox Policy Compiler（把允许读写路径、出网域名白名单编译为 srt / seatbelt / bwrap 参数）
    ↓
3. Process-Group Runner & Secret Proxy（托管整棵进程树，通过代理按域注入凭据，Agent 进程无明文环境变量）
    ↓
4. Verification & Capsule Settler（采集真实退出码 + git diff 摘要，结束即清剿孤儿进程，支持导出轻量 Task Capsule）
```

## 三、关键模块拆分

1. **Worktree Lease（工作区原子租约）**
   - 任务创建即分配独立 worktree 与分支，写保护锁阻止任何代理直接写宿主 `main` / `master`。
   - 支持合并前自动校验工作区纯净度、清理未跟踪临时产物。
2. **Capability-Scoped Sandbox Adapter（能力作用域沙箱适配器）**
   - 默认只允许写当前 worktree 路径与显式 `/tmp` 暂存目录，屏蔽 `~/.ssh`、个人凭据目录与无关工作仓。
   - 出网白名单控制 + Secret-Injecting Proxy，工具进程只拿到占位符或代理通道，输出日志自动脱敏。
3. **Process-Tree Reaper（进程树看门狗）**
   - 每个命令挂入独立进程组（PGID / macOS process group），超时、取消或会话结束时确保子进程与孙进程全部回收并释放端口。
4. **Deterministic Proof & Task Capsule（确定性凭证与任务胶囊）**
   - 所有命令执行自动落盘不可篡改收据：`command`、`exit_code`、`cwd`、`git_head`、`diff_stat`、`stdout_tail`。
   - 一键打包轻量 **Task Capsule**（目标、约束、已验证通过的凭证、未过测的报错快照、worktree patch），供跨终端或跨机器（如主机转副机）无缝恢复接力，无需搬运几十万 Token 聊天记录。
   - 协议设计可直接借鉴 [`akitaonrails/ai-memory`](https://github.com/akitaonrails/ai-memory) 的「类型化隐私边界脱敏 + 零 LLM 默认事实压缩 + 单次认领所有权 Handoff」模型。

## 四、为什么不做「又一个通用沙箱」

- `OpenSandbox`、`E2B`、`microsandbox` 和 `srt` 已经解决了容器、MicroVM 与 OS 沙箱基础层。
- 本项目的差异化壁垒在于**理解 Coding Agent 的 Git 状态、测试凭证要求与跨端接力语义**，用一套极薄的 Runtime 把沙箱变成 Agent 天生的一部分。
