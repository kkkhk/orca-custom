import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { createMuseAcpDialect, MUSE_ACP_DIALECT } from '../acp/acp-dialects/muse-dialect'
import { deliverAppendSystemPromptInstructions } from '../acp/launch/acp-instructions'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { resolveXdgAppConfigDirectory } from '../../shared/agent-launch/environment/xdg-app-config-directory'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { museAcpAccountBinding } from './muse-acp-account-binding'
import {
  assertNoSilentContributorSwitch,
  getActiveMuseModePolicyForLaunch,
  resolveMuseContributorArgs,
  scrubMuseImplicitPaidApiEnv,
  verifyMuseModeBeforeLaunch
} from './muse-billing-privacy-guard'
import type { MuseModePolicySettings } from '../../shared/agent-accounts/muse/muse-mode-policy'

const MUSE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['muse'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['-r', '--resume']
    })
}

export function museInstallDirectories(
  homePath: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string[] {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA?.trim() || join(homePath, 'AppData', 'Local')
    const userProfile = env.USERPROFILE?.trim() || homePath
    return [
      join(localAppData, 'Muse', 'bin'),
      join(localAppData, 'Programs', 'Muse', 'bin'),
      join(userProfile, '.muse', 'bin')
    ]
  }
  return [join(homePath, '.local', 'bin'), join(homePath, '.muse', 'bin'), '/usr/local/bin']
}

/** 构造 Muse Code ACP LaunchSpec，支持注入策略与平台便于独立单元测试护栏逻辑。 */
export function createMuseAcpLaunchSpec(options?: {
  readPolicy?: () => MuseModePolicySettings
  platform?: NodeJS.Platform
}): AcpLaunchSpec {
  const readPolicy = options?.readPolicy ?? getActiveMuseModePolicyForLaunch
  const platform = options?.platform ?? process.platform
  const binding = museAcpAccountBinding(undefined, platform)

  return {
    agent: 'muse',
    command: 'muse',
    args: ({ fullAccess, pluginDirs, model }) => {
      const policy = readPolicy()
      const contributorArgs = resolveMuseContributorArgs(policy)
      const args = [
        'acp',
        ...contributorArgs,
        ...pluginDirs.flatMap((dir) => ['--plugin-dir', dir]),
        ...(fullAccess ? ['--dangerously-skip-permissions'] : []),
        ...(model ? ['--model', model] : [])
      ]
      assertNoSilentContributorSwitch(policy, args)
      return args
    },
    userLaunchArgs: (tokens) => {
      assertNoSilentContributorSwitch(readPolicy(), tokens)
      return [...tokens]
    },
    env: {
      MUSE_NO_AUTO_UPDATE: '1'
    },
    scrubEnvironment: (env, inherited) =>
      scrubMuseImplicitPaidApiEnv(
        env,
        inherited,
        readPolicy().allowPaidApiFallback === true,
        platform
      ),
    dialect: options?.platform ? createMuseAcpDialect(platform) : MUSE_ACP_DIALECT,
    mcpTransportPolicy: { allowedTransports: ['stdio', 'http'] },
    loginCommand: agentSessionSetupFor('muse')?.loginCommand ?? [],
    account: {
      ...binding,
      prepare: async (_env, _auth, _assertCurrent, purpose) => {
        if (purpose === 'listing') {
          return
        }
        const guard = verifyMuseModeBeforeLaunch(readPolicy())
        if (!guard.ok) {
          throw new Error(`${guard.message} [${guard.code}]`)
        }
      }
    },
    installDirectories: ({ env, homePath }) => museInstallDirectories(homePath, env, platform),
    permissionModeConfig: {
      values: {
        ask: 'ask',
        'full-access': 'bypass'
      },
      fullAccessAtLaunch: true
    },
    modelDiscovery: {
      kind: 'session',
      listingNamesConfiguredModel: true,
      inPrivateFolder: true,
      listsOnDemand: true
    },
    modelConfigFiles: ({ env, homePath }) => {
      const configDir = resolveXdgAppConfigDirectory(env, homePath, 'muse')
      return [join(configDir, 'settings.json'), join(configDir, 'auth.json')]
    },
    instructions: deliverAppendSystemPromptInstructions,
    transcriptImport: null,
    sessionHistory: MUSE_SESSION_HISTORY,
    keepsEverySession: true
  }
}

export const MUSE_LAUNCH_SPEC: AcpLaunchSpec = createMuseAcpLaunchSpec()
