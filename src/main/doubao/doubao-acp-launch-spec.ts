import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { ORCA_ACP_CLIENT_INFO } from '../acp/launch/acp-client-info'
import { DOUBAO_ACP_DIALECT } from '../acp/acp-dialects/doubao-dialect'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverDoubaoInstructions } from '../acp/launch/acp-instructions'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import {
  doubaoUnsupportedPlatformError,
  resolveDoubaoInstallDirectories
} from './doubao-platform-gate'

/**
 * 豆包 CLI (@bytedance/doubao-cli >= 2.40.x) ACP 启动契约：
 * - 子命令：默认 `doubao acp serve`（若 userLaunchArgs 指定 `--acp` / `acp` / `serve` / `-y` 则去重归一化）
 * - clientInfo：显式保证非空 `{ name: 'orca', version: ORCA_ACP_CLIENT_INFO.version }`
 * - 权限模式映射（2.40.x `_permissions` 配置项：ask_always | ask_risky | always_allow 及 -y）：
 *   - Orca `ask`         -> `_permissions` `'ask_always'`
 *   - Orca `auto`        -> `_permissions` `'ask_risky'`
 *   - Orca `full-access` -> 启动参数注入 `'-y'` (`fullAccessAtLaunch: true`) + `_permissions` `'always_allow'`
 *   - Plan 交互态        -> Dialect `interactionModes: { plan: 'plan', default: 'default' }`
 */
export const DOUBAO_PERMISSION_MODE_VALUES = {
  ask: 'ask_always',
  auto: 'ask_risky',
  'full-access': 'always_allow'
} as const

const DOUBAO_VALUE_FLAGS = new Set([
  '--model',
  '-m',
  '--effort',
  '--permission-mode',
  '--config',
  '--cwd',
  '-C',
  '--resume',
  '-r'
])

const DOUBAO_PROXY_ENV_PATTERN = /^(http_proxy|https_proxy|all_proxy)$/i

/** 剥离宿主继承的代理环境变量，确保豆包国内身份验证与会话请求直连不被海外代理拦截（绝不设置 NO_PROXY=*） */
export function scrubDoubaoProxyEnv(
  env: Readonly<Record<string, string>>,
  inherited: Readonly<Record<string, string | undefined>>
): string[] {
  const keys = new Set<string>()
  for (const key of Object.keys(inherited)) {
    if (DOUBAO_PROXY_ENV_PATTERN.test(key) && !(key in env)) {
      keys.add(key)
    }
  }
  return [...keys]
}

/** 清理用户在 Agent Arguments 中重复填写的 ACP 启动子命令、`-y` 与不受支持的 `--append-system-prompt-file` / `--plugin-dir` */
export function normalizeDoubaoUserLaunchArgs(tokens: readonly string[]): string[] {
  const result: string[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!
    if (token === '--append-system-prompt-file' || token === '--plugin-dir') {
      i += 1
      continue
    }
    if (token.startsWith('--append-system-prompt-file=') || token.startsWith('--plugin-dir=')) {
      continue
    }
    if (DOUBAO_VALUE_FLAGS.has(token)) {
      result.push(token)
      if (i + 1 < tokens.length) {
        result.push(tokens[i + 1]!)
        i += 1
      }
      continue
    }
    if (token === '--acp' || token === 'acp' || token === 'serve' || token === '-y') {
      continue
    }
    result.push(token)
  }
  return result
}

const DOUBAO_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  resumeAgents: ['doubao'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['-r', '--resume']
    })
}

const DOUBAO_CLIENT_INFO = {
  name: 'orca',
  version: ORCA_ACP_CLIENT_INFO.version
} as const

const DOUBAO_ACCOUNT = {
  ...directoryAccountBinding('DOUBAO_CONFIG_DIR', (homePath) => join(homePath, '.doubao')),
  prepare: async () => {
    const unsupported = doubaoUnsupportedPlatformError()
    if (unsupported) {
      throw unsupported
    }
    return undefined
  }
}

export const DOUBAO_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'doubao',
  command: 'doubao',
  args: ({ fullAccess }) => ['acp', 'serve', ...(fullAccess ? ['-y'] : [])],
  userLaunchArgs: (tokens) => normalizeDoubaoUserLaunchArgs(tokens),
  env: {
    DOUBAO_CLI_NO_UPDATE_CHECK: '1'
  },
  scrubEnvironment: (env, inherited) => scrubDoubaoProxyEnv(env, inherited),
  dialect: DOUBAO_ACP_DIALECT,
  clientInfo: DOUBAO_CLIENT_INFO,
  mcpTransportPolicy: { allowedTransports: ['stdio'] },
  loginCommand: agentSessionSetupFor('doubao')?.loginCommand ?? [],
  account: DOUBAO_ACCOUNT,
  installDirectories: ({ env, homePath }) => resolveDoubaoInstallDirectories({ env, homePath }),
  permissionModeConfig: {
    values: DOUBAO_PERMISSION_MODE_VALUES,
    fullAccessAtLaunch: true
  },
  modelDiscovery: {
    kind: 'unavailable',
    reason: 'Doubao lists its models only inside an ACP session'
  },
  instructions: deliverDoubaoInstructions,
  instructionsInWorkspace: true,
  transcriptImport: null,
  sessionHistory: DOUBAO_SESSION_HISTORY,
  keepsEverySession: true
}
