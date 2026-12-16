import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { ORCA_ACP_CLIENT_INFO } from '../acp/launch/acp-client-info'
import { DOUBAO_ACP_DIALECT } from '../acp/acp-dialects/doubao-dialect'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverAppendSystemPromptFileInstructions } from '../acp/launch/acp-instructions'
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
 * 豆包 CLI (@bytedance/doubao-cli >= 2.39.x) ACP 启动契约：
 * - 子命令：默认 `doubao acp serve`（若 userLaunchArgs 指定 `--acp` / `acp` / `serve` / `-y` 则去重归一化）
 * - clientInfo：显式保证非空 `{ name: 'orca', version: ORCA_ACP_CLIENT_INFO.version }`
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

const DOUBAO_VALUE_FLAGS = new Set([
  '--model',
  '-m',
  '--permission-mode',
  '--config',
  '--cwd',
  '--append-system-prompt-file',
  '--resume',
  '-r'
])

/** 清理用户在 Agent Arguments 中重复填写的 ACP 启动子命令与 `-y`，避免与 `doubao acp serve` 冲突 */
export function normalizeDoubaoUserLaunchArgs(tokens: readonly string[]): string[] {
  const result: string[] = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!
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
  env: {},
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
  instructions: deliverAppendSystemPromptFileInstructions,
  transcriptImport: null,
  sessionHistory: DOUBAO_SESSION_HISTORY,
  keepsEverySession: true
}
