import { join } from 'node:path'
import type { CustomAcpAgentPreset } from '../../../shared/acp/custom-acp-agent-preset-schema'
import type { AcpDialect } from '../acp-dialects/acp-dialect'
import { deliverAppendSystemPromptInstructions } from '../launch/acp-instructions'
import { isolatedConfigDirBinding } from '../launch/acp-account-binding'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../../native-chat/conversation-adoption/structured-agent-cli-conversations'

export type CustomAcpLaunchSpec = Omit<AcpLaunchSpec, 'agent'> & {
  agent: string
  displayName?: string
}

function createCustomAcpDialect(preset: CustomAcpAgentPreset): AcpDialect {
  return {
    probesModelEfforts: 'on-demand',
    ...(preset.withheldCommands && preset.withheldCommands.length > 0
      ? { withheldCommands: preset.withheldCommands }
      : {})
  }
}

/**
 * 将用户配置或团队分发的 CustomAcpAgentPreset 编译为标准 `AcpLaunchSpec`：
 * - 使用 `isolatedConfigDirBinding` 确保自定义 ACP Agent 各自隔离配置目录；
 * - 显式限制 MCP 传输白名单（默认仅允许 stdio）；
 * - 内置 Agent（Phase 1~3）注册优先级永远高于自定义预设。
 */
export function compileCustomAcpLaunchSpec(preset: CustomAcpAgentPreset): CustomAcpLaunchSpec {
  const envVar =
    preset.configDirEnvVar ?? `ORCA_ACP_${preset.id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_HOME`
  const defaultRelative =
    preset.defaultConfigDirRelativePath ?? join('.orca', 'acp-presets', preset.id)
  const allowedTransports = preset.mcpAllowedTransports?.length
    ? preset.mcpAllowedTransports
    : (['stdio'] as const)

  return {
    agent: preset.id,
    displayName: preset.displayName,
    command: preset.command,
    args: ({ model, pluginDirs }) => [
      ...preset.args,
      ...pluginDirs.flatMap((dir) => ['--plugin-dir', dir]),
      ...(model ? ['--model', model] : [])
    ],
    env: preset.env ?? {},
    dialect: createCustomAcpDialect(preset),
    mcpTransportPolicy: { allowedTransports },
    loginCommand: preset.loginCommand ?? [],
    account: isolatedConfigDirBinding({
      envVar,
      defaultRelativePath: defaultRelative
    }),
    installDirectories: () => [],
    permissionModeConfig: {
      values: {
        ask: 'ask',
        'full-access': 'bypass'
      }
    },
    modelDiscovery: {
      kind: 'session',
      listingNamesConfiguredModel: true
    },
    instructions: deliverAppendSystemPromptInstructions,
    transcriptImport: null,
    sessionHistory: {
      rowAgents: [],
      rowSessionId: (link) => link.handle.nativeId,
      parseResumeArgs: (args) =>
        resumeInvocationFromOptions(args, {
          targetless: ['-c', '--continue'],
          markers: ['-r', '--resume']
        })
    } satisfies StructuredAgentSessionHistory,
    keepsEverySession: true
  }
}
