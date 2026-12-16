# Orca 多 Harness 统一接入与增强规划

> **仓库基准**：`stablyai/orca`（`orca@1.4.214`，`electron@45.6.1` / `Node.js 24`，`electron-builder@26.15.3`）  
> **目标平台**：**Windows 11（x64）** + **macOS（Apple Silicon `arm64`，兼顾 `x64`）**（同时保持 Linux / SSH 远程主机兼容）  
> **规划阶段约束**：本阶段仅作源码深度调研与架构实施规划输出，不修改任何业务源码。所有文件路径、类型名称与现有支持度均以当前仓库真实代码为准。

---

## 目录

1. [仓库现状全景基线与架构总览](#1-仓库现状全景基线与架构总览)
2. [跨平台（Windows 11 + macOS）统一工程规范](#2-跨平台windows-11--macos统一工程规范)
3. [Phase 1：ACP 基础修复 + 豆包 CLI（`@bytedance/doubao-cli`）接入](#3-phase-1acp-基础修复--豆包-clibytedancedoubao-cli接入)
4. [Phase 2：WorkBuddy / CodeBuddy 国内版 & 国际版双轨接入](#4-phase-2workbuddy--codebuddy-国内版--国际版双轨接入)
5. [Phase 3：Muse Code + DeepSeek Harness（`dsh`）深度补齐](#5-phase-3muse-code--deepseek-harnessdsh深度补齐)
6. [Phase 4：反重力（Google Antigravity / `agy`）合规收口 + 平台化抽象](#6-phase-4反重力google-antigravity--agy合规收口--平台化抽象)
7. [Windows 11 + macOS 构建与打包清单](#7-windows-11--macos-构建与打包清单)
8. [风险与回滚清单](#8-风险与回滚清单)

---

## 1. 仓库现状全景基线与架构总览

基于当前仓库源码逐文件核查，各目标模块与 Harness 的真实支持度基线如下表所示：

| 模块 / Harness | Agent ID (`TuiAgent`) | 现有真实支持度（基于当前代码核查） | 核心缺口与待解决问题 |
| :--- | :--- | :--- | :--- |
| **ACP `session/new` MCP 注入** | 全局 ACP 底座 | `src/main/acp/protocol/acp-session-setup.ts` 已实现 `advertisedMcpServers()`，但为兼容未声明 `mcpCapabilities` 的 `hermes` 与 `droid`，在 `mcpCapabilities === undefined` 时**放行了全部 HTTP/SSE MCP**。 | 违背 ACP 协议“未声明 `mcpCapabilities` 默认仅支持 `stdio`”规范；Orca 默认注入的内置 HTTP Relay MCP 会触发标准 Agent 报错 `-32602 Invalid params: Only stdio MCP servers are supported`。 |
| **豆包 CLI** (`@bytedance/doubao-cli`) | 尚未注册（拟新增 `'doubao'`） | 仓库内无任何 `doubao` 代码（`0` 处引用）。`ORCA_ACP_CLIENT_INFO` 已默认 `{ name: 'orca', version: '1' }`。 | 需新增 `doubao` TUI / ACP Launch Spec / Dialect、2.39.x 四态权限映射、`doubao auth status --verify` 登录检测、`win32-x64` / `darwin-arm64` / `linux-x64` 平台门控，并打通 Chat / Bots / Worker 编排。 |
| **CodeBuddy 国际版 & 国内版** | 已有 `'codebuddy'`，缺 `'codebuddy-cn'` | 已有 `src/main/codebuddy/codebuddy-acp-launch-spec.ts`（默认目录 `.codebuddy`，默认不注入 `CODEBUDDY_CONFIG_DIR`）、`codebuddy-dialect.ts`、`hook-service.ts`、`session-scanner-codebuddy-parser.ts`；**无** `rate-limits/providers/codebuddy`。 | 需参照 `qoder` / `qoder-cn` 新增 `'codebuddy-cn'`，共用 `codebuddy` 二进制并通过独立 `CODEBUDDY_CONFIG_DIR`（`os.homedir()` + `.codebuddy-cn`）实现同仓双区多 Worker 并发；新增双区只读额度拉取器。 |
| **WorkBuddy 桌面端导入** | `BotImportApp` 拟新增 `'workbuddy'` | `src/shared/bots/bot-import.ts` 仅支持 `'openclaw' \| 'hermes' \| 'openbot' \| 'export'`；`src/main/bots/bot-import-sources.ts` 未扫描 `.workbuddy`。 | 需将 `os.homedir()` 下 `.workbuddy`（识别 `SOUL.md`、`IDENTITY.md`、`USER.md`、`MEMORY.md`、`skills/` 及本地存储元数据）接入 `orca bot import sources` 与脱敏预览卡片，严禁引入违规反代。 |
| **Muse Code** (`muse`) | 已有 `'muse'`（仅 TUI） | 已有 TUI 配置（`tui-agent-config.ts`）、Hooks（`src/main/muse/`）、Session Scanner（`src/main/ai-vault/scanners/muse/`）、额度拉取（`muse usage --json`）与 `MuseUsagePane.tsx`；**不在** `ACP_LAUNCH_SPECS`、`NATIVE_CHAT_AGENTS`、`BOT_AGENTS`、`ManagedDataAccountProvider` 中，模型目录为空（`models: []`）。 | 需补齐 `muse` ACP Launch Spec / Dialect（开放 Native Chat + ACP Bot）、`orca account add --agent muse` 托管账号、动态模型/推理强度发现、Standard Mode vs Contributor Mode 强护栏（禁静默回退按量付费 API），以及 Windows PowerShell 与无语音/无跨会话通信降级。 |
| **DeepSeek Harness** (`dsh`) | 已有 `'dsh'`（TUI + `--profile acp`） | 已有 `dsh-acp-launch-spec.ts`（`dsh --profile acp`）、`dsh-dialect.ts`、`dsh-events.ts`；`session-scanner-jsonl-reader.ts` 与 `transcript-zstd-decompression.ts` 已基于 Node 24 内置 `node:zlib`（`createZstdDecompress`）支持 `.jsonl.zstd` 多帧解压。 | `dsh-events.ts` 未处理 `PermissionRequest` / `Notification` 且 `DSH_HOOK_EVENTS` 未注册审批事件，导致审批暂停误显为 `working`；`DSH_AGENT_SOURCE` 仅列 `.zstd` 未覆盖 `.zst` 别名且 `ai-vault-search` 兼容表未显式纳管 `dsh`；需规划向原生 `packages/acp` 演进路径。 |
| **Google Antigravity** (`agy`) | 已有 `'antigravity'` | 已统一调用本地 `agy acp`（无 OAuth 反代），但：`AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS` 含 `'antigravity'`（存在多账号自动池化切号 `switchAntigravityAfterLimit`）；`antigravity-inactive-account-usage.ts` 后台复制 token 轮询非活跃账号；`checkAntigravityHostAcp` 探测无条件传 `--dangerously-skip-permissions` 且 `agyDiscoveryHomeArgs` 向临时目录复制明文 token。 | 需从自动切号池摘除 `antigravity` 并下线后台多账号池化刷 token；剥离探测阶段的 `--dangerously-skip-permissions` 与临时目录明文 token 落盘复制；从旧 `-p /usage` 全面收敛至 `agy usage --output-format json` / 官方 `statusLine` JSON / 原生 ACP 额度及 SSH 远程主机额度展示。 |
| **平台化抽象** | 全局配置与注册中心 | 每新增一个 ACP Agent 需手工改动 10+ 个分散静态枚举与目录绑定文件，无自定义 ACP Agent 预设 Schema。 | 沉淀自定义 ACP Agent 预设 Schema、声明式 MCP 传输过滤配置、通用环境变量目录隔离绑定工厂。 |

```mermaid
flowchart TB
  subgraph Surfaces["用户与编排入口层 (Renderer / CLI)"]
    Chat["Native Chat 结构化会话"]
    Bots["Bots & orca bot import"]
    Orch["Worker 编排 (orca dispatch)"]
    Usage["Status Bar Usage & StatsPane"]
  end

  subgraph Core["主进程多 Harness 平台化底座 (src/main)"]
    Preset["自定义与内置 Agent Preset Schema"]
    LaunchReg["ACP Launch Registry (AcpLaunchSpec)"]
    McpFilter["MCP 传输能力过滤器 & Stdio Bridge"]
    EnvIso["环境变量与配置目录隔离器 (AcpAccountBinding)"]
    RateSvc["只读额度监控服务 (RateLimitService)"]
    Vault["AI Vault 会话历史与 Zstd 解码器 (node:zlib)"]
  end

  subgraph Proc["跨平台进程与路径宿主 (@orca/process-host)"]
    PathUtil["os.homedir() + path.join() (check:path-literal-ratchet)"]
    WinShim["Windows .cmd/.exe 解析 (resolveWindowsCmdShim) & Job Tree Kill"]
    PosixExec["macOS arm64/x64 进程组管理 & orca-provider-exec"]
  end

  Surfaces --> Core
  Core --> Proc
  Proc --> Doubao["豆包 CLI (doubao acp serve)"]
  Proc --> CB["CodeBuddy 国际版 / 国内版 (.codebuddy / .codebuddy-cn)"]
  Proc --> Muse["Muse Code (Standard/Contributor 强护栏)"]
  Proc --> DSH["DeepSeek Harness (dsh / packages/acp)"]
  Proc --> AGY["Google Antigravity (本地官方 agy 合规单活)"]
```

---

## 2. 跨平台（Windows 11 + macOS）统一工程规范

所有 Phase 的代码实现与测试验收必须严格遵守本仓库 `AGENTS.md` 与 `docs/agents-md-refs/cross-platform-support.md` 的硬性跨平台契约：

1. **路径构造零硬编码原则**：
   - 所有用户主目录、配置目录与会话存储路径（如 `CODEBUDDY_CONFIG_DIR`、`.codebuddy-cn`、`.workbuddy`、`.dsh`、`.doubao`、`.config/muse`）**严禁硬编码 `'~/'`、`'/'` 或 `'\\'`**，必须统一使用 `import { homedir } from 'node:os'` 与 `import { join, resolve } from 'node:path'`（或 `src/shared/agent-launch/environment/xdg-app-config-directory.ts` 中的 `resolveXdgAppConfigDirectory`、跨平台展示工具 `src/shared/file-access/cross-platform-path.ts`）。
   - 静态分析门禁：每次提交前必须通过 `pnpm check:path-literal-ratchet`，防止新增裸路径字面量。
2. **统一子进程启动、可执行解析与优雅退出**：
   - 严禁在主进程直接裸调 `node:child_process` 的同步方法或裸 `spawn`/`exec`（受 `pnpm check:main-sync-spawn-ratchet` 与 `pnpm check:process-host-imports` 门禁保护）。
   - 短生命周期探测命令（如 `doubao auth status --verify`、`agy usage --output-format json`）统一调用 `@orca/process-host` 的 `runProcess`（带 `timeoutMs`、`maxOutputBytes`、`AbortSignal`）。
   - 长生命周期 ACP Server 子进程统一通过 `src/main/acp/process/acp-agent-connection.ts` -> `spawnManagedProviderProcess` -> `@orca/process-host` 的 `spawnProcess` 启动：
     - **Windows 11（x64）**：自动经过 `src/packages/process-host/src/windows-cmd-shim-resolution.ts`（`resolveWindowsCmdShim`）与 `windows-path-executable.ts` 解析 npm/pnpm 全局安装的 `.cmd` shim（如 `doubao.cmd`、`codebuddy.cmd`、`dsh.cmd`）或原生 `.exe`（如 `agy.exe`、`muse.exe`），直接提取 `node.exe` + JS 脚本以 `CreateProcessW` 启动，规避 `cmd.exe /c` 注入及 Windows EDR 行为评分告警；退出时通过 `windows-tree-kill.ts` 与无 `JOB_OBJECT_LIMIT_BREAKAWAY_OK` 的 Job Object 确保整棵子进程树干净回收。
     - **macOS（`arm64` / `x64`）**：结合 `src/shared/shell/command-resolution/posix-version-manager-bin-dirs.ts`（覆盖 Homebrew `/opt/homebrew/bin`、`/usr/local/bin`、`~/.local/bin`、`fnm`、`nvm`、`volta`）解析 CLI 路径，退出时通过 `posix-group-termination.ts` 回收进程组。
3. **环境变量大小写与隔离契约**：
   - Windows 环境变量键名大小写不敏感但 JS 对象属性大小写敏感：读写 `PATH`/`Path` 必须复用 `src/main/pty/environment/windows-path-segment-merge.ts`（`resolvePathEnvKey`）；清理或覆盖自定义变量（如 `CODEBUDDY_CONFIG_DIR`、`DSH_PERMISSION_MODE`）必须按 `platform === 'win32'` 做 `toUpperCase()` 大小写无关匹配。
4. **类型检查与测试运行红线（`AGENTS.md`）**：
   - **严禁运行裸 `tsc`**（如 `npx tsc`、`pnpm exec tsc`），必须使用 `pnpm tc:node`、`pnpm tc:web`、`pnpm tc:cli`（底层优先调用 `tsrs`）。
   - 测试与后台验证必须携带环境变量 `ORCA_BACKGROUND_LAUNCH=1`，绝不抢占桌面窗口焦点；迭代期仅对变更关联测试执行 `pnpm test <file> --maxWorkers=2`。

---

## 3. Phase 1：ACP 基础修复 + 豆包 CLI（`@bytedance/doubao-cli`）接入

### Phase 1 调研发现摘要
1. **HTTP MCP 注入导致 `-32602` 的精确根因**：
   - 会话启动时，`src/main/acp/launch/acp-structured-launch-mcp.ts`（`loadAcpLaunchMcpInputs`）与 `src/main/bots/bot-tools-acp.ts`（`acpLaunchServers`）会将 `basis.toolServers()` 中的 Orca 内置 HTTP Relay MCP（如 `type: 'http', name: 'orca', url: 'http://127.0.0.1:<port>/api/v1/agent/mcp'`）和用户配置的 HTTP/SSE Host MCP 放入 `mcpServers`。
   - `src/main/acp/protocol/acp-session-setup.ts` 第 118–134 行 `advertisedMcpServers()` 中存在特例逻辑：`if (!transports) { return servers }`（注释：`Hermes and Droid omit it yet take http`）。
   - 当豆包 CLI 等遵循 ACP 规范的 Agent 在 `initialize` 响应中省略 `agentCapabilities.mcpCapabilities`（即 `undefined`，按 ACP 标准代表仅支持 `stdio`）时，HTTP MCP 未被过滤就被发往 `session/new`，直接引发 `-32602 Invalid params: Only stdio MCP servers are supported`。
2. **`clientInfo` 与豆包 CLI 现状**：
   - `src/main/acp/launch/acp-client-info.ts` 已定义 `ORCA_ACP_CLIENT_INFO = { name: 'orca', version: '1' }`，并通过 `acpClientInfo(spec)` 注入到 `AcpAgentConnection` 与 `createAcpModelCatalogProbe`；需确保豆包 Spec 显式锁定非空 `name: 'orca'` 与真实应用版本号。
   - 当前仓库尚无 `doubao` 相关实现，需完整补齐 TUI、ACP Launch Spec、2.39.x 权限映射、登录校验与跨平台架构门控。

---

### Task 1.1：ACP `session/new` / `load` / `resume` 的 MCP 传输能力通用过滤与桥接机制

- **涉及精确文件路径**：
  - 修改：`src/main/acp/launch/acp-launch-contract.ts`（在 `AcpLaunchSpec` 新增 `mcpTransportPolicy` 字段）
  - 修改：`src/main/acp/protocol/acp-session-setup.ts`（重构 `advertisedMcpServers` 与 `AcpSessionStartOptions`）
  - 修改：`src/main/acp/session/start/acp-structured-handshake.ts` & `src/main/acp/discovery/acp-listing-session-models.ts`（透传 `spec.mcpTransportPolicy` 到 `setupAcpSession`）
  - 修改：`src/main/hermes/hermes-acp-launch-spec.ts` & `src/main/droid/droid-acp-launch-spec.ts`（显式声明 `mcpTransportPolicy: { unadvertisedTransports: ['http'] }`，替代全局隐式放行）
  - 修改：`src/main/bots/bot-tools-acp.ts`（可选支持对 `stdio`-only Agent 将本地 loopback Orca HTTP Relay MCP 包装为 `orca mcp stdio-bridge` 或记录明确降级诊断）
  - 修改：`src/main/acp/protocol/acp-session-setup.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/main/acp/launch/acp-launch-contract.ts
  /** ACP 会话打开时的 MCP 传输层协商与过滤策略 */
  export type AcpMcpTransport = 'stdio' | 'http' | 'sse'

  export type AcpMcpTransportPolicy = {
    /**
     * 当目标 Agent 的 initialize 响应省略 agentCapabilities.mcpCapabilities 时，
     * 额外视作支持的非 stdio 传输协议（默认为空数组，严格遵循 ACP 规范的 stdio-only 默认值；
     * 仅 Hermes 与 Droid 历史兼容配置为 ['http']）。
     */
    readonly unadvertisedTransports?: readonly ('http' | 'sse')[]
    /**
     * 按 Agent 显式限定的最大允许传输协议集合（客户端硬开关）。
     * 若配置为 ['stdio']，即使 Agent 声称支持 http/sse 也强制过滤为仅 stdio。
     */
    readonly allowedTransports?: readonly AcpMcpTransport[]
  }
  ```
- **核心过滤逻辑与边界条件**：
  1. **遵循 ACP 标准默认值**：当 `initialized.agentCapabilities?.mcpCapabilities` 为 `undefined` 时，仅允许 `'stdio'` + `policy?.unadvertisedTransports` 中显式列出的协议；当 `mcpCapabilities` 为 `{}` 或 `{ http: false, sse: false }` 时，严格按其布尔值（`transports[server.type] === true`）判定，不被 `unadvertisedTransports` 越权覆盖。
  2. **客户端强制开关优先级最高**：若 `policy?.allowedTransports` 存在，任何不在 `allowedTransports` 内的 `McpServer`（含 `stdio` / `http` / `sse`）均在发送 `session/new`、`session/load`、`session/resume` 前剥离，并输出单行脱敏 `console.warn`（绝不打印 `headers` 或 URL query token）。
  3. **全生命周期一致**：`session/new`、`session/load`、`session/resume` 以及 `acp-listing-session-models.ts` 的临时模型探测会话共用同一 `resolveEffectiveMcpServers()` 函数，防止首次新建成功但恢复会话时报 `-32602`。
  4. **Hermes / Droid 零回归**：将旧注释中的特例收敛到 `HERMES_LAUNCH_SPEC` 和 `DROID_LAUNCH_SPEC` 的 `mcpTransportPolicy: { unadvertisedTransports: ['http'] }`。
- **单元测试 / Mock 测试方案**：
  - 在 `src/main/acp/protocol/acp-session-setup.test.ts` 中覆盖矩阵：
    1. `mcpCapabilities: undefined` + 默认无 `policy` -> **仅保留 `stdio` MCP（`['figma']`）**，剥离 `orca`（`http`）与 `events`（`sse`）。
    2. `mcpCapabilities: undefined` + `unadvertisedTransports: ['http']`（模拟 Hermes/Droid）-> 保留 `['orca', 'figma']`，过滤 `sse`。
    3. `mcpCapabilities: { http: false }` + `unadvertisedTransports: ['http']` -> Agent 显式拒绝优先，仅保留 `['figma']`。
    4. `mcpCapabilities: { http: true, sse: true }` + `allowedTransports: ['stdio']` -> 强制开关生效，仅保留 `['figma']`。
    5. `session/load` 与 `session/resume` 路径与 `session/new` 过滤结果严格一致。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/acp/protocol/acp-session-setup.test.ts --maxWorkers=2`
  - `pnpm tc:node`
- **完成标准（DoD）**：
  - 未返回 `mcpCapabilities` 或仅支持 `stdio` 的 ACP Agent 在开启 Bot Tools / Host HTTP MCP 的工作区启动 `session/new` 时不再出现 `-32602 Invalid params: Only stdio MCP servers are supported`；Hermes 与 Droid 原有 HTTP MCP 注入行为保持不变。

---

### Task 1.2：豆包 CLI（`doubao`）平台架构门控、可执行解析与登录态检测基座

- **涉及精确文件路径**：
  - 修改：`src/shared/agent-launch/catalog/tui-agent.ts`（`TuiAgent` 联合类型新增 `'doubao'`）
  - 修改：`src/shared/agent-launch/catalog/tui-agent-display-names.ts`（新增 `doubao: 'Doubao'`）
  - 修改：`src/shared/agent-launch/catalog/tui-agent-config.ts`（新增 `doubao` TUI 配置）
  - 修改：`src/shared/agent-launch/catalog/tui-agent-favicon-domains.ts` & `src/shared/agent-icons/doubao.png`（补齐图标与域名映射）
  - 修改：`src/shared/agent-session/capabilities/structured-chat-platform-support.ts`（扩展架构感知门控能力）
  - 修改：`src/shared/agent-session/lifecycle/launch/agent-session-setup-commands.ts`（新增 `doubao` 安装与登录命令）
  - 新增：`src/main/doubao/doubao-platform-gate.ts`
  - 新增：`src/main/doubao/doubao-auth-status.ts`
  - 新增：`src/main/doubao/doubao-platform-gate.test.ts` & `src/main/doubao/doubao-auth-status.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/main/doubao/doubao-platform-gate.ts
  /** 豆包 CLI 官方支持的宿主平台与 CPU 架构矩阵 */
  export const DOUBAO_SUPPORTED_TARGETS = [
    'win32-x64',
    'darwin-arm64',
    'linux-x64'
  ] as const

  export type DoubaoSupportedTarget = (typeof DOUBAO_SUPPORTED_TARGETS)[number]

  export type DoubaoPlatformSupportVerdict =
    | { readonly supported: true; readonly target: DoubaoSupportedTarget }
    | {
        readonly supported: false
        readonly actualTarget: string
        /** 面向用户的明确架构不支持诊断文案（如 darwin-x64 / win32-arm64） */
        readonly reason: string
      }

  // src/main/doubao/doubao-auth-status.ts
  /** `doubao auth status --verify` 探测结果契约 */
  export type DoubaoVerifiedAuthStatus =
    | { readonly status: 'authenticated'; readonly accountLabel?: string }
    | { readonly status: 'unauthenticated'; readonly detail: string }
    | { readonly status: 'probe-failed'; readonly kind: 'cli-missing' | 'timeout' | 'unsupported-platform' | 'error'; readonly detail: string }
  ```
- **跨平台设计与边界条件**：
  1. **架构门控与清晰提示**：`evaluateDoubaoPlatformSupport(platform, arch)` 仅放行 `win32-x64`、`darwin-arm64`、`linux-x64`。当在 Intel Mac（`darwin-x64`）、Windows ARM（`win32-arm64`）或 Linux ARM64（`linux-arm64`）上启动或检测时，立即拦截并返回包含当前 `${platform}-${arch}` 与支持列表 `win32-x64 / darwin-arm64 / linux-x64` 的 `providerDiagnostic(..., 'person')` 提示，绝不尝试 spawn 导致晦涩的系统错误。
  2. **Windows 11 与 macOS 可执行查找**：
     - npm 全局安装 `@bytedance/doubao-cli` 在 Windows 11 生成 `%APPDATA%\npm\doubao.cmd`，在 macOS 生成 Homebrew / nvm / fnm / `~/.local/bin/doubao`。
     - 全部路径组装使用 `os.homedir()` + `path.join()`（Windows 补充 `path.join(env.APPDATA ?? path.join(homePath, 'AppData', 'Roaming'), 'npm')`，macOS 复用 `getVersionManagerBinPaths` 与 `path.join(homePath, '.local', 'bin')`）。
     - Windows 下通过 `@orca/process-host` 的 `resolveWindowsCmdShim` 直接将 `doubao.cmd` 解析为 `node.exe <script>` 启动。
  3. **只读登录检测（`doubao auth status --verify`）**：
     - 使用 `@orca/process-host` 的 `runProcess` 执行 `['auth', 'status', '--verify']`，超时上限 `5_000ms`、`maxOutputBytes: 32 * 1024`，绑定 `AbortSignal` 并在隐藏探测目录 `resolveHiddenProbeCwd()` 中运行。
     - 剥离 ANSI 控制符（`stripAnsiEscapeSequences`），退出码 `0` 且不含未登录标记时判定 `authenticated`；明确识别未登录/Token 过期退出码与输出，引导执行 `doubao auth login`；若网络瞬断超时则返回 `probe-failed`（不误判为永久登出）。
- **单元测试 / Mock 测试方案**：
  - `doubao-platform-gate.test.ts`：遍历 `win32-x64`、`darwin-arm64`、`linux-x64`（通过）与 `darwin-x64`、`win32-arm64`、`linux-arm64`（拒绝并验证人类可读提示文本）。
  - `doubao-auth-status.test.ts`：注入轻量 `runCommand` stub 测试 `doubao auth status --verify` 的 `0` 已登录、非 `0` 未登录、ANSI 彩色输出、超时 `timedOut: true`、Windows `.cmd` 路径回退与 `AbortSignal` 取消。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/doubao/doubao-platform-gate.test.ts src/main/doubao/doubao-auth-status.test.ts --maxWorkers=2`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
- **完成标准（DoD）**：
  - 双平台路径零硬编码；不支持架构在启动前给出明确架构提示；登录状态探测在 5 秒内无阻塞收敛。

---

### Task 1.3：豆包 CLI ACP Launch Spec、Dialect、2.39.x 权限映射及 Chat / Bots / Worker 全链路开放

- **涉及精确文件路径**：
  - 新增：`src/main/acp/acp-dialects/doubao-dialect.ts`
  - 新增：`src/main/acp/acp-dialects/doubao-dialect.test.ts`
  - 新增：`src/main/doubao/doubao-acp-launch-spec.ts`
  - 新增：`src/main/doubao/doubao-acp-launch-spec.test.ts`
  - 修改：`src/main/acp/launch/acp-launch-registry.ts`（将 `DOUBAO_LAUNCH_SPEC` 注册至 `ACP_LAUNCH_SPECS`）
  - 修改：`src/shared/agent-launch/permissions/agent-chat-permission-support.ts`（`NATIVE_CHAT_AGENTS` 新增 `'doubao'`，配置权限支持集）
  - 修改：`src/shared/agent-launch/permissions/tui-agent-permissions.ts`（`YOLO_TUI_AGENT_ARGS.doubao = '-y'`，`AUTO_TUI_AGENT_ARGS.doubao = '--permission-mode auto'`）
  - 修改：`src/shared/bots/bot-agents.ts`（`BOT_AGENTS` 新增 `'doubao'`）
  - 修改：`src/shared/agent-session/options/catalog-providers/`（注册 `agent-session-option-catalog-doubao.ts` 并接入 catalog 索引，支持 Worker 启动偏好）
- **核心类型 / 数据结构与 2.39.x 映射规则**：
  ```ts
  // src/main/doubao/doubao-acp-launch-spec.ts
  /**
   * 豆包 CLI (@bytedance/doubao-cli >= 2.39.x) ACP 启动契约：
   * - 子命令：默认 `doubao acp serve`（若用户版本或 userLaunchArgs 指定 `--acp` 则兼容归一化）
   * - clientInfo：显式保证非空 `{ name: 'orca', version: appVersion }`
   * - 权限模式映射（2.39.x: default | auto | plan | bypass_permissions 及 -y）：
   *   - Orca `ask`         -> ACP mode `'default'`
   *   - Orca `auto`        -> ACP mode `'auto'`
   *   - Orca `full-access` -> 启动参数注入 `'-y'` (`fullAccessAtLaunch: true`) + ACP mode `'bypass_permissions'`
   *   - Plan 交互态        -> Dialect `interactionModes: { plan: 'plan', default: 'default' }`
   */
  export const DOUBAO_PERMISSION_MODE_VALUES = {
    ask: 'default',
    auto: 'auto',
    'full-access': 'bypass_permissions'
  } as const
  ```
- **边界条件**：
  1. **`acp serve` 与 `--acp` 兼容**：`args: ({ fullAccess }) => ['acp', 'serve', ...(fullAccess ? ['-y'] : [])]`；同时在 `userLaunchArgs` 中过滤重复的 `--acp` / `acp` / `serve` / `-y`，防止用户在 Settings > Agent Arguments 中填写 `--acp` 导致参数冲突（如 `doubao acp serve --acp` 报错）。
  2. **非空 `clientInfo` 强保证**：`clientInfo: { name: 'orca', version: ORCA_ACP_CLIENT_INFO.version }`（断言 `name.trim().length > 0`），满足豆包 ACP Server `initialize` 校验。
  3. **目录隔离与配置绑定**：使用 `directoryAccountBinding('DOUBAO_CONFIG_DIR', (homePath) => join(homePath, '.doubao'))`（若官方环境变量存在别名则在 `account.environment` 同步适配），结合 Task 1.1 的 `mcpTransportPolicy: { allowedTransports: ['stdio'] }` 确保 `session/new` 永不因 HTTP MCP 报错。
  4. **Chat / Bots / Worker 编排全链路贯通**：
     - 加入 `ACP_LAUNCH_SPECS` + `NATIVE_CHAT_AGENTS` 后，`resolveStructuredNativeChatSupport`（`src/shared/agent-launch/choices/structured-native-chat-launch-route.ts`）自动通过 `agentSession.agents` 将 `doubao` 开放给桌面端 Native Chat 与结构化 Orchestration Worker（`orca dispatch --agent doubao`）。
     - 加入 `BOT_AGENTS` 后，新建 Bot 与 `BotRunsOnPicker` 自动支持选择 Doubao 作为底层执行引擎。
     - TUI 模式下通过 `TUI_AGENT_CONFIG.doubao`（`promptInjectionMode: 'argv'`, `argvPromptSeparator: '--'` 或按 CLI 实测 `stdin-after-start`）支持终端 Worker 编排。
- **单元测试 / Mock 测试方案**：
  - `doubao-acp-launch-spec.test.ts`：
    - 验证 `fullAccess: false` 与 `fullAccess: true` 下的启动参数（含 `-y` 注入）及 `userLaunchArgs` 对 `--acp` 的去重归一化。
    - 验证 `clientInfo.name === 'orca'` 非空不变量。
    - 使用仓库现成的 `src/main/acp/session/testing/acp-scripted-run.test-fixture.ts` 模拟豆包 2.39.x ACP 进程，走通 `initialize` -> `session/new`（验证 HTTP MCP 已过滤）-> `session/set_config_option`（切换 `default` / `auto` / `bypass_permissions` / `plan`）-> `session/prompt`。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/doubao/doubao-acp-launch-spec.test.ts src/main/acp/acp-dialects/doubao-dialect.test.ts src/shared/bots/bot-agent-choices.test.ts src/shared/agent-launch/permissions/agent-chat-permission-support.test.ts --maxWorkers=2`
  - `pnpm tc:node`
  - `pnpm tc:web`
  - `pnpm tc:cli`
- **完成标准（DoD）**：
  - 豆包 CLI 2.39.x 可在 Windows 11（x64）与 macOS（arm64）上稳定通过 Native Chat、ACP Bot 与 Orchestration Worker 启动、对话、切换 4 种权限/计划模式并优雅退出。

---

## 4. Phase 2：WorkBuddy / CodeBuddy 国内版 & 国际版双轨接入

### Phase 2 调研发现摘要
1. **区域变体与现有 `codebuddy` 代码核查**：
   - 仓库内已有 `qoder`（国际版 `qodercli`）与 `qoder-cn`（国内版 `qoderclicn`，`src/main/qoder-cn/qoder-cn-acp-launch-spec.ts` 使用 `directoryAccountBinding('QODERCN_CONFIG_DIR', (homePath) => join(homePath, '.qoder-cn'))`）的区域变体范式。
   - 现有 `codebuddy`（国际版 `codebuddy.ai`）位于 `src/main/codebuddy/codebuddy-acp-launch-spec.ts`，使用 `CODEBUDDY_CONFIG_DIR` 绑定到 `join(homePath, '.codebuddy')`（当处于默认 `.codebuddy` 目录时刻意保持 `CODEBUDDY_CONFIG_DIR` 未设置，以兼容 `~/.codebuddy.json`）。
   - 与 `qoderclicn` 拥有独立二进制名不同，**CodeBuddy 国内版（`codebuddy.cn`）与国际版（`codebuddy.ai`）共用同一个 `codebuddy`（别名 `cbc`）CLI 二进制**！因此若不强制隔离 `CODEBUDDY_CONFIG_DIR` 与端点环境，同仓同时启动国际版与国内版 Worker 会发生凭证互相覆盖与会话串号。
2. **额度监控现状**：
   - `src/main/rate-limits/providers/` 下目前已接入 `claude`、`codex`、`gemini`、`opencode-go`、`kimi`、`minimax`（含 `overseas` / `cn` 双端点模式）、`grok`、`antigravity`、`cursor`、`copilot`、`zcode`（含国际/国内双站点）、`muse`、`deepseek`，**尚无 `codebuddy` provider**。
   - `StatsPane.tsx` 的 `UsageOverviewPane.tsx` 会汇总活跃额度与会话统计；状态栏通过 `RateLimitState` + `owner-usage-rate-limits.ts`（编译期穷举 `Record<UsageProviderKey, ...>`）渲染。
3. **桌面端 Bot 导入现状**：
   - `src/shared/bots/bot-import.ts` 的 `BOT_IMPORT_APPS` 为 `['openclaw', 'hermes', 'openbot', 'export']`，`src/main/bots/bot-import-sources.ts` 负责本地安全扫描，`src/cli/bots/bot-import-read-refusal.ts` 负责拒绝敏感密钥/数据库直读并通过 `redactBotText` 脱敏，`src/cli/skills/guides/orca-cli/references/bot-import.md` 驱动首轮生成 `NativeChatImportPlanCard.tsx` 兼容性导入预览卡片。

---

### Task 2.1：`codebuddy-cn` 区域变体接入、共用二进制双目录隔离与同仓多 Worker 并发支持

- **涉及精确文件路径**：
  - 修改：`src/shared/agent-launch/catalog/tui-agent.ts`（新增 `'codebuddy-cn'`）
  - 修改：`src/shared/agent-launch/catalog/tui-agent-display-names.ts`（`codebuddy: 'CodeBuddy'`, `'codebuddy-cn': 'CodeBuddy China'`）
  - 修改：`src/shared/agent-launch/catalog/tui-agent-config.ts`（新增 `'codebuddy-cn'`，复用 `detectCmd: 'codebuddy'`, `detectCmdAliases: ['cbc']`, `argvPromptSeparator: '--'`）
  - 修改：`src/shared/agent-launch/catalog/tui-agent-favicon-domains.ts` & `src/shared/agent-icons/codebuddy-cn.png`（`codebuddy` 映射 `codebuddy.ai`，`codebuddy-cn` 映射 `codebuddy.cn`）
  - 修改：`src/shared/agent-launch/permissions/tui-agent-permissions.ts` & `agent-chat-permission-support.ts`（`codebuddy-cn` 对齐 `CLAUDE_CHAT_PERMISSION_MODES` 与 `--dangerously-skip-permissions`）
  - 修改：`src/shared/bots/bot-agents.ts`（`BOT_AGENTS` 新增 `'codebuddy-cn'`）
  - 修改：`src/shared/agent-session/lifecycle/launch/agent-session-setup-commands.ts`（新增 `codebuddy-cn` 登录引导）
  - 修改：`src/main/codebuddy/codebuddy-acp-launch-spec.ts`（抽离共享工厂 `createCodeBuddyLaunchSpec`，导出 `CODEBUDDY_LAUNCH_SPEC` 与 `CODEBUDDY_CN_LAUNCH_SPEC`）
  - 修改：`src/main/acp/acp-dialects/codebuddy-dialect.ts`（兼容 `_meta` 中 `'codebuddy.ai/toolName'` 与 `'codebuddy.cn/toolName'` 双命名空间！）
  - 修改：`src/main/codebuddy/hook-service.ts`（新增 `codebuddyCnHookService`，指向 `.codebuddy-cn` 目录安装 `codebuddy-cn-hook` 脚本，Windows 保持 `usesWindowsCompatLauncher: true` 避免裸调缺失的 `pwsh`）
  - 修改：`src/main/ipc/pty/spawn/`（在终端 PTY 启动 `codebuddy-cn` 时自动注入 `CODEBUDDY_CONFIG_DIR = join(homedir(), '.codebuddy-cn')`，确保 TUI Worker 与 ACP Worker 目录完全一致）
  - 修改：`src/main/acp/launch/acp-launch-registry.ts`（注册 `CODEBUDDY_CN_LAUNCH_SPEC`）
  - 新增：`src/main/codebuddy/codebuddy-acp-launch-spec.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/main/codebuddy/codebuddy-acp-launch-spec.ts
  export type CodeBuddyRegionVariant = {
    readonly agent: 'codebuddy' | 'codebuddy-cn'
    /** 区域域名标识：国际版 codebuddy.ai，国内版 codebuddy.cn */
    readonly regionDomain: 'codebuddy.ai' | 'codebuddy.cn'
    /** 默认主目录子文件夹名：'.codebuddy' vs '.codebuddy-cn' */
    readonly defaultFolderName: '.codebuddy' | '.codebuddy-cn'
    /** 是否始终显式注入 CODEBUDDY_CONFIG_DIR（国内版必须为 true 以免落入国际版默认 ~/.codebuddy） */
    readonly alwaysInjectConfigDir: boolean
  }
  ```
- **跨平台设计与同仓多 Worker 并发边界条件**：
  1. **严禁硬编码路径**：国际版默认路径为 `join(homePath, '.codebuddy')`，国内版默认路径为 `join(homePath, '.codebuddy-cn')`（全部由 `os.homedir()` / `homePath` + `path.join()` 生成）。
  2. **同仓并发隔离不变量**：
     - `CODEBUDDY_LAUNCH_SPEC`（国际版）在默认主目录下保持不主动覆盖未设置的 `CODEBUDDY_CONFIG_DIR`（保护已有 `~/.codebuddy.json` MCP 配置），但会显式清理可能从父 Shell 污染继承的国内版路径（若父环境指向 `.codebuddy-cn` 则重置或隔离）。
     - `CODEBUDDY_CN_LAUNCH_SPEC`（国内版）**始终显式注入** `CODEBUDDY_CONFIG_DIR: home.path`（默认 `join(homePath, '.codebuddy-cn')`），并在首次 `prepare` 时以 `0o700` 创建目录及区域端点种子配置（若目录为空且未初始化，仅写入最小非凭证区域标识或透传 CLI 区域参数，绝不覆盖用户已有 `settings.json`）。
     - 由于每个 ACP 会话均为独立子进程（未启用冲突的跨区 `sharedServer`）且 `AcpAccountBinding.pin` 携带各自解析后的 `{ variable: 'CODEBUDDY_CONFIG_DIR', path }`，同一 Git 仓库/Worktree 下同时派发 `codebuddy` Worker 与 `codebuddy-cn` Worker 时，两者的登录 Token、会话存储、模型缓存与 Hook 状态在 Windows 11 和 macOS 上 100% 物理隔离、零锁冲突。
  3. **Dialect 双域名元数据兼容**：`src/main/acp/acp-dialects/codebuddy-dialect.ts` 当前硬编码了 `_meta['codebuddy.ai/toolName']` 和 `'codebuddy.ai/rawResponse'`；必须扩展为同时兼容 `'codebuddy.ai/*'` 与 `'codebuddy.cn/*'`，防止国内版 Bash 工具输出与退出码解析失效。
  4. **Windows CLI 查找一致性**：在 `installDirectories` 中同时覆盖 macOS/Linux 的 `join(homePath, '.local', 'bin')` 以及 Windows 11 的 npm 全局 bin 目录（`join(env.APPDATA || join(homePath, 'AppData', 'Roaming'), 'npm')`）和 `windowsLocalAppDataBinDirectories(env, homePath, 'codebuddy')`。
- **单元测试 / Mock 测试方案**：
  - `codebuddy-acp-launch-spec.test.ts`：
    - 验证 `CODEBUDDY_LAUNCH_SPEC` 与 `CODEBUDDY_CN_LAUNCH_SPEC` 在 Windows（`C:\Users\dev`）与 macOS（`/Users/dev`）下的 `account.resolve()` 与 `account.environment()` 输出。
    - 并发模拟测试：同一 `cwd` 下并行解析 `codebuddy` 与 `codebuddy-cn` 启动环境，断言 `CODEBUDDY_CONFIG_DIR` 互不污染、Session History `rowAgents` 各自归属。
    - 在 `codebuddy-dialect.test.ts` 中新增 `'codebuddy.cn/toolName'` 与 `'codebuddy.cn/rawResponse'` 的工具流式归一单测。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/codebuddy/codebuddy-acp-launch-spec.test.ts src/main/acp/acp-dialects/codebuddy-dialect.test.ts --maxWorkers=2`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
- **完成标准（DoD）**：
  - `codebuddy` 与 `codebuddy-cn` 共用同一 `codebuddy` 二进制可在同一工作区并行启动多个 Chat / TUI / Orchestration Worker，凭证、配置与会话记录完全隔离。

---

### Task 2.2：CodeBuddy（含国际版 & 国内版双区）只读额度拉取器与 Usage / Stats 面板打通

- **涉及精确文件路径**：
  - 新增：`src/main/rate-limits/providers/codebuddy/codebuddy-usage-credentials.ts`
  - 新增：`src/main/rate-limits/providers/codebuddy/codebuddy-usage-mapping.ts`
  - 新增：`src/main/rate-limits/providers/codebuddy/codebuddy-usage-fetcher.ts`
  - 新增：`src/main/rate-limits/providers/codebuddy/codebuddy-usage-fetcher.test.ts`
  - 新增：`src/main/rate-limits/service/service-codebuddy-usage-fetch.ts`
  - 修改：`src/shared/agent-usage/rate-limits/rate-limit-types.ts`（`ProviderRateLimits['provider']` 与 `RateLimitState` 新增 `'codebuddy'` / `'codebuddy-cn'` 或双区 `buckets` 聚合结构）
  - 修改：`src/shared/agent-usage/rate-limits/rate-limit-state-factory.ts`（初始化默认值）
  - 修改：`src/main/rate-limits/service/service-types.ts` & `service-full-cycle-fetchers.ts` & `rate-limit-service.ts`（接入轮询周期与单 provider 刷新）
  - 修改：`src/renderer/src/components/status-bar/usage/owner-usage-rate-limits.ts` & 状态栏可见性与 Appearance 开关检索项
  - 修改：`src/renderer/src/components/stats/usage-overview-sections.tsx` & `usage-provider-normalization.ts`（接入 Stats & Usage Overview 展示）
- **核心类型 / 数据结构**：
  ```ts
  // src/main/rate-limits/providers/codebuddy/codebuddy-usage-credentials.ts
  export type CodeBuddyUsageRegion = 'global' | 'cn'

  export type CodeBuddyReadOnlyCredential = {
    readonly region: CodeBuddyUsageRegion
    /** 配置目录来源（如 ~/.codebuddy 或 ~/.codebuddy-cn），仅用于归因标识 */
    readonly configDir: string
    /** 站点基础域名：codebuddy.ai 或 codebuddy.cn */
    readonly endpointHost: 'codebuddy.ai' | 'codebuddy.cn'
    /** 内存态只读 Bearer/Session 令牌，严禁落盘、严禁记入日志或传往 Renderer */
    readonly accessToken: string
    /** 凭证指纹（SHA-256 截断），用于检测刷新期间用户是否切换了账号 */
    readonly authProvenance: string
  }
  ```
- **只读安全红线与边界条件**：
  1. **绝对只读（Read-Only）契约**：
     - 仅以只读方式（`openLocalRegularFile` + `readLocalFileBounded`，大小上限 `256 KiB`，拒绝符号链接穿越）读取 `join(homedir(), '.codebuddy')`（及环境变量 `CODEBUDDY_CONFIG_DIR`）与 `join(homedir(), '.codebuddy-cn')` 下的本地认证/配置快照（或调用官方无副作用 CLI 用量查询子命令）。
     - **严禁写入、修改或刷新用户凭证文件**！当检测到本地 `accessToken` 缺失或服务端返回 `401/403`（Token 过期）时，直接返回 `{ status: 'unavailable', usageMetadata: { failureKind: 'stale-token' } }`，提示用户在对应区域的 `codebuddy` 终端中重新登录，**绝不发起 OAuth refresh_token 换票写回磁盘**，防止与正在运行的 `codebuddy` CLI 产生 refresh token 旋转竞争（Token Rotation Race）导致用户掉线！
  2. **双区并存呈现**：
     - 支持同时检测 `.codebuddy`（国际版 `codebuddy.ai`）和 `.codebuddy-cn`（国内版 `codebuddy.cn`）：在 `RateLimitState` 中提供独立的 `codebuddy` 与 `codebuddyCn`（或在 `codebuddy` 下以 `group: 'CodeBuddy (Global)'` / `'CodeBuddy (CN)'` 的 `RateLimitBucket[]` 分组展示，并与 `owner-usage-rate-limits.ts` 的远程主机归属占位机制完全对齐）。
     - 请求全程通过 `getMainHttpClient().fetch`（自动继承 Orca 配置的 `httpProxyUrl` 系统代理、`credentials: 'omit'`、`redirect: 'error'`、15s `abortSignalWithTimeout`），并对任何异常消息执行 `redactCredential(msg, accessToken)` 脱敏。
     - 遵守 `429 Retry-After` 退避（`parseUsageRetryAfterMs` -> `usageMetadata.retryAtMs`），刷新前后二次校验 `authProvenance`，若中途账号变更则丢弃过期读数。
- **单元测试 / Mock 测试方案**：
  - `codebuddy-usage-fetcher.test.ts`：
    - 构造临时目录模拟 `.codebuddy` 与 `.codebuddy-cn` 双区凭证文件，验证 `os.homedir()` + `path.join()` 跨平台读取。
    - 验证只读不变量：记录文件 `mtimeMs` 与字节哈希，断言拉取成功、`401` 过期、`429` 限流、`500` 错误后原凭证文件字节与 `mtimeMs` **零变化**。
    - 验证错误信息中若回显了 Token 字符串会被 100% 替换为 `[redacted]`。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/rate-limits/providers/codebuddy/codebuddy-usage-fetcher.test.ts src/renderer/src/components/status-bar/usage/owner-usage-rate-limits.test.ts --maxWorkers=2`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - 状态栏 Usage 弹窗与 Settings > Stats & Usage Overview 能准确展示 CodeBuddy 国际版与国内版配额进度与重置时间；全链路零凭证写操作、零密钥泄露。

---

### Task 2.3：WorkBuddy 桌面端（`~/.workbuddy`）接入 `orca bot import sources` 与兼容性导入预览

- **涉及精确文件路径**：
  - 修改：`src/shared/bots/bot-import.ts`（`BOT_IMPORT_APPS` 新增 `'workbuddy'`，`BOT_IMPORT_APP_LABELS` 新增 `workbuddy: 'WorkBuddy'`）
  - 修改：`src/main/bots/bot-import-sources.ts`（新增 `workBuddy(input: BotImportSourcesEnv)` 扫描器并接入 `findBotImportSources`）
  - 修改：`src/cli/bots/bot-import.ts`（更新空列表提示文案以包含 WorkBuddy）
  - 修改：`src/cli/bots/bot-import-read-refusal.ts`（审计并补充 WorkBuddy 本地存储中敏感认证/Cookie/Token/SQLite 原始库文件名到 `NEVER_READ_NAME` / `NEVER_READ_FOLDER`）
  - 修改：`src/cli/skills/guides/orca-cli/references/bot-import.md`（新增 `### WorkBuddy` 章节，明确 `SOUL.md`、`IDENTITY.md`、`USER.md`、`MEMORY.md`、`skills/` 与本地存储安全只读规范，并运行 `pnpm generate:bundled-skill-guides` 同步生成产物）
  - 修改：`src/renderer/src/components/bots/ImportBotDialog.tsx` & `ImportBotSourceTitle.tsx`（UI 导入弹窗展示 WorkBuddy 来源及兼容性提示）
  - 修改：`src/main/bots/bot-import-sources.test.ts` & `src/cli/bots/bot-import-read-refusal.test.ts` & `src/cli/bots/bot-import.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/bots/bot-import.ts
  export const BOT_IMPORT_APPS = ['openclaw', 'hermes', 'openbot', 'workbuddy', 'export'] as const
  export type BotImportApp = (typeof BOT_IMPORT_APPS)[number]

  export const BOT_IMPORT_APP_LABELS: Record<BotImportApp, string> = {
    openclaw: 'OpenClaw',
    hermes: 'Hermes',
    openbot: 'OpenBot',
    workbuddy: 'WorkBuddy',
    export: 'another app'
  }
  ```
- **目录扫描、兼容性导入预览与合规边界**：
  1. **跨平台路径扫描（`workBuddy(input)`）**：
     - 根目录通过 `input.env.WORKBUDDY_HOME?.trim() || join(input.home, '.workbuddy')` 解析（Windows 11 为 `C:\Users\<user>\.workbuddy`，macOS 为 `/Users/<user>/.workbuddy`，严禁硬编码 `~/.workbuddy`）。
     - 同时兼容单工作区布局（根目录下直接含 `SOUL.md` / `IDENTITY.md` / `USER.md` / `MEMORY.md` / `skills/`）与多 Agent/Workspace 子目录布局（如 `agents/<id>`、`workspaces/<id>` 或 `profiles/<id>`，上限 `MAX_BOTS_PER_APP = 24`）。
     - 复用 `identityName(workspace)` 只读提取 `IDENTITY.md` 中的 `- **Name:** ...` 作为候选 Bot 名称，缺省回退 `botNameFromId(agent)` 或 `'WorkBuddy'`。
     - 支持二次增量导入识别（匹配 `bot.importedFrom?.app === 'workbuddy' && bot.importedFrom.path === candidate.absolutePath`）。
  2. **敏感数据零读取与脱敏预览**：
     - `bot-import-read-refusal.ts` 拦截 `.workbuddy` 下所有登录凭证、Cookie、Session Storage、LevelDB/SQLite 原始会话库、`.env`、`*token*`、`*secret*`；对于本地存储中的自动化/定时任务或 MCP 工具列表，仅允许提取非敏感元数据（名称、cron 表达式、prompt、MCP command/url，**剔除所有 `env`/`headers`/`apiKey`**）并经 `orca bot import read` 的 `redactBotText` 二次脱敏。
     - 导入 Bot 在首轮读取 `SOUL.md`（人格灵魂 -> `comes`）、`IDENTITY.md`（名称与角色定位 -> `comes`）、`USER.md`（用户画像偏好 -> `comes` / `changed` 并入 Memory）、`MEMORY.md` 及 `memory/*.md`（长期记忆 -> `comes`）、`skills/<name>/SKILL.md`（排除内置 bundled skills 后 -> `comes` 映射为 Orca abilities），并通过 `orca bot import plan --file import/plan.json` 渲染 `NativeChatImportPlanCard` 兼容性导入预览卡片（清晰列出 `comes`、`changed`、`already`、`stays`，所有定时任务默认 `--disabled` 暂停态导入以防双跑）。
  3. **合规红线**：仅做本地文件系统用户自有配置资产（Persona / Memory / Skills）的只读迁移，**严禁抓取 WorkBuddy 桌面端私有 API 凭证用于构建任何违规反代服务**。
- **单元测试 / Mock 测试方案**：
  - `bot-import-sources.test.ts`：在临时 `home` 目录构造 `.workbuddy`（含 `SOUL.md`、`IDENTITY.md`、`USER.md`、`MEMORY.md`、`skills/custom-skill/SKILL.md` 及多子 Agent 布局），测试 Windows 与 macOS 路径格式下的 `findBotImportSources` 输出与 `importedAs` 二次导入关联。
  - `bot-import-read-refusal.test.ts`：断言 `.workbuddy` 下的 `auth.json`、`cookies.sqlite`、`Local Storage`、`.env` 等路径 100% 被 `botImportReadRefusal` 拒绝。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/bots/bot-import-sources.test.ts src/cli/bots/bot-import-read-refusal.test.ts src/cli/bots/bot-import.test.ts --maxWorkers=2`
  - `pnpm verify:bundled-skill-guides`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
  - `pnpm tc:cli`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - `orca bot import sources` 与 UI「Import from another app」弹窗在 Windows 11 和 macOS 上可自动发现 `.workbuddy` 资产，完整预览并安全导入 `SOUL.md`、`IDENTITY.md`、`USER.md`、`MEMORY.md` 与用户自定义 `skills`，全程零凭证读取、零反代。


---

## 5. Phase 3：Muse Code + DeepSeek Harness（`dsh`）深度补齐

### Phase 3 调研发现摘要
1. **Muse Code（`muse`）真实代码现状**：
   - `TuiAgent` 已包含 `'muse'`（`src/shared/agent-launch/catalog/tui-agent-config.ts` 第 308 行：`launchCmd: 'muse --trust-workspace'`，`promptInjectionMode: 'stdin-after-start'`，`windowsInputRecordPasteNewline: 'alt-enter'`）。
   - 已具备 TUI Hook 注入（`src/main/muse/hook-service.ts`、`hook-settings.ts`、`hook-config-json.ts`，通过 `resolveXdgAppConfigDirectory(..., home, 'muse')` 定位 `settings.json`）、AI Vault 会话扫描器（`src/main/ai-vault/scanners/muse/`）、额度拉取器（`src/main/rate-limits/providers/muse/muse-usage-fetcher.ts` 调用 `muse usage --json`，注入 `MUSE_PROBE_ENV` 禁用自动升级与交互登录）及 `MuseUsagePane.tsx`。
   - **四大核心缺口**：
     1. 无 `src/main/muse/muse-acp-launch-spec.ts` 与 `muse-dialect.ts`，未加入 `ACP_LAUNCH_SPECS`、`NATIVE_CHAT_AGENTS`、`BOT_AGENTS`、`AGENT_SESSION_SETUP_COMMANDS`；
     2. `src/shared/agent-session/options/catalog-providers/agent-session-option-catalog-muse.ts` 中 `models: []` 为空静态列表，缺少模型与推理强度（reasoning effort）动态发现；
     3. `src/shared/agent-accounts/managed-account-types.ts` 中 `ManagedDataAccountProvider` 仅为 `'opencode' | 'devin'`，`src/cli/accounts/account.ts` 第 254 行拒绝 `--agent muse`；
     4. 缺少 **Standard Mode vs Contributor Mode** 隐私/计费强护栏及防止额度耗尽/未登录时静默回退按量付费 API 的环境隔离机制，且缺少 Windows PowerShell 环境下的语音/跨会话通信特性降级声明。
2. **DeepSeek Harness（`dsh`）真实代码现状**：
   - **审批暂停误显为 `working` 的精确根因**：
     - `src/main/dsh/hook-settings.ts` 第 16 行 `DSH_HOOK_EVENTS` 仅订阅了 `['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStart', 'SubagentStop']`，**遗漏了 `'PermissionRequest'` 与 `'Notification'`**；
     - `src/shared/agent-hook-listener/providers/dsh/dsh-events.ts` 第 202–223 行 `normalizeDshEvent()` 中，`PreToolUse` 仅在 `isAskUserQuestionTool(toolName)` 时返回 `'waiting'`，其余工具调用一律返回 `'working'`，而 `PermissionRequest` / `Notification` 落入 `default: return null`；
     - `src/main/runtime/agent-state-rules/dsh.json` 的 `anchors` 与 `rules` 均为空数组 `[]`，导致 TUI 终端弹出权限审批确认框时亦无屏幕状态机兜底将其置为 `'waiting'`。
   - **Zstandard 压缩 transcript 现状与真实缺口**：
     - 仓库基于 `electron@45.6.1`（内置 **Node.js 24**），`src/main/native-chat/transcript-streaming/transcript-zstd-decompression.ts` **已采用 Node 24 原生内置 `node:zlib` 的 `createZstdDecompress`**（零外部 `zstd` 二进制依赖，天然同时支持 Windows 11 x64 与 macOS arm64/x64），并在 `src/main/ai-vault/parsing/session-scanner-jsonl-reader.ts` 中支持多帧拼接（concatenated frames）`.jsonl.zstd` 增量续扫与截断帧抢救；
     - **但核查发现 3 处漏网缺口**：① `src/shared/dsh-session-log.ts` 第 12 行 `DSH_SESSION_FILE_PATTERN` 与 `src/main/ai-vault/scanners/dsh/session-scanner-dsh-source.ts` 第 29 行仅匹配 `.jsonl` 与 `.zstd`，**遗漏了 `.zst` 短扩展名**（而 `isZstdTranscriptPath` 支持 `.zst`）；② `session-scanner-jsonl-reader.ts` 第 103 行调用 `zstdTranscriptStream(rawStream)` **未传入 `MAX_ZSTD_TRANSCRIPT_DECOMPRESSED_BYTES`（64 MiB）上限**（默认 `Infinity`，存在异常大压缩帧撑爆主进程/Worker 内存的隐患）；③ `src/shared/ai-vault/search/ai-vault-search-agent-compatibility.ts` 与全文搜索 Worker 需显式覆盖 `dsh` 压缩会话流式索引。
   - **原生 ACP（`packages/acp`）演进基线**：`src/main/dsh/dsh-acp-launch-spec.ts` 当前固定调用 `dsh --profile acp`，并因旧 profile 限制标记了 `resumePreference: 'resume'` 与 `keepsEverySession: true`。

---

### Task 3.1：Muse Code 原生结构化 Chat、ACP Bot、动态模型/推理强度发现与 Windows 降级适配

- **涉及精确文件路径**：
  - 新增：`src/main/muse/muse-acp-launch-spec.ts`
  - 新增：`src/main/acp/acp-dialects/muse-dialect.ts`
  - 修改：`src/main/acp/launch/acp-launch-registry.ts`（注册 `muse: MUSE_LAUNCH_SPEC`）
  - 修改：`src/shared/agent-launch/choices/structured-native-chat-launch-route.ts`（将 `'muse'` 加入 `NATIVE_CHAT_AGENTS`）
  - 修改：`src/shared/bots/bot-agents.ts`（将 `'muse'` 加入 `BOT_AGENTS` 与 `ACP_BOT_AGENTS`）
  - 修改：`src/shared/agent-launch/catalog/acp-chat-command-display.ts`（增加 `muse` 命令显示文案）
  - 修改：`src/shared/agent-launch/permissions/agent-chat-permission-support.ts`（注册 `muse` 聊天权限支持集）
  - 修改：`src/shared/agent-session/lifecycle/launch/agent-session-setup-commands.ts`（补充 `muse` 安装引导命令：macOS/Linux `curl -fsSL https://dev.meta.ai/install.sh | bash` 与 Windows PowerShell `irm https://dev.meta.ai/install.ps1 | iex`）
  - 修改：`src/shared/agent-session/options/catalog-providers/agent-session-option-catalog-muse.ts`（对接动态模型目录与推理强度枚举）
  - 新增：`src/main/muse/muse-acp-launch-spec.test.ts` & `src/main/acp/acp-dialects/muse-dialect.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/main/muse/muse-acp-launch-spec.ts
  import { join } from 'node:path'
  import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
  import { resolveXdgAppConfigDirectory } from '../../shared/agent-launch/environment/xdg-app-config-directory'
  import { MUSE_ACP_DIALECT } from '../acp/acp-dialects/muse-dialect'
  import { MUSE_ACCOUNT_BINDING } from './muse-acp-account-binding'
  import { scrubMuseImplicitPaidApiEnv, verifyMuseModeBeforeLaunch } from './muse-billing-privacy-guard'

  /** Muse Code 推理强度标准档位（与会话配置项动态交集对齐） */
  export const MUSE_REASONING_EFFORT_LEVELS = [
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
    'ultra'
  ] as const
  export type MuseReasoningEffortLevel = (typeof MUSE_REASONING_EFFORT_LEVELS)[number]

  export const MUSE_LAUNCH_SPEC: AcpLaunchSpec = {
    dialect: MUSE_ACP_DIALECT,
    command: 'muse',
    args: (context) => {
      const baseArgs = ['acp', '--trust-workspace']
      // 显式透传隐私/训练模式开关，绝不依赖 CLI 隐式默认值
      if (context.musePrivacyMode === 'standard') {
        baseArgs.push('--contributor-mode', 'off')
      } else if (context.musePrivacyMode === 'contributor') {
        baseArgs.push('--contributor-mode', 'on')
      }
      if (context.permissionMode === 'full-access') {
        baseArgs.push('--yolo')
      }
      return baseArgs
    },
    accountBinding: MUSE_ACCOUNT_BINDING,
    scrubEnvironment: scrubMuseImplicitPaidApiEnv,
    launchGate: verifyMuseModeBeforeLaunch,
    mcpTransportPolicy: {
      allowedTransports: ['stdio', 'http']
    },
    // 通过隔离临时会话按需探测当前账号真实可用模型与推理强度档位
    modelDiscovery: {
      kind: 'session',
      listingNamesConfiguredModel: true,
      inPrivateFolder: true,
      listsOnDemand: true
    },
    modelConfigFiles: (homePath, env, platform) => [
      join(resolveXdgAppConfigDirectory(platform, env, homePath, 'muse'), 'settings.json')
    ],
    permissionModeConfig: {
      configIds: ['mode', 'permission_mode'],
      values: {
        default: ['default', 'ask'],
        'auto-edit': ['auto-edit', 'acceptEdits'],
        plan: ['plan'],
        'full-access': ['bypassPermissions', 'yolo', 'full-access']
      }
    }
  }
  ```
- **跨平台（Windows 11 PowerShell + macOS）与边界条件**：
  1. **动态模型与推理强度发现**：复用 `src/main/acp/discovery/acp-model-catalog-probe.ts` 的 `session` 探测通道，在系统临时隔离目录启动一次只读 ACP 握手（`newSession` -> 读取 `configOptions` 中的 `model` 与 `reasoning_effort` / `thinking_level` 选择器 -> `closeSession`），缓存至内存并在 `settings.json` 或托管账号切换时自动失效刷新，彻底替换 `agent-session-option-catalog-muse.ts` 中的空数组 `models: []`。
  2. **Windows PowerShell 执行环境兼容**：
     - TUI 模式下保持 `windowsInputRecordPasteNewline: 'alt-enter'` 与 PowerShell profile 注入兼容；Hook 脚本继续走 `src/main/muse/hook-service.ts` 的 `.cmd` / PowerShell 双轨包装器。
     - 配置路径通过 `resolveXdgAppConfigDirectory(platform, env, homePath, 'muse')` 解析（macOS 为 `join(homePath, '.config', 'muse')`，Windows 在未设 `XDG_CONFIG_HOME` 时按 Muse CLI 契约兼容 `APPDATA` / `.config/muse` 双探测）。
  3. **Windows 暂不支持特性的优雅降级**：
     - Muse Code Windows 原生版本暂不支持终端语音输入（`/voice`）及本地 Unix Domain Socket 跨会话直连通信（peer `session-message`）。
     - 在 `MUSE_ACP_DIALECT` 中配置平台条件屏蔽：`withheldCommands: process.platform === 'win32' ? ['voice', 'session-message'] : []`；在 Native Chat 斜杠命令面板与 TUI 能力提示中，当 `platform === 'win32'` 时自动隐藏或置灰 `/voice` 与原生 peer messaging，并引导使用 Orca 宿主跨平台编排通道（`orca dispatch` / `orca mail`）。
- **单元测试 / Mock 测试方案**：
  - `muse-acp-launch-spec.test.ts`：覆盖 `standard` / `contributor` 参数构造、动态模型与推理强度解析、`win32` 与 `darwin` 下 `modelConfigFiles` 路径生成。
  - `muse-dialect.test.ts`：模拟 `win32` 与 `darwin` 平台，断言 `withheldCommands` 对 `voice` 和 `session-message` 的降级过滤行为。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/muse/muse-acp-launch-spec.test.ts src/main/acp/acp-dialects/muse-dialect.test.ts --maxWorkers=2`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - Muse Code 可在 Windows 11 与 macOS 的 Native Chat、ACP Bots 与 Worker 编排中正常启动，模型与推理强度下拉框动态展示真实可用选项，Windows 下无语音/跨会话通信报错崩溃。

---

### Task 3.2：Muse 托管多账号接入（`orca account add --agent muse`）

- **涉及精确文件路径**：
  - 修改：`src/shared/agent-accounts/managed-account-types.ts`（扩展 `ManagedDataAccountProvider`）
  - 新增：`src/main/muse/muse-acp-account-binding.ts`
  - 修改：`src/shared/agent-launch/environment/managed-data-account-environment.ts`（为 `'muse'` 注入隔离 `XDG_CONFIG_HOME`、`XDG_DATA_HOME`、`XDG_STATE_HOME`）
  - 修改：`src/main/managed-data-accounts/credential-capture.ts`（新增 Muse 隔离登录目录凭证文件校验与 `0o600` 安全归档）
  - 修改：`src/main/managed-data-accounts/service.ts`（支持 `muse` 账号添加登录流、列表、切换与删除）
  - 修改：`src/cli/accounts/account.ts`、`src/cli/accounts/data-account-commands.ts`、`src/cli/specs/account.ts`、`src/cli/accounts/account-selection.ts`、`src/cli/accounts/account-list-format.ts`（打通 `orca account add|list|use|remove --agent muse`）
  - 修改：`src/main/rate-limits/providers/muse/muse-usage-fetcher.ts`（支持按激活的托管账号隔离环境拉取对应 Muse 账号配额）
  - 新增：`src/main/managed-data-accounts/muse-managed-account.test.ts` & 修改 `src/cli/accounts/account.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/agent-accounts/managed-account-types.ts
  export const MANAGED_DATA_ACCOUNT_PROVIDERS = ['opencode', 'devin', 'muse'] as const
  export type ManagedDataAccountProvider = (typeof MANAGED_DATA_ACCOUNT_PROVIDERS)[number]
  ```
- **跨平台与安全边界条件**：
  1. **隔离登录捕获**：执行 `orca account add <label> --agent muse` 时，Orca 在 `join(userDataPath, 'managed-accounts', 'muse', accountId)` 下创建独立 `xdg-config`、`xdg-data`、`xdg-state` 子目录（目录权限 `0o700`），注入子进程启动 `muse auth login`（Windows 经 `resolveWindowsCmdShim` / `.exe` 启动，macOS 原生启动）。
  2. **安全校验（对齐 `credential-capture.ts`）**：登录退出后校验认证产物必须为 `isFile()` 正规文件（拒绝符号链接防越权软链攻击、单文件大小上限 `16 MiB`），使用 `writeSecureFile(..., 0o600)` 持久化，绝不在 CLI stdout 或日志中回显 access/refresh token。
  3. **多账号并发 Worker 绑定**：`MUSE_ACCOUNT_BINDING` 在会话启动时按会话选定的 `accountId` 注入隔离 XDG 环境变量，使同一台机器可同时运行不同 Muse 账号的多个会话而不互相覆盖宿主默认配置。
- **单元测试 / Mock 测试方案**：
  - `muse-managed-account.test.ts`：模拟 `orca account add work-muse --agent muse` 登录成功、符号链接拒绝、超体积文件拒绝、多账号环境变量隔离注入，以及 Windows 大小写不敏感环境变量覆盖。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/managed-data-accounts/muse-managed-account.test.ts src/cli/accounts/account.test.ts --maxWorkers=2`
  - `pnpm tc:node`
  - `pnpm tc:cli`
- **完成标准（DoD）**：
  - `orca account add --agent muse`、`orca account list --agent muse`、`orca account use` 在 Windows 11 与 macOS 下完整可用，并可与 Native Chat / Bots 账号选择器联动。

---

### Task 3.3：Muse Standard Mode vs Contributor Mode 强护栏（严禁静默回退按量付费 API）

- **涉及精确文件路径**：
  - 新增：`src/shared/agent-accounts/muse/muse-mode-policy.ts`
  - 新增：`src/main/muse/muse-billing-privacy-guard.ts`
  - 修改：`src/shared/settings/global-settings-types.ts`（新增 `museModePolicy` 持久化配置项）
  - 修改：`src/renderer/src/components/native-chat/`（在 Muse 会话顶部状态条渲染显式模式徽章：`Standard Mode · 零训练` vs `Contributor Mode · 允许训练`，以及首次启动确认弹窗）
  - 修改：`src/renderer/src/components/stats/MuseUsagePane.tsx`（同步展示当前隐私/计费模式与按量 API 回退锁状态）
  - 新增：`src/main/muse/muse-billing-privacy-guard.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/agent-accounts/muse/muse-mode-policy.ts
  /**
   * Muse 隐私与计费运行模式：
   * - 'standard'：强制传 --contributor-mode off，严禁将代码/对话用于模型训练
   * - 'contributor'：显式传 --contributor-mode on，允许数据共享换取 Contributor 订阅额度
   */
  export type MusePrivacyMode = 'standard' | 'contributor'

  export interface MuseModePolicySettings {
    /** 用户显式确认的模式；未确认前为 null，触发首次启动阻断式确认卡 */
    confirmedPrivacyMode: MusePrivacyMode | null
    /**
     * 是否允许在订阅额度耗尽或未登录时回退至按量付费 API Key。
     * 硬性默认 false —— 无用户明确授权时严禁静默回退到按量计费 API！
     */
    allowPaidApiFallback: boolean
  }

  export const DEFAULT_MUSE_MODE_POLICY: MuseModePolicySettings = {
    confirmedPrivacyMode: null,
    allowPaidApiFallback: false
  }
  ```
- **强护栏执行机制与边界条件**：
  1. **禁止未确认隐私模式静默启动**：
     - Muse Code CLI 原生默认行为往往倾向开启 Contributor Mode（数据可用于训练）。在 Orca 中，当 `confirmedPrivacyMode === null` 时，`verifyMuseModeBeforeLaunch` 在启动 ACP / TUI / Bot 会话前直接拦截并弹出显式双选确认卡，清晰告知两种模式的数据训练与计费差异；用户未做选择前绝不静默启动会话上传业务代码。
     - Bot / 无人值守 Worker 编排场景若未在配置或托管账号策略中显式指定 `confirmedPrivacyMode`，默认按安全优先回退拒绝启动并返回明确错误码 `muse_privacy_mode_unconfirmed`。
  2. **物理剥离隐式 API Key（杜绝静默回退按量付费 API）**：
     - 当 `allowPaidApiFallback === false`（默认值）时，`scrubMuseImplicitPaidApiEnv(env, platform)` 在启动子进程前按大小写无关规则（兼容 Windows 环境变量大小写）强制剔除宿主机 shell 环境中可能残留的按量计费环境变量（如 `MUSE_API_KEY`、`META_API_KEY`、`LLAMA_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`），并在隔离配置副本中屏蔽 `apiKey` 字段，确保进程**仅能使用订阅 OAuth 凭证**。
     - 当探测到 `muse usage --json` 返回配额耗尽（`allowance_exhausted` / `429`）或订阅会话过期时，Orca 立即中止请求并展示结构化提示（「订阅额度已用尽；当前已锁定禁止按量 API 回退，避免产生非预期账单」），**绝对禁止**自动降级去读取环境变量中的按量 API Key。
     - 仅当用户在 Settings -> Agents -> Muse 中主动打开「允许按量付费 API 回退」开关并通过二次风险确认（写明按 Token 计费提示）使 `allowPaidApiFallback === true` 后，才保留用户显式绑定的 API Key，且在聊天框显著标注 `Pay-as-you-go API Active` 橙色警示徽章。
- **单元测试 / Mock 测试方案**：
  - `muse-billing-privacy-guard.test.ts`：
    - 测试 `confirmedPrivacyMode === null` 时 `verifyMuseModeBeforeLaunch` 100% 阻断启动；
    - 测试 `allowPaidApiFallback === false` 时，即使宿主 `process.env` 存在 `MUSE_API_KEY` / `muse_api_key`（Windows 大小写变体），子进程 `env` 中也已被彻底剥离；
    - 测试订阅额度耗尽错误码返回时不会触发任何 API Key 重试路径。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/muse/muse-billing-privacy-guard.test.ts --maxWorkers=2`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - Standard Mode 与 Contributor Mode 边界清晰可见、启动参数显式固化；在任何平台与环境变量污染场景下，未经用户明确授权绝不发生静默按量付费 API 回退。

---

### Task 3.4：DeepSeek Harness（`dsh`）审批等待事件识别（修复审批暂停误显为 `working`）

- **涉及精确文件路径**：
  - 修改：`src/main/dsh/hook-settings.ts`（扩展 `DSH_HOOK_EVENTS`，纳入 `'PermissionRequest'` 与 `'Notification'`）
  - 修改：`src/shared/agent-hook-listener/providers/dsh/dsh-events.ts`（在 `normalizeDshEvent` 中增加审批等待事件与权限挂起负载识别，输出 `'waiting'`）
  - 修改：`src/main/runtime/agent-state-rules/dsh.json`（补充 TUI 终端权限审批提示框的屏幕 anchor / rule 兜底规则）
  - 修改：`src/main/acp/acp-dialects/dsh-dialect.ts`（确保 ACP 模式下 `session/request_permission` 期间会话生命周期状态同步标记为 `waiting` 并在决议后恢复 `working`）
  - 修改：`src/shared/agent-hook-listener/providers/dsh/dsh-events.test.ts` & `src/main/dsh/hook-settings.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/main/dsh/hook-settings.ts
  export const DSH_HOOK_EVENTS = [
    'SessionStart',
    'UserPromptSubmit',
    'PreToolUse',
    'PermissionRequest',
    'Notification',
    'PostToolUse',
    'Stop',
    'SubagentStart',
    'SubagentStop'
  ] as const

  // src/shared/agent-hook-listener/providers/dsh/dsh-events.ts 关键判定辅助
  const DSH_PERMISSION_NOTIFICATION_TYPES = new Set([
    'permission_prompt',
    'approval_required',
    'tool_permission_request',
    'elicitation_dialog'
  ])

  function isDshApprovalWaitingPayload(
    eventName: string,
    payload: Record<string, unknown>
  ): boolean {
    if (eventName === 'PermissionRequest') {
      return true
    }
    if (eventName === 'Notification') {
      const notificationType = typeof payload.notification_type === 'string'
        ? payload.notification_type
        : typeof payload.type === 'string'
          ? payload.type
          : ''
      if (DSH_PERMISSION_NOTIFICATION_TYPES.has(notificationType)) {
        return true
      }
      const message = typeof payload.message === 'string' ? payload.message : ''
      return /\b(approve|approval|permission|allow\s+this\s+action)\b/i.test(message)
    }
    if (eventName === 'PreToolUse') {
      return payload.requires_approval === true || payload.permission_decision === 'ask'
    }
    return false
  }
  ```
- **状态流转与跨平台边界条件**：
  1. **Hook 主通道精准流转**：
     - 当 `dsh` 触发 `PermissionRequest`、`Notification`（类型为 `permission_prompt` / `approval_required`）或携带 `requires_approval: true` 的 `PreToolUse` 时，若非子 Agent 事件（`!isChildAgentEvent(payload)`），`normalizeDshEvent()` 立即产出 `status: 'waiting'`（触发侧边栏橙色等待审批徽章与系统通知提醒）。
     - 当用户批准后触发 `PostToolUse`、拒绝后触发 `Stop` 或再次输入触发 `UserPromptSubmit` 时，状态分别准确跃迁回 `'working'` 或 `'idle'`，不会卡死在 `'waiting'`。
     - 子 Agent 事件（携带 `agent_id` / `subagent_id`）若有权限审批需求且阻塞顶层终端，仅在 `payload.blocks_parent !== false` 的 `PermissionRequest` 上透传 `'waiting'`，普通子 Agent `PreToolUse`/`Stop` 仍维持隔离不闪断父会话状态。
  2. **旧版 Hook 包兼容与 TUI 屏幕规则兜底**：
     - 对于宿主机安装的旧版 `@deepseek-ai/dsh-hooks-claude-code`（若忽略未知键 `PermissionRequest`），`dsh` `settings.json` 采用键值对象挂载，未知事件键不会导致 `dsh` 启动报错；同时在 `src/main/runtime/agent-state-rules/dsh.json` 中补齐 TUI 审批交互框特征匹配规则（如匹配底部 `[Allow] / [Deny]`、`Approve tool execution?`、`Allow once` 等终端锚点），确保即使未触发新版 Hook 事件，PTY 终端也能在 Windows ConPTY 与 macOS PTY 下准确切换至 `waiting`。
- **单元测试 / Mock 测试方案**：
  - `dsh-events.test.ts`：覆盖 `PermissionRequest` -> `'waiting'`、`Notification(permission_prompt)` -> `'waiting'`、普通 `Notification(info)` -> `null`、`PreToolUse(Bash)` -> `'working'` -> `PermissionRequest` -> `'waiting'` -> `PostToolUse` -> `'working'` -> `Stop` -> `'idle'` 全链路状态机测试，以及子 Agent 审批冒泡与非审批事件隔离测试。
  - `hook-settings.test.ts`：验证幂等写入/升级已有 `~/.dsh/settings.json`（路径由 `join(home, '.dsh', 'settings.json')` 生成）时自动补齐新增的 `PermissionRequest` 与 `Notification` hook 条目且不破坏用户原有自定义 hooks。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/shared/agent-hook-listener/providers/dsh/dsh-events.test.ts src/main/dsh/hook-settings.test.ts --maxWorkers=2`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - `dsh` 在 TUI 与 Native Chat 中遇到命令/文件审批暂停时，标签页、侧边栏与状态机在 500ms 内准确显示为 `waiting`（等待用户操作），不再误显为 `working`。

---

### Task 3.5：DSH Session History 扫描器 Zstandard 解压跨平台加固（`.zst`/`.zstd`、内存预算与全文检索）

- **涉及精确文件路径**：
  - 修改：`src/shared/dsh-session-log.ts`（扩展 `DSH_SESSION_FILE_PATTERN` 同时兼容 `.jsonl.zstd` 与 `.jsonl.zst`）
  - 修改：`src/main/ai-vault/scanners/dsh/session-scanner-dsh-source.ts`（`extensions` 纳入 `'.zst'`）
  - 修改：`src/main/ai-vault/parsing/session-scanner-jsonl-reader.ts`（调用 `zstdTranscriptStream` 时显式传入 `MAX_ZSTD_TRANSCRIPT_DECOMPRESSED_BYTES` 预算上限，防止压缩炸弹）
  - 修改：`src/shared/ai-vault/search/ai-vault-search-agent-compatibility.ts` & `src/main/ai-vault/search/`（确保全文搜索索引器对 `dsh` 的 `.jsonl.zstd` / `.jsonl.zst` 会话启用流式 `node:zlib` 解压索引）
  - 修改：`src/main/ai-vault/scanners/dsh/session-scanner-dsh.test.ts` & `src/main/native-chat/transcript-streaming/transcript-zstd-decompression.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/dsh-session-log.ts
  /** 同时兼容 session.jsonl、session.v3.jsonl.zstd 与 session.v4.jsonl.zst */
  export const DSH_SESSION_FILE_PATTERN = /^session(?:\.v(\d+))?\.jsonl(?:\.(?:zstd|zst))?$/i

  // src/main/ai-vault/scanners/dsh/session-scanner-dsh-source.ts
  export const DSH_AGENT_SOURCE: AgentSourceDefinition = {
    agent: 'dsh',
    label: 'DeepSeek',
    baseDir: '.dsh/sessions', // 扫描入口由 join(homedir(), ...baseDir.split('/')) 跨平台拼接
    patterns: ['.'],
    extensions: ['.jsonl', '.zstd', '.zst']
  }
  ```
- **跨平台（零外部 `zstd` 命令依赖）与边界条件**：
  1. **纯 Node 24 内置 `node:zlib` 跨平台解压**：
     - 全程复用 Electron 45 / Node 24 内置 `import { createZstdDecompress, zstdCompressSync } from 'node:zlib'`（底层为 V8/Node 静态链接的原生 C zstd 库），**严禁通过 `child_process` 调用系统 `zstd` / `unzstd` 命令**，也无需引入额外易受 ABI 破坏的第三方 native addon，在 Windows 11 x64 与 macOS（arm64 / x64）开箱即用、行为 100% 一致。
  2. **多帧拼接（Concatenated Frames）、截断帧抢救与内存上限保护**：
     - `dsh` 追加写日志时会生成多个连续 Zstandard 帧；保持 `session-scanner-jsonl-reader.ts` 现有的 `allowCompressedFrameResume: true` 帧边界字节偏移增量续扫能力。
     - 将 `session-scanner-jsonl-reader.ts` 第 103 行的 `zstdTranscriptStream(rawStream)` 修正为 `zstdTranscriptStream(rawStream, MAX_ZSTD_TRANSCRIPT_DECOMPRESSED_BYTES)`（64 MiB 上限）；当遇到损坏帧或超出单次解压预算时，优雅捕获 `ZstdTranscriptBudgetError` / `Z_DATA_ERROR`，保留已成功解析的前序 JSONL 行并记录诊断日志，绝不导致 AI Vault 扫描崩溃。
  3. **路径构造规范**：扫描根目录通过 `join(homeDir, '.dsh', 'sessions')` 解析（Windows 11 为 `C:\Users\<user>\.dsh\sessions`，macOS 为 `/Users/<user>/.dsh/sessions`）。
- **单元测试 / Mock 测试方案**：
  - 在 `session-scanner-dsh.test.ts` 中使用 `node:zlib` 的 `zstdCompressSync` 动态构造：
    - 单帧与多帧拼接的 `session.v3.jsonl.zstd` 及 `session.v4.jsonl.zst`；
    - 尾部半截损坏帧（模拟 `dsh` 正在写入或崩溃未刷盘）的抢救测试；
    - 超出解压字节上限时的软中止保护测试；
    - Windows 反斜杠工作区路径与 POSIX 正斜杠路径的会话归属解析测试。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/ai-vault/scanners/dsh/session-scanner-dsh.test.ts src/main/native-chat/transcript-streaming/transcript-zstd-decompression.test.ts --maxWorkers=2`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
- **完成标准（DoD）**：
  - 在无任何外部 `zstd` 命令的纯净 Windows 11 与 macOS 环境中，Session History 面板与历史导入器均可毫秒级解压、增量扫描并全文检索 `.jsonl`、`.jsonl.zstd` 与 `.jsonl.zst` 格式的 `dsh` 会话记录。

---

### Task 3.6：DSH 原生 ACP（`packages/acp`）平滑演进架构设计

- **涉及精确文件路径**：
  - 新增：`src/main/dsh/dsh-acp-runtime-resolver.ts`
  - 修改：`src/main/dsh/dsh-acp-launch-spec.ts`（由硬编码 `['--profile', 'acp']` 升级为双轨协议探测与参数动态路由）
  - 修改：`src/main/acp/acp-dialects/dsh-dialect.ts`（区分 `legacy-profile-acp` 与 `native-packages-acp` 能力集）
  - 修改：`src/shared/agent-launch/catalog/acp-chat-command-display.ts`
  - 新增：`src/main/dsh/dsh-acp-runtime-resolver.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/main/dsh/dsh-acp-runtime-resolver.ts
  /**
   * DSH ACP 运行时代数：
   * - 'native-acp'：新版 DeepSeek Harness 原生 packages/acp 实现（`dsh acp` 子命令或 `dsh-acp` 入口）
   * - 'legacy-profile'：过渡期 `dsh --profile acp`（>= 0.2.0）
   */
  export type DshAcpFlavor = 'native-acp' | 'legacy-profile'

  export interface ResolvedDshAcpTarget {
    flavor: DshAcpFlavor
    command: string
    baseArgs: readonly string[]
    version: string | null
    /** 原生 packages/acp 支持完整历史回放（loadSession）与会话清理（session/delete） */
    supportsHistoryReplay: boolean
    supportsSessionDelete: boolean
    supportsDynamicPermissionConfig: boolean
  }
  ```
- **双轨演进策略与边界条件**：
  1. **渐进式能力探测（带进程级 TTL 缓存）**：
     - 首次启动 `dsh` ACP 会话前，`resolveDshAcpTarget()` 通过 `@orca/process-host` 的 `runProcess`（超时 `3000ms`）探测宿主机已安装的 `dsh` 版本及 `dsh acp --help`（或独立 `@deepseek-ai/dsh-acp` / `dsh-acp` 可执行 shim）：
       - **命中原生 `packages/acp`（`flavor: 'native-acp'`）**：启动命令切换为 `dsh acp`（Windows 自动解析 `dsh.cmd`），启用标准 `loadSession` 历史回放（取消 `resumePreference: 'resume'` 强制限制）、启用 `session/delete` 垃圾会话回收（取消 `keepsEverySession: true`）、通过 ACP `session/set_config_option` 实时热切换权限模式而不再仅依赖启动期 `DSH_PERMISSION_MODE` 环境变量。
       - **未命中原生子命令但版本 `>= 0.2.0`（`flavor: 'legacy-profile'`）**：无缝回退至现有 `dsh --profile acp` + `DSH_PERMISSION_MODE` 环境变量模式，保证存量用户零中断。
       - **版本 `< 0.2.0`**：触发结构化升级引导提示（`dsh update` / `npm i -g @deepseek-ai/dsh@latest`）。
  2. **Transcript 双向互通**：无论运行在 `legacy-profile` 还是 `native-acp`，本地落盘于 `join(homedir(), '.dsh', 'sessions')` 的 `.jsonl.zstd` / `.jsonl.zst` 会话均可通过 `src/main/dsh/dsh-transcript-import.ts` 导入 Orca Journal。
- **单元测试 / Mock 测试方案**：
  - `dsh-acp-runtime-resolver.test.ts`：Mock 三种 CLI 版本输出（`< 0.2.0`、`0.2.x` 仅含 `--profile acp`、新版含原生 `dsh acp` 子命令），断言 `ResolvedDshAcpTarget` 的命令参数、会话恢复策略及 Windows `.cmd` 解析兼容性。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/dsh/dsh-acp-runtime-resolver.test.ts src/main/dsh/dsh-acp-launch-spec.test.ts --maxWorkers=2`
  - `pnpm tc:node`
- **完成标准（DoD）**：
  - Orca 同时兼容存量 `dsh --profile acp` 与新一代原生 `packages/acp` 运行时，当上游发布/用户升级原生 ACP 包后无需二次发版即可自动激活完整会话回放与动态配置能力。

---

## 6. Phase 4：反重力（Google Antigravity / `agy`）合规收口 + 平台化抽象

### Phase 4 调研发现摘要
对仓库内所有 `antigravity` / `agy` 相关模块开展逐行合规与安全审计，查明以下事实：
1. **二进制调用与反代核查**：
   - `src/main/antigravity/antigravity-acp-launch-spec.ts` 已全面切换为直接调用用户本机安装的未修改官方 `agy` 二进制（`agy acp`），早期内置实验 ACP Server 已下线（见 `src/shared/settings/global-settings-types.ts` 第 270 行注释），仓库内无 Google OAuth 反代代码。
2. **必须整改的 3 处越界/高风险存量代码**：
   - **违规风险 A（多账号自动池化轮询与后台非活跃账号刷 Token）**：
     - `src/shared/agent-accounts/automatic-switch-providers.ts` 第 2 行 `AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS = ['claude', 'codex', 'gemini', 'antigravity']` 仍包含 `'antigravity'`，且 `src/main/providers/accounts/automatic-antigravity-account-switch.ts` 实现了 `switchAntigravityAfterLimit`（当单账号触发限流时，自动在多账号池中轮询切换并改写宿主登录态）；
     - `src/main/rate-limits/providers/antigravity/antigravity-inactive-account-usage.ts`（`fetchInactiveAntigravityAccountUsage`）与 `src/main/rate-limits/service/service-inactive-antigravity.ts` 在后台创建 `userData/antigravity-usage/<hash>-<uuid>` 临时目录，注入 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` 并复制非活跃账号 token 文件批量轮询额度、写回刷新后的 token。
   - **安全越界 B（兼容性探测滥用 `--dangerously-skip-permissions` 与临时目录明文复制 Token）**：
     - `src/main/antigravity/antigravity-host-acp.ts` 第 40 行与第 188 行在后台 `checkAntigravityHostAcp()` 就绪探测中**无条件硬编码传入 `['acp', '--dangerously-skip-permissions']`**；
     - `src/main/antigravity/agy-discovery-home.ts` 第 149–188 行 `agyDiscoveryHomeArgs()` 在每次后台模型/登录发现时，向系统临时目录 `agy-discovery/run-<pid>-<rand>/agy-home` **执行 `copyFile` 复制用户的明文 OAuth token 文件与 `config.json`**。
   - **额度采集滞后 C（旧版 `-p /usage` 回退、status-line 额度丢弃与 SSH 远程盲区）**：
     - `src/main/rate-limits/providers/antigravity/antigravity-usage-command.ts` 对 `< 1.5.22` 版本仍回退执行 `agy -p /usage --output-format json --print-timeout 20s`（以非交互 prompt 方式唤醒模型通道存在潜在副作用）；
     - `src/main/antigravity/tui-state-settings.ts` 与 `tui-state-script.ts` 虽挂载了 `~/.gemini/antigravity-cli/settings.json` 的 `statusLine` 回调，但目前**只提取了 `conversation_id` 与 `agent_state: 'idle'`，丢弃了官方 status-line JSON 中的实时配额/上下文指标**；且 SSH 远程主机上的 `agy` 会话额度未完整贯通至本地状态栏。

---

### Task 4.1：反重力（`agy`）官方二进制只读合规审计与多账号自动池化轮询彻底下线

- **涉及精确文件路径**：
  - 修改：`src/shared/agent-accounts/automatic-switch-providers.ts`（从 `AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS` 中移除 `'antigravity'`）
  - 删除/退役：`src/main/providers/accounts/automatic-antigravity-account-switch.ts` 及其在限流切号调度器中的注册分支
  - 删除/退役：`src/main/rate-limits/providers/antigravity/antigravity-inactive-account-usage.ts` 与 `src/main/rate-limits/service/service-inactive-antigravity.ts`（停止后台批量复制 token 轮询非活跃账号池）
  - 新增：`src/main/antigravity/antigravity-binary-compliance.ts`（官方 `agy` 可执行路径解析与零篡改环境断言）
  - 修改：`src/renderer/src/components/settings/`（移除 Antigravity 的「限流后自动轮换账号池」UI 开关，仅保留官方 CLI 原生当前活跃账号只读状态展示）
  - 新增：`src/main/antigravity/antigravity-compliance.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/agent-accounts/automatic-switch-providers.ts
  /** 合规收口：严禁对 Google Antigravity (agy) 执行多账号自动池化轮换 */
  export const AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS = ['claude', 'codex', 'gemini'] as const
  export type AutomaticAccountSwitchProvider = (typeof AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS)[number]

  // src/main/antigravity/antigravity-binary-compliance.ts
  /** 启动前校验环境变量未劫持官方 API/OAuth 端点，确保 100% 直连未修改的本地官方 agy 二进制 */
  export const FORBIDDEN_AGY_PROXY_OVERRIDE_ENV_KEYS = [
    'AGY_OAUTH_BASE_URL',
    'AGY_API_ENDPOINT_OVERRIDE',
    'ANTIGRAVITY_REVERSE_PROXY_URL',
    'AGY_CLI_FORCE_FILE_TOKEN_STORAGE'
  ] as const
  ```
- **双平台（Windows 11 + macOS）一致性与合规边界**：
  1. **仅调用未修改官方 `agy` 二进制**：
     - Windows 11 通过 `@orca/process-host` 解析用户官方安装的 `agy.exe` / `agy.cmd`（如 `%LOCALAPPDATA%\Programs\Antigravity\bin\agy` 或 PATH 路径）；macOS 解析 `/Applications/Antigravity.app/Contents/Resources/app/bin/agy`、`/usr/local/bin/agy` 或 `/opt/homebrew/bin/agy`。
     - 严禁打包、分发、修补任何第三方或魔改 `agy` 二进制；严禁注入 `NODE_OPTIONS=--require` 或中间人 OAuth 反代环境变量。
  2. **彻底禁绝多账号自动池化**：
     - 当当前宿主机 `agy` 活跃登录账号配额耗尽时，Orca 仅如实展示官方返回的配额重置时间（Reset Time），绝不后台自动切号、绝不批量轮询非活跃 Google 账号 token。用户如需切换账号，只能由用户本人在终端手动执行官方 `agy auth login` / `agy logout`。
- **单元测试 / Mock 测试方案**：
  - `antigravity-compliance.test.ts`：
    - 静态契约断言 `AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS` 不包含 `'antigravity'`；
    - 断言 `RateLimitService` 刷新周期内对 `antigravity` 最多只对当前宿主机默认活跃环境发起单路查询，零非活跃账号 token 文件复制、零 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` 注入。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/antigravity/antigravity-compliance.test.ts --maxWorkers=2`
  - `pnpm audit:dead-code`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - 仓库内彻底消除针对 `agy` 的多账号自动池化切号与后台非活跃账号刷 token 逻辑，100% 仅以只读宿主身份调用本地官方 `agy` 二进制。

---

### Task 4.2：收敛兼容性探测中的 `--dangerously-skip-permissions` 与临时目录 Token 复制边界

- **涉及精确文件路径**：
  - 修改：`src/main/antigravity/antigravity-host-acp.ts`（移除 `checkAntigravityHostAcp` 探测启动时的 `--dangerously-skip-permissions`）
  - 修改：`src/main/antigravity/agy-discovery-home.ts`（彻底删除 `copyFile` 复制 OAuth token 文件的逻辑，收敛为无 token 落盘探测）
  - 修改：`src/main/antigravity/agy-session-model-discovery.ts` & `src/main/antigravity/antigravity-acp-runtime-probe.ts`
  - 修改：`src/main/antigravity/antigravity-acp-launch-spec.ts`（确保仅在具体会话 `context.permissionMode === 'full-access'` 时才传入 `--dangerously-skip-permissions`）
  - 修改：`src/main/antigravity/antigravity-host-acp.test.ts` & `src/main/antigravity/agy-discovery-home.test.ts`
- **核心整改设计与安全边界**：
  ```ts
  // src/main/antigravity/antigravity-host-acp.ts
  // 整改前（违规）：args: [...discoveryHome.args, 'acp', '--dangerously-skip-permissions']
  // 整改后：后台就绪/兼容性探测严禁携带 --dangerously-skip-permissions！
  const probeArgs = ['acp']
  // 如需验证该版本的 agy acp 是否支持 --dangerously-skip-permissions 选项，
  // 仅通过无副作用的静态帮助文本检查：`agy acp --help` 包含 '--dangerously-skip-permissions'，绝不带该 flag 启动运行时实例。
  ```
  1. **权限跳过参数最小化边界**：
     - 后台版本探测、协议握手探测（`initialize`）、模型列表发现（`agy-session-model-discovery.ts`）一律以默认受限安全模式启动 `agy acp`（不带 `--dangerously-skip-permissions`）。
     - 仅当用户在特定 Native Chat 会话或受控 Worker 中**显式选择 `Full Access`（`permissionMode === 'full-access'`）**时，`ANTIGRAVITY_AGY_LAUNCH_SPEC.args(context)` 才向该具体会话进程传入 `--dangerously-skip-permissions`。
  2. **彻底禁绝临时目录明文 Token 复制**：
     - 重构 `agy-discovery-home.ts`：
       - **协议兼容性探测（`checkAntigravityHostAcp`）**：仅需完成 JSON-RPC `initialize` 握手即可读取 `agentCapabilities` 与 `authMethods`，使用纯空临时 `--user-data-dir` / `--app-data-dir` 即可完成，**零读取、零复制**用户真实配置或任何凭证文件。
       - **已登录态模型列表探测（`discoverAgySessionModels`）**：直接在用户原生官方认证环境（Windows 与 macOS 原生 Keychain / Credential Manager，无需复制任何文件到 `os.tmpdir()`）中对隔离的空工作区目录执行一次只读 `session/new` -> 读取 `configOptions` -> 立即调用 `session/delete`（或清理该单次 session 记录），**彻底删除 `copyFile` OAuth token 文件的全部代码**，确保磁盘临时目录永远不会残留任何明文 Google OAuth token 副本。
- **单元测试 / Mock 测试方案**：
  - `antigravity-host-acp.test.ts`：断言 `checkAntigravityHostAcp` 派生的子进程 `argv` 中**不包含** `'--dangerously-skip-permissions'`。
  - `agy-discovery-home.test.ts`：在临时沙箱目录放入模拟 token 文件，运行探测全流程后扫描 `tmpdir` 下 `agy-discovery` 目录，断言**不存在任何复制的 token 文件**且退出后临时目录被 `rm(..., { recursive: true, force: true })` 清理干净。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/antigravity/antigravity-host-acp.test.ts src/main/antigravity/agy-discovery-home.test.ts --maxWorkers=2`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
- **完成标准（DoD）**：
  - 所有后台探测与模型发现流程 0 次使用 `--dangerously-skip-permissions`，0 次向临时目录复制用户 token 文件，Windows 11 Credential Manager 与 macOS Keychain 原生认证态直通无损。

---

### Task 4.3：迁移至官方 `statusLine` JSON / 原生 ACP 额度及 SSH 远程主机额度展示

- **涉及精确文件路径**：
  - 修改：`src/main/rate-limits/providers/antigravity/antigravity-usage-command.ts`（淘汰 `< 1.5.22` 的 `-p /usage` prompt 回退模式，收敛至纯 `agy usage --output-format json`）
  - 新增：`src/shared/agent-usage/rate-limits/antigravity-statusline-rate-limits.ts`（参照 `claude-statusline-rate-limits.ts`，解析官方 `statusLine` JSON 与 ACP 会话通知中的实时配额快照）
  - 修改：`src/main/antigravity/tui-state-script.ts` & `src/main/antigravity/tui-state-settings.ts`（在现有 `~/.gemini/antigravity-cli/settings.json` statusLine 桥接脚本中转发官方额度与上下文窗口字段，路径使用 `join(homedir(), '.gemini', 'antigravity-cli', 'settings.json')`）
  - 修改：`src/main/acp/acp-dialects/antigravity-dialect.ts`（若存在或新增于 `src/main/acp/acp-dialects/`，被动提取 ACP `session/update` `_meta` 中的原生 usage/quota 字段）
  - 修改：`src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher.ts` & `src/renderer/src/store/slices/ui/remote-antigravity-usage-toggle-sync.ts` & `src/renderer/src/components/status-bar/usage/owner-usage-rate-limits.ts`（打通 SSH 远程工作区 / `orcad` 远程宿主的 `agy` 额度聚合与状态栏切换展示）
  - 新增：`src/shared/agent-usage/rate-limits/antigravity-statusline-rate-limits.test.ts` & 修改 `src/main/rate-limits/providers/antigravity/antigravity-usage-command.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/agent-usage/rate-limits/antigravity-statusline-rate-limits.ts
  import type { ProviderUsageSnapshot } from './rate-limit-types'

  export interface AgyStatusLinePayload {
    conversation_id?: string
    agent_state?: string
    model?: { id?: string; display_name?: string }
    context_window?: { used_percentage?: number; total_tokens?: number }
    rate_limits?: {
      five_hour?: { used_percentage?: number; resets_at?: string | number }
      daily?: { used_percentage?: number; resets_at?: string | number }
      weekly?: { used_percentage?: number; resets_at?: string | number }
      credits_remaining?: number
    }
  }

  /** 将官方 statusLine JSON 或原生 ACP usage 通知无损转换为 ProviderUsageSnapshot */
  export function parseAntigravityStatusLineRateLimits(
    payload: AgyStatusLinePayload,
    observedAtMs: number
  ): ProviderUsageSnapshot | null
  ```
- **三层额度获取优先级与 SSH 远程贯通**：
  1. **优先级 1（零开销被动摄取）**：当用户正在运行 `agy` TUI（通过官方 `statusLine` JSON 回调）或 `agy acp` Native Chat（通过 ACP 会话通知）时，直接从实时事件流被动更新 `RateLimitService` 缓存，在活跃会话期间**免去后台额外派生 `agy usage` 子进程**。
  2. **优先级 2（官方只读 CLI 命令）**：冷启动或无活跃会话轮询时，仅当宿主机 `agy --version >= 1.5.22` 时调用官方只读子命令 `agy usage --output-format json`（超时 `15s`）；彻底删除旧版 `agy -p /usage --output-format json` 分支（若检测到 `< 1.5.22`，状态栏温和提示「升级 Antigravity CLI 至 1.5.22+ 以查看额度」）。
  3. **SSH 远程主机额度展示**：
     - 当当前激活的工作区位于 SSH 远程连接（`orcad` 守护进程或远程执行宿主）且开启了 `remote-antigravity-usage-toggle-sync.ts` 同步开关时，由远程 `orcad` runtime 在远端宿主执行相同的被动 `statusLine` 摄取 / 只读 `agy usage --output-format json`，将脱敏后的 `ProviderUsageSnapshot`（仅含百分比、模型分桶余量与重置时间戳，**严禁跨网络传输远端 OAuth token**）回传本地 Renderer，并在状态栏 Usage 浮层明确标注 `[SSH: <host>] Antigravity`。
- **单元测试 / Mock 测试方案**：
  - `antigravity-usage-command.test.ts`：断言 `< 1.5.22` 返回 `unsupported_version` 而不再构造 `-p /usage` 参数；`>= 1.5.22` 构造 `['usage', '--output-format', 'json']`。
  - `antigravity-statusline-rate-limits.test.ts`：覆盖官方 `statusLine` JSON 多种载荷形态、缺失字段容错，以及 SSH 远程快照在 `owner-usage-rate-limits.ts` 中的主机作用域隔离展示。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/main/rate-limits/providers/antigravity/antigravity-usage-command.test.ts src/shared/agent-usage/rate-limits/antigravity-statusline-rate-limits.test.ts --maxWorkers=2`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - 旧 `-p /usage` 调用彻底清零；本地（Windows 11 / macOS）与 SSH 远程工作区均可通过官方 `statusLine` JSON / 原生 ACP / `agy usage --output-format json` 准确展示 Antigravity 实时额度。

---

### Task 4.4：多 Harness 平台化抽象沉淀（自定义 ACP Agent 预设 Schema、MCP 传输过滤配置、环境变量目录隔离）

- **涉及精确文件路径**：
  - 新增：`src/shared/acp/custom-acp-agent-preset-schema.ts`（使用 `lazyZodSchema` 遵守仓库主进程启动预算 `check:zod-prefer-lazy-ratchet`）
  - 新增：`src/main/acp/launch/compile-custom-acp-launch-spec.ts`（将声明式 Preset 编译为运行时 `AcpLaunchSpec`）
  - 修改：`src/main/acp/launch/acp-account-binding.ts`（沉淀通用跨平台目录隔离工厂 `isolatedConfigDirBinding`）
  - 修改：`src/shared/settings/global-settings-types.ts`（在 `GlobalSettings` 新增 `customAcpAgents?: CustomAcpAgentPreset[]` 与 `acpAgentMcpTransportOverrides?: Record<string, AcpMcpTransportPolicy>`）
  - 修改：`src/main/acp/launch/acp-launch-registry.ts` & `src/shared/agent-session/agent-discovery/agent-session-registered-agents.ts`（支持内置 `ACP_LAUNCH_SPECS` 与用户自定义 `CustomAcpAgentPreset` 统一合并发现）
  - 新增：`src/shared/acp/custom-acp-agent-preset-schema.test.ts` & `src/main/acp/launch/compile-custom-acp-launch-spec.test.ts`
- **核心类型 / 数据结构**：
  ```ts
  // src/shared/acp/custom-acp-agent-preset-schema.ts
  import type { AcpMcpTransport, AcpMcpTransportPolicy } from './acp-mcp-transport-policy'

  /**
   * 声明式自定义 ACP Agent 预设 Schema：
   * 让用户或后续新增第三方 Harness 无需改动 10+ 处源码即可接入 Native Chat / Bots / Worker 编排
   */
  export interface CustomAcpAgentPreset {
    /** 唯一标识符，格式：`custom:<slug>`（如 `custom:my-internal-agent`），避免与内置 TuiAgent 冲突 */
    id: `custom:${string}`
    displayName: string
    /** 可执行文件名或路径（Windows 自动走 .cmd/.exe 解析，macOS 自动走登录 PATH 解析） */
    command: string
    /** 启动 ACP Server 的基础参数，如 ['acp', 'serve'] */
    args: readonly string[]
    /** 平台与架构准入列表，留空表示全平台支持；如 ['win32-x64', 'darwin-arm64'] */
    supportedPlatformArch?: readonly string[]
    /** 声明式 MCP 传输过滤策略（默认遵循 ACP 标准仅 ['stdio']，彻底免除 -32602 报错） */
    mcpTransportPolicy?: AcpMcpTransportPolicy
    /**
     * 声明式环境变量目录隔离配置（替代重复手写 Launch Spec 绑定）：
     * 例如 { envVar: 'MY_AGENT_CONFIG_DIR', homeRelativeSegments: ['.my-agent'], alwaysInject: true }
     * 运行时统一由 os.homedir() + path.join(...homeRelativeSegments) 生成，禁止填 '~/'
     */
    configDirIsolation?: {
      envVar: string
      homeRelativeSegments: readonly string[]
      alwaysInject?: boolean
      seedFileNames?: readonly string[]
    }
    /** 四态权限模式到该 Agent ACP configOption 或 CLI 参数的声明式映射 */
    permissionMapping?: {
      configIds?: readonly string[]
      modeValues?: Partial<Record<'default' | 'auto-edit' | 'plan' | 'full-access', readonly string[]>>
      fullAccessCliFlags?: readonly string[]
    }
    /** 可选只读登录校验子命令，如 ['auth', 'status', '--verify'] */
    authVerifyArgs?: readonly string[]
    /** 模型发现方式 */
    modelDiscoveryKind?: 'none' | 'session'
  }
  ```
- **三大通用基础设施沉淀收益**：
  1. **自定义 ACP Agent 预设 Schema（`CustomAcpAgentPreset`）**：
     - 注意遵守仓库 `check:zod-prefer-lazy-ratchet` 门禁：Zod 校验器使用延迟初始化函数封装，不在模块顶层立即构建庞大 Schema 图，保证 Electron 主进程冷启动零退化。
     - 编译出的 `AcpLaunchSpec` 自动接入 `agentSession.agents` 注册机制，天然获得 Native Chat、Bot 绑定、跨平台 `.cmd`/`.exe` 子进程管理与优雅退出能力。
  2. **声明式 MCP 传输过滤配置（内置 + 用户级覆盖双层生效）**：
     - 内置 Agent 由 `AcpLaunchSpec.mcpTransportPolicy` 声明基线；进阶用户或企业私有化环境可通过 `GlobalSettings.acpAgentMcpTransportOverrides[agentId]` 对特定版本 Agent 一键强制收紧为 `allowedTransports: ['stdio']`（并可选开启 Orca HTTP-to-Stdio Bridge 代理），遇到上游 Agent 协议变更时**无需等待 Orca 发版即可自愈**。
  3. **通用环境变量目录隔离工厂（`isolatedConfigDirBinding`）**：
     - 在 `src/main/acp/launch/acp-account-binding.ts` 中统一封装：
       - 跨平台路径拼装（强制 `join(homePath, ...segments)`，拒绝包含 `'~'` 或路径穿越 `'..'` 的非法段）；
       - Windows 环境变量大小写无关覆盖（清理同名不同大小写的旧键，如 `codebuddy_config_dir` vs `CODEBUDDY_CONFIG_DIR`）；
       - 目录自动创建与 POSIX `0o700` 权限收敛；
       - 可选安全种子配置初始化（仅复制非敏感白名单设置，拒绝复制锁文件与会话缓存），实现同仓库多区域/多身份 Worker 安全并发。
- **单元测试 / Mock 测试方案**：
  - `custom-acp-agent-preset-schema.test.ts`：校验合法预设通过、拒绝含 `'~/'` 或 `'..'` 的 `homeRelativeSegments`、拒绝与内置 Agent ID 冲突的非法 ID。
  - `compile-custom-acp-launch-spec.test.ts`：使用声明式预设复刻 `doubao` 与 `codebuddy-cn` 的全部核心配置，验证编译产物在 `win32-x64` 与 `darwin-arm64` 下的 `args`、`env`、`mcpServers` 过滤输出与手写 Spec 完全等价。
- **验证命令**：
  - `ORCA_BACKGROUND_LAUNCH=1 pnpm test src/shared/acp/custom-acp-agent-preset-schema.test.ts src/main/acp/launch/compile-custom-acp-launch-spec.test.ts --maxWorkers=2`
  - `pnpm check:zod-prefer-lazy-ratchet`
  - `pnpm check:path-literal-ratchet`
  - `pnpm tc:node`
  - `pnpm tc:web`
- **完成标准（DoD）**：
  - 新增任意兼容 ACP 协议的 CLI Harness 时，仅需编写一份 < 40 行的声明式 Preset（或由用户在 `settings.json` 中配置 `customAcpAgents`）即可零硬编码完成跨平台接入、MCP 传输过滤与配置目录隔离。


---

## 7. Windows 11 + macOS 构建与打包清单

### 7.1 仓库现有 Electron 打包架构与 CI 契约核查

经核查 `package.json`、`config/electron-builder.config.cjs`、`config/scripts/desktop-distribution/macos/build-mac-local.mjs` 以及 `.github/workflows/dev-channel-win-build.yml`、`.github/workflows/adhoc-mac-build.yml`、`.github/workflows/release-mac-build.yml`，当前仓库双平台桌面安装包的核心工程契约如下：

| 维度 | Windows 11（x64） | macOS（Apple Silicon `arm64`，兼顾 `x64`） |
| :--- | :--- | :--- |
| **打包器与核心配置** | `electron-builder@26.15.3`（`config/electron-builder.config.cjs`） | `electron-builder@26.15.3`（`config/electron-builder.config.cjs` + `build-mac-local.mjs`） |
| **运行时基线** | `electron@45.6.1`（Chromium + Node.js 24，`x64`） | `electron@45.6.1`（`minimumSystemVersion: '13.4'`，`arm64` & `x64`） |
| **标准产物路径与命名** | `dist/orca-windows-setup.exe`（NSIS 安装器）<br>`dist/latest.yml` | `dist/orca-macos-arm64.dmg` & `dist/orca-macos-arm64.zip`<br>`dist/orca-macos-x64.dmg` & `dist/orca-macos-x64.zip`（启用 x64 时）<br>`dist/latest-mac.yml` |
| **前置必建产物 (`beforePack` 强校验)** | 1. 工作区包：`@orca/process-host` 等（`build-workspace-packages.mjs`）<br>2. WSL Guest 脚本与 CLI：`out/cli/index.js`<br>3. Electron 主进程/Preload/Renderer：`out/main`、`out/preload`、`out/renderer`<br>4. 移动端内嵌 Web 包：`out/mobile-web`（依赖 `mobile/` 安装）<br>5. Rust 原生组件：`journal-file-lock`、`orca-sidecar`、`orca-terminal-host` + Electron ABI 原生模块（`ensure:electron-runtime`） | 除左侧第 1~5 项（不含 WSL Guest 专属逻辑，但保持统一 `build:desktop` 流水线）外，额外强制构建 **macOS 原生辅助进程**（`pnpm run build:native`）：<br>- `Orca Computer Use.app` / `Orca Menu Bar.app`<br>- `orca-keyboard-layout` / `orca-notification-status`<br>- `orca-process-footprint` / `orca-socket-owner` / `orca-provider-exec` |
| **`afterPack` 原生启动校验契约** | 打包后校验 Windows 原生 `orca-terminal-host.exe`、ConPTY 依赖及捆绑 `rg.exe` 完整性 | `afterPack` 会在构建机上**原生试运行目标架构的 `orca-terminal-host`**，因此 CI 构建 `arm64` 必须运行于 Apple Silicon runner（`macos-latest` / `macos-15`），构建 `x64` 必须运行于 Intel runner（`macos-15-intel`） |

---

### 7.2 GitHub Actions 一键双平台（`windows-latest` + `macos-latest`）出包方案（推荐首选）

以下 Workflow 方案完全复用本仓库现有的 `.github/actions/install-mobile-dependencies`、`.github/actions/build-bun-aot-runtime-asset` 与 `config/electron-builder.config.cjs`，支持通过 `workflow_dispatch` 一键并行产出 **Windows 11（x64）** 安装包与 **macOS（`arm64` 默认必选 + `x64` 按需勾选）** 安装包，且**智能兼容“有 Apple 开发者证书（公证签名）”与“无证书（Ad-hoc 本地体验签名）”两种仓库环境**。

> **落地路径建议**：进入实施阶段后可保存为 `.github/workflows/multi-harness-desktop-release.yml`（注：本规划阶段严格遵守约束，不在仓库内新建该业务文件）。

```yaml
name: Build Windows 11 & macOS Installers

on:
  workflow_dispatch:
    inputs:
      include_macos_x64:
        description: '除 macOS arm64 (macos-latest) 外，是否同时构建 macOS Intel x64 安装包'
        required: false
        default: true
        type: boolean
      build_orcad_template:
        description: '是否同时构建并内嵌远程 SSH orcad 部署模板'
        required: false
        default: false
        type: boolean

permissions:
  contents: read

env:
  ORCA_BACKGROUND_LAUNCH: '1'
  JOBS: max
  NODE_OPTIONS: --max-old-space-size=4096

jobs:
  # 阶段 0：跨平台全量类型检查与多 Harness 专项单测门禁
  preflight-gates:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: pnpm/setup@v2
        with:
          install: false
      - uses: actions/setup-node@v6
        with:
          node-version-file: package.json
          package-manager-cache: false
      - name: Install dependencies
        run: pnpm install --frozen-lockfile
      - name: Run typechecks & static ratchets
        run: |
          pnpm check:path-literal-ratchet
          pnpm check:zod-prefer-lazy-ratchet
          pnpm verify:acp-protocol
          pnpm verify:bundled-skill-guides
          pnpm tc:node
          pnpm tc:cli
          pnpm tc:web

  # 阶段 1A：Windows 11 (x64) NSIS 安装包构建
  build-windows-x64:
    needs: [preflight-gates]
    runs-on: windows-latest
    timeout-minutes: 90
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: dtolnay/rust-toolchain@stable
      - uses: Swatinem/rust-cache@v2
      - uses: pnpm/setup@v2
        with:
          install: false
      - uses: actions/setup-node@v6
        with:
          node-version-file: package.json
          package-manager-cache: false
      - name: Install workspace & mobile dependencies
        run: pnpm install --frozen-lockfile
      - uses: ./.github/actions/install-mobile-dependencies
      - name: Build desktop & native assets (Windows x64)
        run: |
          pnpm run build:release
          if ("${{ inputs.build_orcad_template }}" -eq "true") {
            pnpm run build:orcad-template
          }
      - name: Build Bun AOT runtime asset (Windows x64)
        uses: ./.github/actions/build-bun-aot-runtime-asset
      - name: Package Windows 11 (x64) NSIS installer
        env:
          ORCA_REUSE_PREPARED_NATIVE_RUNTIME: '1'
          ORCA_REQUIRE_ORCAD_TEMPLATE: ${{ inputs.build_orcad_template && '1' || '' }}
        run: |
          node config/scripts/native-build/node-addons/ensure-native-runtime.mjs --runtime=electron
          pnpm exec electron-builder --config config/electron-builder.config.cjs --win nsis --x64 --publish never
      - name: Upload Windows 11 (x64) installer artifact
        uses: actions/upload-artifact@v6
        with:
          name: orca-windows-11-x64-installer
          if-no-files-found: error
          path: |
            dist/orca-windows-setup.exe
            dist/orca-windows-setup.exe.blockmap
            dist/latest.yml

  # 阶段 1B：macOS (Apple Silicon arm64 on macos-latest + 可选 Intel x64) DMG/ZIP 构建
  build-macos:
    needs: [preflight-gates]
    strategy:
      fail-fast: false
      matrix:
        arch: ${{ inputs.include_macos_x64 && fromJSON('["arm64", "x64"]') || fromJSON('["arm64"]') }}
    runs-on: ${{ matrix.arch == 'x64' && 'macos-15-intel' || 'macos-latest' }}
    timeout-minutes: 120
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: dtolnay/rust-toolchain@stable
      - uses: Swatinem/rust-cache@v2
      - uses: pnpm/setup@v2
        with:
          install: false
      - uses: actions/setup-node@v6
        with:
          node-version-file: package.json
          package-manager-cache: false
      - name: Install dependencies for target architecture (${{ matrix.arch }})
        run: pnpm install --frozen-lockfile --cpu=current,${{ matrix.arch }}
      - uses: ./.github/actions/install-mobile-dependencies
      - name: Build desktop & macOS native helpers
        run: |
          pnpm run build:release
          if [[ "${{ inputs.build_orcad_template }}" == "true" ]]; then
            pnpm run build:orcad-template
          fi
      - name: Build Bun AOT runtime asset (macOS ${{ matrix.arch }})
        uses: ./.github/actions/build-bun-aot-runtime-asset
      - name: Package macOS (${{ matrix.arch }}) DMG & ZIP
        env:
          ORCA_REUSE_PREPARED_NATIVE_RUNTIME: '1'
          ORCA_REQUIRE_ORCAD_TEMPLATE: ${{ inputs.build_orcad_template && '1' || '' }}
          CSC_LINK: ${{ secrets.MAC_CERTS }}
          CSC_KEY_PASSWORD: ${{ secrets.MAC_CERTS_PASSWORD }}
          APPLE_ID: ${{ secrets.APPLE_ID }}
          APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
          APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
        run: |
          node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON config/scripts/orcad-distribution/prebuilds/pinned-node-downloads.mjs darwin-${{ matrix.arch }}
          node config/scripts/native-build/node-addons/ensure-native-runtime.mjs --runtime=electron
          if [[ -n "${CSC_LINK:-}" && -n "${APPLE_ID:-}" ]]; then
            # 已配置 Apple Developer ID 证书与公证凭据：产出正式签名公证包
            node config/scripts/desktop-distribution/macos/verify-macos-release-env.mjs
            ORCA_MAC_RELEASE=1 pnpm exec electron-builder --config config/electron-builder.config.cjs --mac dmg zip --${{ matrix.arch }} --publish never
          else
            # 未配置 Apple 证书（内部验收 / Fork 构建）：走仓库官方本地 Ad-hoc 签名打包脚本
            node config/scripts/desktop-distribution/macos/build-mac-local.mjs --${{ matrix.arch }}
          fi
      - name: Upload macOS (${{ matrix.arch }}) installer artifact
        uses: actions/upload-artifact@v6
        with:
          name: orca-macos-${{ matrix.arch }}-installer
          if-no-files-found: error
          path: |
            dist/orca-macos-${{ matrix.arch }}.dmg
            dist/orca-macos-${{ matrix.arch }}.dmg.blockmap
            dist/orca-macos-${{ matrix.arch }}.zip
            dist/latest-mac*.yml
```

---

### 7.3 本地打包命令清单

#### A. Windows 11（x64）本地构建与打包步骤

1. **前置环境准备（Windows 11 x64，PowerShell）**：
   - Node.js `24.x`（对齐 `package.json` 引擎要求）、`pnpm`（通过 `corepack enable` 启用）
   - Rust `stable-x86_64-pc-windows-msvc` + Visual Studio 2022 C++ Build Tools（用于编译 `journal-file-lock`、`orca-sidecar`、`orca-terminal-host` 及 Electron 原生模块）
   - Bun（可选，用于 `build:desktop:bun-aot` 加速运行时）
2. **完整本地打包命令序列**：
   ```powershell
   # 1. 进入仓库根目录并设置后台静默测试标记
   Set-Location D:\code\orca
   $env:ORCA_BACKGROUND_LAUNCH = "1"
   $env:NODE_OPTIONS = "--max-old-space-size=4096"

   # 2. 安装主仓与 mobile 子包依赖（构建 out/mobile-web 必需）
   pnpm install --frozen-lockfile
   pnpm --dir mobile install --frozen-lockfile

   # 3. 执行跨平台门禁与三端类型检查（严禁运行裸 tsc）
   pnpm check:path-literal-ratchet
   pnpm tc:node
   pnpm tc:cli
   pnpm tc:web

   # 4.（可选）若需内嵌远程 SSH orcad 模板
   pnpm run build:orcad-template

   # 5. 一键编译桌面端、重绑 Electron 原生模块并产出 Windows 11 x64 NSIS 安装包
   pnpm run build:win
   ```
3. **产物路径与 Windows 11 真机验收清单**：
   - 安装包输出：`D:\code\orca\dist\orca-windows-setup.exe`（及免安装解压验收目录 `dist\win-unpacked\Orca.exe`）。
   - 真机冒烟验证项：
     - 运行 `pnpm smoke:windows-pty-native-capability` 验证 ConPTY 与终端宿主正常；
     - 在 Windows 11 PowerShell 默认 Shell 下分别验证：`doubao`（`.cmd` 解析 + 无 `-32602`）、`codebuddy` 与 `codebuddy-cn`（同时指向同一仓库打开两个 Native Chat Worker，检查 `C:\Users\<user>\.codebuddy` 与 `C:\Users\<user>\.codebuddy-cn` 互不串号）、`.workbuddy` Bot 导入预览、`muse`（Standard/Contributor 弹窗拦截 + `/voice` 在 Windows 自动隐藏降级）、`dsh`（纯 `node:zlib` 解压 `.jsonl.zstd`/`.jsonl.zst` + 审批显示 `waiting`）、`agy`（单账号只读调用官方 `agy.exe` + 额度正常显示）。

#### B. macOS（Apple Silicon `arm64`，兼顾 `x64`）本地构建与打包步骤

1. **前置环境准备（macOS 13.4+，推荐 macOS 15 Apple Silicon 主机）**：
   - Xcode Command Line Tools（`xcode-select --install`，用于 Swift 编译 `native/*-macos` 辅助应用）
   - Node.js `24.x`、`pnpm`、Rust `stable`（若在 Apple Silicon 主机交叉验证 `x64`，执行 `rustup target add aarch64-apple-darwin x86_64-apple-darwin`）
2. **本地开发/内部验收打包命令（无需 Apple 付费公证凭据，自动使用 Ad-hoc `-` 签名）**：
   ```bash
   cd /path/to/orca
   export ORCA_BACKGROUND_LAUNCH=1
   export NODE_OPTIONS="--max-old-space-size=4096"

   # 1. 安装包含 arm64 与 x64 可选原生包的依赖及 mobile 依赖
   pnpm install --frozen-lockfile --cpu=current,arm64,x64
   pnpm --dir mobile install --frozen-lockfile

   # 2. 执行门禁、macOS Entitlements 校验与类型检查
   pnpm check:path-literal-ratchet
   pnpm verify:macos-entitlements
   pnpm tc:node && pnpm tc:cli && pnpm tc:web

   # 3. 构建当前主机架构（Apple Silicon 默认产出 dist/orca-macos-arm64.dmg 与 .zip）
   pnpm run build:mac
   ```
   > **提示**：如未装机首次打开无公证的本地 Ad-hoc 构建包遇到 macOS Gatekeeper 隔离提示，可在本地终端对测试包执行 `xattr -cr /Applications/Orca.app` 完成本地开发验包；对外正式分发则使用下方公证命令。
3. **正式签名与 Apple 公证（Notarization）打包命令**：
   ```bash
   # 需预先导出 CSC_LINK, CSC_KEY_PASSWORD, APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID
   pnpm run build:mac:release
   ```
4. **产物路径与 macOS 真机验收清单**：
   - 安装包输出：`dist/orca-macos-arm64.dmg`、`dist/orca-macos-arm64.zip`（以及 Intel 构建下的 `dist/orca-macos-x64.dmg`、`dist/orca-macos-x64.zip`）。
   - 签名与架构校验命令：
     ```bash
     file "dist/mac-arm64/Orca.app/Contents/MacOS/Orca"
     codesign --verify --deep --strict --verbose=2 "dist/mac-arm64/Orca.app"
     # 若为 build:mac:release 公证产物，额外验证 Gatekeeper 放行：
     spctl -a -t exec -vv "dist/mac-arm64/Orca.app"
     ```
   - 真机冒烟验证项：
     - 在 Apple Silicon（`darwin-arm64`）验证 `doubao acp serve` 正常启动；在 Intel Mac（或模拟 `arch: 'x64'`）验证豆包平台门控弹出清晰的「当前架构 `darwin-x64` 暂不支持，请使用 Apple Silicon `darwin-arm64` 或 Windows `x64`」提示卡片；
     - 验证 Homebrew / `fnm` / `nvm` 安装的 `codebuddy`、`muse`、`dsh`、`agy` 在 Finder 直接双击启动 `Orca.app`（非终端继承 PATH）时均可被正确定位与调用。

---

## 8. 风险与回滚清单

| 编号 | 所属阶段 | 风险场景描述 | 潜在影响等级 | 监控信号 / 触发判定条件 | 精确回滚与应急处置方案 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **R-01** | **Phase 1**<br>ACP MCP 能力过滤 | 除已知的 `hermes`、`droid` 外，可能存在其他存量第三方 ACP Agent 未在 `initialize` 中声明 `mcpCapabilities` 但依赖 Orca 内置 HTTP Relay MCP 工具（过滤后缺失 `orca` HTTP 工具）。 | 中 | 升级后某存量 ACP Agent 会话正常启动，但 Bot/编排工具列表缺少 `orca` MCP 工具。 | **零发版热回滚**：在 `GlobalSettings.acpAgentMcpTransportOverrides[agentId]` 中将该 Agent 设为 `{ unadvertisedTransports: ['http'] }`（或启用 Task 1.1 设计的 Orca HTTP-to-Stdio Bridge 代理，兼顾 `stdio` 兼容性与工具完整性）；**代码级回滚**：仅在该 Agent 的 `AcpLaunchSpec.mcpTransportPolicy` 补入 `unadvertisedTransports: ['http']`，无需回退全局标准过滤逻辑。 |
| **R-02** | **Phase 1**<br>豆包 CLI 接入 | `@bytedance/doubao-cli` 上游升级 2.40+ 时可能调整 `acp serve` 子命令参数、`permission_mode` 枚举值或 `auth status --verify` JSON 输出字段。 | 中 | `doubao` 启动握手超时、`set_config_option` 返回 `-32602` 或已登录用户被误判为未登录。 | 1. 登录探测设计为“仅退出码/明确 `authenticated: false` 拦截，JSON schema 未知字段宽容放行（fail-open to ACP handshake）”；<br>2. `permissionModeConfig.values` 采用候选数组依次匹配；<br>3. 极端不兼容时，从 `ACP_LAUNCH_SPECS` / `NATIVE_CHAT_AGENTS` 临时摘除 `'doubao'`（单点注释 1 行注册表映射），自动平滑退回纯 TUI 终端运行 `doubao`，不影响其他任何 Agent。 |
| **R-03** | **Phase 2**<br>CodeBuddy 双区并发与只读额度 | 1. `codebuddy-cn` 与 `codebuddy` 在 Windows 下若环境变量大小写不一致（如宿主机已设小写 `codebuddy_config_dir`）可能导致串区；<br>2. 国内版/国际版云端配额接口字段微调。 | 中 | 双区 Worker 读到同一账号信息，或状态栏 CodeBuddy Usage 显示 `Parse Error`。 | 1. 使用统一 `isolatedConfigDirBinding` 按大小写无关清理旧同名键后再注入 `CODEBUDDY_CONFIG_DIR`；<br>2. 额度拉取器严格遵循只读（零 token 刷新写回）且异常隔离——解析失败仅对 `codebuddy` / `codebuddy-cn` 卡片返回 `unavailable`，绝不阻塞状态栏其他 Provider，可通过 `rateLimits` provider 注册表独立开关关闭。 |
| **R-04** | **Phase 2**<br>WorkBuddy 导入 | 用户 `.workbuddy` 目录中可能混有自定义软链接、超大二进制附件或含明文密钥的非标 Markdown 笔记。 | 低 | 导入扫描耗时增加或预览文本出现疑似 token 字符串。 | 1. 严格复用 `bot-import-read-refusal.ts` 拒绝敏感路径与软链接越界，限制单文件读取体积，且所有读取内容强制经过 `redactBotText` 脱敏；<br>2. 回滚仅需从 `BOT_IMPORT_APPS` 移除 `'workbuddy'`，已导入生成的标准 Orca Bot 资产完全独立于源目录，回滚后仍可继续正常使用。 |
| **R-05** | **Phase 3**<br>Muse 计费与隐私护栏 | Muse CLI 新版本引入新的按量付费环境变量名或默认配置文件字段，绕过旧黑名单静默触发 API 计费或开启 Contributor 训练。 | **高** | `muse-billing-privacy-guard` 审计测试或生产反馈在未开启 `allowPaidApiFallback` 时命中 API Key 鉴权。 | 1. 采用**白名单式环境变量透传 + 显式 `--contributor-mode off|on` CLI 参数固化**（不仅黑名单删 Key，同时在隔离 `XDG_CONFIG_HOME` 副本中校验认证类型必须为 `oauth_subscription`）；<br>2. 若检测到未知认证源且 `allowPaidApiFallback === false`，`launchGate` 直接熔断启动；<br>3. 紧急回滚可一键将 `muse` 从 `NATIVE_CHAT_AGENTS` / `BOT_AGENTS` 下线，已有 `managed-accounts/muse` 数据保持 `0o600` 原地保留不丢失。 |
| **R-06** | **Phase 3**<br>DSH Zstd 扫描与原生 ACP 演进 | 1. 极端超大或损坏的 `.jsonl.zstd`/`.jsonl.zst` 文件导致 AI Vault 后台扫描耗时飙升；<br>2. 上游首版 `packages/acp` 存在早期协议瑕疵。 | 中 | AI Vault 扫描线程内存超 64 MiB 预算，或 `dsh acp` 会话恢复失败。 | 1. `zstdTranscriptStream` 强制执行 `MAX_ZSTD_TRANSCRIPT_DECOMPRESSED_BYTES = 64 MiB` 硬上限，超限单文件即时断流跳过并标记增量水位，绝不影响其他会话扫描；<br>2. `resolveDshAcpTarget` 预留 `ORCA_DSH_ACP_FLAVOR=legacy-profile` 环境变量与设置覆盖开关，无需重新打包即可秒级强制切回成熟的 `dsh --profile acp` 轨道。 |
| **R-07** | **Phase 4**<br>反重力（`agy`）合规收口 | 下线 `switchAntigravityAfterLimit` 自动多账号池化轮换与 `-p /usage` 旧版回退后，依赖多账号自动切号或停留在 `agy < 1.5.22` 的旧用户会感知行为变化。 | 中 | 旧版 `agy` 用户状态栏不再显示额度，或单账号限流后不再自动静默切号。 | **注意：合规红线严禁回滚恢复多账号池化轮询、OAuth 反代或临时目录明文复制 Token！** 应对策略是在 UI 提供友好升级/操作指引：对 `agy < 1.5.22` 显示一键升级提示，对配额耗尽展示准确的官方重置倒计时与手动终端 `agy auth login` 指引。 |
| **R-08** | **双平台构建打包**<br>Win11 & macOS 原生模块 ABI / 签名 | 1. 本地或 CI 混用 Node 24 与 Electron 45 原生模块二进制缓存导致启动报 `NODE_MODULE_VERSION` 不匹配；<br>2. Windows `.cmd` shim 含空格用户名路径（如 `C:\Users\First Last\...`）解析失败；<br>3. macOS 未配置公证凭据时直接跑 `build:mac:release` 失败。 | 高 | 打包后安装包冷启动白屏/崩溃，或含空格路径用户启动 ACP Agent 报 `ENOENT`。 | 1. 打包命令强制前置 `ensure-native-runtime.mjs --runtime=electron`，并在 CI `afterPack` 原生启动 `orca-terminal-host` 提前拦截 ABI 错误；<br>2. 所有进程启动必须走 `@orca/process-host`（内置空格路径参数安全转义与无 `cmd.exe /c` 直启单测）；<br>3. CI Workflow 已内置凭据自动嗅探分支：无证书时自动降级 `build-mac-local.mjs` 产出可用 Ad-hoc 安装包，有证书时严格执行 `verify-macos-release-env.mjs` 公证校验。 |
