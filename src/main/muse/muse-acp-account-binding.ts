import { join } from 'node:path'
import { directoryAccountBinding, type AcpAccountBinding } from '../acp/launch/acp-account-binding'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  getManagedDataAccountService,
  type ManagedDataAccountService
} from '../managed-data-accounts/service'

type AccountReader = Pick<ManagedDataAccountService, 'list' | 'environmentForAccount'>

/**
 * 新建 Muse 会话绑定到当前选中的托管账号隔离 XDG 目录；未选中托管账号时回落到启动环境默认目录。
 * `environment` 同时注入 XDG_CONFIG_HOME、XDG_DATA_HOME 与 XDG_STATE_HOME，防止多账号串写。
 */
export function museAcpAccountBinding(
  managedAccounts: () => AccountReader = getManagedDataAccountService,
  platform: NodeJS.Platform = process.platform
): AcpAccountBinding {
  const defaultBinding = directoryAccountBinding('XDG_CONFIG_HOME', (homePath) =>
    platform === 'win32' ? join(homePath, 'AppData', 'Roaming') : join(homePath, '.config')
  )

  return {
    ...defaultBinding,
    recordsLaunchHome: true,
    resolve: async (input): Promise<AgentSessionAccountHome> => {
      const accounts = managedAccounts()
      const selected = accounts.list('muse').activeAccountId
      if (!selected) {
        return defaultBinding.resolve(input)
      }
      const env = accounts.environmentForAccount('muse', selected)
      return {
        variable: 'XDG_CONFIG_HOME',
        path: env.XDG_CONFIG_HOME
      }
    },
    environment: (home, env): Record<string, string> => {
      if (!isLegacyAgentSessionAccountHome(home) || home.variable !== 'XDG_CONFIG_HOME') {
        throw new Error('sessions of this agent pin XDG_CONFIG_HOME')
      }
      const accounts = managedAccounts()
      const state = accounts.list('muse')
      const matched = state.accounts.find((account) => {
        try {
          return accounts.environmentForAccount('muse', account.id).XDG_CONFIG_HOME === home.path
        } catch {
          return false
        }
      })
      if (!matched) {
        return { ...env, XDG_CONFIG_HOME: home.path }
      }
      const isolated = accounts.environmentForAccount('muse', matched.id)
      return {
        ...env,
        XDG_CONFIG_HOME: isolated.XDG_CONFIG_HOME,
        XDG_DATA_HOME: isolated.XDG_DATA_HOME,
        XDG_STATE_HOME: isolated.XDG_STATE_HOME,
        ORCA_DATA_ACCOUNT_PROVIDER: 'muse',
        ORCA_DATA_ACCOUNT_CONFIG_HOME: isolated.XDG_CONFIG_HOME,
        ORCA_DATA_ACCOUNT_DATA_HOME: isolated.XDG_DATA_HOME,
        ORCA_DATA_ACCOUNT_STATE_HOME: isolated.XDG_STATE_HOME
      }
    }
  }
}
