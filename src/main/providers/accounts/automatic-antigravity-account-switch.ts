import type { getAntigravityAccountService } from '../../antigravity/native-account-host'
import type { applyAntigravityAccountSelection } from '../../runtime/rpc/methods/accounts/antigravity-account-select'
import type { AccountSwitchSettings, AccountSwitchStatePatch } from './automatic-account-switch'
import type {
  AutomaticAccountSwitchResult,
  HostAutomaticAccountSwitchRequest
} from './automatic-switch-adapter'

export type { AutomaticAccountSwitchResult, HostAutomaticAccountSwitchRequest }
type Runtime = Parameters<typeof applyAntigravityAccountSelection>[0]

/**
 * Antigravity 自动账号轮询切换已合规禁用，仅保留用户显式触发的手动多账号切换。
 * 保留导出的函数签名以兼容宿主调用点，但直接安全返回 `undefined`，不再后台切号或探测备用账号。
 */
export async function switchAntigravityAfterLimit(
  _input: HostAutomaticAccountSwitchRequest,
  _deps: {
    runtime: Runtime
    settings: () => AccountSwitchSettings
    saveState: (patch: AccountSwitchStatePatch) => void
    flushState: () => Promise<void>
    launchEnvironment: (settings: AccountSwitchSettings) => Promise<NodeJS.ProcessEnv>
    now: () => number
    service?: Awaited<ReturnType<typeof getAntigravityAccountService>>
  }
): Promise<AutomaticAccountSwitchResult | undefined> {
  return undefined
}
