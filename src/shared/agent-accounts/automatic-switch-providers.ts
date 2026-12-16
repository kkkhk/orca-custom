/** Agents whose saved accounts automatic switching schema historically supports. */
export const AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS = [
  'claude',
  'codex',
  'antigravity',
  'opencode',
  'devin'
] as const
export type AutomaticAccountSwitchProvider = (typeof AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS)[number]

/** 当前激活并允许执行自动账号轮询切换的 Provider（Antigravity 已合规移除自动切号，仅保留手动切换）。 */
export const ACTIVE_AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS = [
  'claude',
  'codex',
  'opencode',
  'devin'
] as const

export function isAutomaticAccountSwitchEnabledForProvider(provider: string): boolean {
  return ACTIVE_AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS.some((entry) => entry === provider)
}
