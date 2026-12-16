import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import { chmod, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { resolveStructuredEnvAccountHomePath } from '../../runtime/agent-session/environment/structured-agent-account-home'

import type { AcpPreparedAccount } from './acp-launch-contract'

type AccountPin = { accountHomeVariable: string } | { accountLocatorKind: 'opencode' }

export type AcpAccountBinding = {
  pin: AccountPin
  /** Each launch records the saved profile it ran on, so a usage limit is charged to that profile. */
  recordsLaunchHome?: true
  /** Resolves the current selection without side effects. */
  resolve(input: {
    launchEnv: NodeJS.ProcessEnv
    stateDirectory: string
    /** The agent's configured Arguments, for an agent whose flags select its home. */
    launchArgs?: () => readonly string[]
  }): Promise<AgentSessionAccountHome>
  /** Throws if the pinned account belongs to another kind. */
  environment(home: AgentSessionAccountHome, env: Record<string, string>): Record<string, string>
  /** Runs before every spawn, never on reads; `listing` for a model listing, not a chat. */
  prepare?(
    env: Readonly<Record<string, string>>,
    antigravityChatAuth?: AntigravityChatAuthConfig,
    assertCurrent?: () => void,
    purpose?: 'chat' | 'listing',
    envToDelete?: readonly string[]
  ): Promise<AcpPreparedAccount | void>
}

export function directoryAccountBinding(
  variable: string,
  defaultHome: (homePath: string, env: NodeJS.ProcessEnv) => string
): AcpAccountBinding {
  return {
    pin: { accountHomeVariable: variable },
    resolve: async ({ launchEnv }) => ({
      variable,
      path: resolveStructuredEnvAccountHomePath({
        launchEnv,
        variable,
        defaultPath: defaultHome
      })
    }),
    environment: (home, env) => {
      if (!isLegacyAgentSessionAccountHome(home) || home.variable !== variable) {
        throw new Error(`sessions of this agent pin ${variable}`)
      }
      return { ...env, [variable]: home.path }
    }
  }
}

/** Restricts plaintext sign-in folders to their owner before every spawn. */
export function hostFolderAccountBinding(
  variable: string,
  folderName: string,
  privateSubfolders: readonly string[]
): AcpAccountBinding {
  const { pin, environment } = directoryAccountBinding(variable, () => folderName)
  return {
    pin,
    resolve: async ({ stateDirectory }) => ({ variable, path: join(stateDirectory, folderName) }),
    environment,
    prepare: async (env) => {
      const home = env[variable]
      if (!home) {
        throw new Error(`${variable} is not set`)
      }
      for (const path of [home, ...privateSubfolders.map((name) => join(home, name))]) {
        await mkdir(path, { recursive: true, mode: 0o700 })
        await chmod(path, 0o700)
      }
    }
  }
}

/**
 * 通用隔离配置目录绑定工厂：
 * 为自定义 ACP 预设与多区 Harness 统一生成基于环境变量的独立配置根目录绑定，
 * 避免不同区域或不同 CLI 预设共用同一配置路径导致凭证或配置互相污染。
 */
export function isolatedConfigDirBinding(options: {
  envVar: string
  defaultRelativePath: string | ((homePath: string, env: NodeJS.ProcessEnv) => string)
  additionalEnv?: (configPath: string, env: NodeJS.ProcessEnv) => Record<string, string>
  recordsLaunchHome?: boolean
}): AcpAccountBinding {
  const { defaultRelativePath } = options
  const resolver =
    typeof defaultRelativePath === 'function'
      ? defaultRelativePath
      : (homePath: string) => join(homePath, ...defaultRelativePath.split(/[\\/]+/))
  const base = directoryAccountBinding(options.envVar, resolver)
  return {
    ...base,
    ...(options.recordsLaunchHome ? { recordsLaunchHome: true } : {}),
    environment: (home, env) => {
      const next = base.environment(home, env)
      if (!options.additionalEnv || !isLegacyAgentSessionAccountHome(home)) {
        return next
      }
      return {
        ...next,
        ...options.additionalEnv(home.path, next)
      }
    }
  }
}
